# SPDX-License-Identifier: GPL-3.0-or-later

from hashlib import file_digest
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import perf_counter, sleep


class MediaService:
    def __init__(self, process):
        self.process = process
        self.sequence = 0
        self.progress = {}

    def send(self, method, **payload):
        self.sequence += 1
        rpc_id = f"test-{self.sequence}"
        request = dict(protocol_version=1, kind="rpc_request", rpc_id=rpc_id, method=method, payload=payload)
        self.process.stdin.write((json.dumps(request) + "\n").encode())
        self.process.stdin.flush()
        return rpc_id

    def receive(self, rpc_id, *, error=None):
        while True:
            header = self.process.stdout.read(4)
            if len(header) != 4:
                raise RuntimeError("The media service closed its response pipe.")
            length, = struct.unpack("<I", header)
            assert 0 < length <= 16 * 1024 * 1024, length
            packet = json.loads(self.process.stdout.read(length))
            reply = packet["reply"]
            if reply["kind"] != "rpc_progress":
                break
            self.progress[reply["rpc_id"]] = reply
        assert reply["rpc_id"] == rpc_id, reply
        if error is not None:
            assert not reply["ok"] and reply["error"]["code"] == error, reply
            return None, b""
        assert reply["ok"], reply
        preview = packet["preview"]
        image = self.process.stdout.read(preview["byte_length"]) if preview else b""
        return reply["result"], image

    def call(self, method, *, error=None, **payload):
        return self.receive(self.send(method, **payload), error=error)[0]


def file_hash(path):
    with path.open("rb") as source:
        return file_digest(source, "sha256").hexdigest()


def verify_on_demand(service, fixture, work):
    source = service.call("openMedia", path=str(fixture))
    stream = dict(source=source["source"], stream_index=0)
    query = dict(**stream, first=1, limit=2000)
    reference = service.call("getIndex", **query)
    frames = reference["frames"]
    assert reference["frame_count"] == len(frames) > 200
    assert reference["time_base"] == {"numerator": 1, "denominator": 1000}
    assert any(frame["picture_type"] == "B" for frame in frames)
    assert len({int(b["pts"]) - int(a["pts"]) for a, b in zip(frames, frames[1:])}) > 2
    origin = int(reference["origin_tick"])

    def preview(label, kind, *, on_demand=True, **target):
        return service.receive(service.send("requestPreview", **stream, use_index_mode=on_demand,
                                           request_id=label, target=dict(kind=kind, **target), quality="fit"))

    settings = service.call("getSettings")
    assert settings["index_mode"] == "on_demand"
    state = service.call("getIndex", **query, use_index_mode=True, progressive=True)
    assert state["on_demand"] and not state["indexing"] and state["frame_count"] is None
    middle = next(frame for frame in frames if int(frame["pts"]) - origin >= 10000)
    number = middle["number"]
    millis = int(middle["pts"]) - origin
    text = f"{millis // 1000}.{millis % 1000:03}"
    expected, sequential_png = preview("seq-middle", "frame", on_demand=False, number=number)
    local, local_png = preview("local-middle", "time", text=text)
    assert local["frame"]["number"] is None and local["frame"]["pts"] == expected["frame"]["pts"]
    assert local_png == sequential_png
    cached, cached_png = preview("repeat", "time", text=text)
    assert cached["cache_hit"] and cached_png == sequential_png
    relative, relative_png = preview("local-step", "relative", request_id="local-middle", offset=1)
    following, following_png = preview("seq-step", "frame", on_demand=False, number=number + 1)
    assert relative["frame"]["pts"] == following["frame"]["pts"] and relative_png == following_png
    head_edge, _ = preview("head-edge", "frame", number=12)
    assert head_edge["frame"]["number"] == 12
    stepped, stepped_png = preview("head-cross", "relative", request_id="head-edge", offset=1)
    _, stepped_expected = preview("seq-head-cross", "frame", on_demand=False, number=13)
    assert stepped["frame"]["pts"] == frames[12]["pts"] and stepped_png == stepped_expected
    exact, exact_png = preview("exact-ordinal", "frame", number=number)
    assert exact["frame"]["number"] == number and exact_png == sequential_png
    service.receive(service.send("requestPreview", **stream, use_index_mode=True,
                    request_id="past-last", target=dict(kind="frame", number=len(frames) + 1),
                    quality="fit"), error="frame_out_of_range")
    _, sequential_tail = preview("seq-last", "frame", on_demand=False, number=len(frames))
    tail, tail_png = preview("local-last", "last")
    assert tail["end_of_stream"] and tail["frame"]["pts"] == frames[-1]["pts"] and tail_png == sequential_tail
    last_end = int(frames[-1]["pts"]) + int(frames[-1]["duration_tick"]) - origin
    _, exact_end_png = preview("exact-end", "time", text=f"{last_end // 1000}.{last_end % 1000:03}")
    assert exact_end_png == sequential_tail

    pending = service.send("requestPreview", **stream, use_index_mode=True,
                           request_id="superseded", target=dict(kind="frame", number=number + 20),
                           quality="fit")
    replacement = service.send("requestPreview", **stream, use_index_mode=True,
                               request_id="replacement", target=dict(kind="frame", number=1), quality="fit")
    service.receive(pending, error="cancelled")
    replaced, _ = service.receive(replacement)
    assert replaced["frame"]["number"] == 1

    full = service.call("patchSettings", revision=settings["revision"], patch={"index_mode": "full"})
    state = service.call("getIndex", **query, use_index_mode=True, progressive=True)
    assert not state.get("on_demand") and (state["indexing"] or state["frame_count"] == len(frames))
    settings = service.call("patchSettings", revision=full["revision"], patch={"index_mode": "on_demand"})
    assert service.call("getIndex", **query, use_index_mode=True, progressive=True)["on_demand"]
    assert json.loads((work / "data/settings.json").read_text())["index_mode"] == settings["index_mode"]
    _, kept_png = preview("kept-index", "time", text=text)
    assert kept_png == sequential_png
    assert not service.call("startFullIndex", **stream).get("on_demand")
    service.call("cancelIndex", **stream)
    assert service.call("getIndex", **query, use_index_mode=True, progressive=True)["on_demand"]
    assert not service.call("startFullIndex", **stream).get("on_demand")
    service.call("cancelIndex", **stream)
    usage = service.call("getIndexCache")
    assert 0 < usage["used_bytes"] <= usage["limit_bytes"] == 128 * 1024**2
    assert service.call("clearIndexCache")["used_bytes"] == 0
    assert (work / "data/settings.json").is_file()
    return dict(frames=len(frames), vfr_open_gop_match=True, relative_match=True, exact_ordinal=True,
                eof_match=True, superseded=True, modes_switch=True, cache_cleared=True)


def verify(package, work):
    temp = work / "temp"
    temp.mkdir()
    (work / "data").mkdir()
    tools = package / "bin"
    worker = work / "FrameClipper.Media.exe"
    shutil.copy2(package / worker.name, worker)
    env = dict(os.environ, TEMP=str(temp), TMP=str(temp), TMPDIR=str(temp))
    fixture = work / "long-index.mkv"
    subprocess.run([tools / "ffmpeg.exe", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=64x48:rate=120",
                    "-frames:v", "2005", "-c:v", "ffv1", "-threads:v", "1", fixture],
                   check=True, cwd=work, env=env, timeout=35)
    before = file_hash(fixture)
    vfr = work / "vfr-open-gop.mkv"
    subprocess.run([tools / "ffmpeg.exe", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                    "testsrc2=size=128x72:rate=24:duration=16", "-vf", r"select=not(eq(mod(n\,4)\,0))",
                    "-fps_mode", "vfr", "-c:v", "libx264", "-threads:v", "1", "-x264-params",
                    "open-gop=1:bframes=3:keyint=48:min-keyint=48:scenecut=0", vfr],
                   check=True, cwd=work, env=env, timeout=35)
    process = subprocess.Popen([worker, "desktop-service", tools], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                               env=env, cwd=work)
    service = MediaService(process)
    try:
        source = service.call("openMedia", path=str(fixture))
        first_ref = dict(source=source["source"], stream_index=0)
        start = perf_counter()
        scan = service.send("getIndex", **first_ref, first=1, limit=2000)
        first, _ = service.receive(scan)
        progress = service.progress[scan]
        assert progress["phase"] == "indexing" and progress["frames"] > 0
        assert 0 <= progress["percent"] < 100
        first_ms = round((perf_counter() - start) * 1000)
        start = perf_counter()
        second = service.call("getIndex", **first_ref, first=2001, limit=2000)
        cached_ms = round((perf_counter() - start) * 1000)
        assert first["frame_count"] == second["frame_count"] == 2005
        assert len(first["frames"]) == 2000
        assert [frame["number"] for frame in second["frames"]] == list(range(2001, 2006))

        source = service.call("openMedia", path=str(fixture))
        service.call("getIndex", **first_ref, first=1, limit=2000, error="source_changed")
        request = dict(source=source["source"], stream_index=0)
        pending = service.send("requestPreview", **request, request_id="cancel-me",
                               target=dict(kind="frame", number=2005), quality="fit")
        service.send("cancelPreview", **request, request_id="cancel-me")
        service.receive(pending, error="cancelled")
        preview, png = service.receive(service.send("requestPreview", **request, request_id="after-cancel",
                                                   target=dict(kind="frame", number=6), quality="original"))
        assert preview["frame"]["number"] == 6 and png.startswith(b"\x89PNG\r\n\x1a\n")
        assert file_hash(fixture) == before

        changed = shutil.copy2(fixture, work / "will-change.mkv")
        changed_source = service.call("openMedia", path=str(changed))
        active = dict(source=changed_source["source"], stream_index=0)
        service.call("getIndex", **active, first=1, limit=2000)
        with Path(changed).open("ab") as target:
            target.write(b"changed")
        service.call("getIndex", **active, first=2001, limit=2000, error="source_changed")
        source = service.call("openMedia", path=str(fixture))
        progressive = dict(source=source["source"], stream_index=0, first=1, limit=2, progressive=True)
        deadline = perf_counter() + 10
        page = service.call("getIndex", **progressive)
        while not page["frames"] and page["indexing"] and perf_counter() < deadline:
            sleep(0.1)
            page = service.call("getIndex", **progressive)
        assert page["frames"][0]["number"] == 1
        preview, png = service.receive(service.send("requestPreview", source=source["source"], stream_index=0,
            request_id="progressive-first", target=dict(kind="frame", number=1), quality="fit"))
        assert preview["frame"]["number"] == 1 and png.startswith(b"\x89PNG\r\n\x1a\n")
        service.call("cancelIndex", source=source["source"], stream_index=0)
        return dict(frames=2005, pages=[2000, 5], first_page_ms=first_ms, cached_page_ms=cached_ms,
                    index_progress=True, progressive_preview=True,
                    rejects_stale_source=True, cancelled=True, recovered_preview_frame=6,
                    rejects_external_source_change=True, source_unchanged=True,
                    on_demand=verify_on_demand(service, vfr, work))
    finally:
        process.stdin.close()
        try:
            process.wait(timeout=6)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
        process.stdout.close()


if __name__ == "__main__":
    package, record_dir = (Path(argument).resolve(strict=True) for argument in sys.argv[1:])
    assert package.parent == record_dir
    with TemporaryDirectory(prefix="service-check-", dir=record_dir) as workspace:
        evidence = verify(package, Path(workspace))
    (record_dir / "media-service-verification.json").write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(evidence), flush=True)
