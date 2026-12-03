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


def verify(package, work):
    temp = work / "temp"
    temp.mkdir()
    tools = package / "bin"
    worker = work / "FrameClipper.Media.exe"
    shutil.copy2(package / worker.name, worker)
    env = dict(os.environ, TEMP=str(temp), TMP=str(temp), TMPDIR=str(temp))
    fixture = work / "long-index.mkv"
    subprocess.run([tools / "ffmpeg.exe", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=64x48:rate=120",
                    "-frames:v", "2005", "-c:v", "ffv1", "-threads:v", "1", fixture],
                   check=True, cwd=work, env=env, timeout=35)
    before = file_hash(fixture)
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
                    rejects_external_source_change=True, source_unchanged=True)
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
