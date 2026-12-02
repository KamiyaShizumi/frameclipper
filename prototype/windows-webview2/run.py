# SPDX-License-Identifier: GPL-3.0-or-later

from argparse import ArgumentParser
from datetime import datetime, timezone
from hashlib import file_digest
import json
import os
from pathlib import Path
import platform
from shutil import copy2, copytree
from struct import unpack_from
import subprocess
from uuid import uuid4


def digest(path):
    with path.open("rb") as source:
        return file_digest(source, "sha256").hexdigest()


def main():
    source = Path(__file__).resolve().parent
    agent_work = (source.parents[1] / ".agent-work").resolve(strict=True)
    ide = Path(os.environ["ProgramFiles(x86)"]) / "Microsoft Visual Studio/2022/BuildTools/Common7/IDE"
    parser = ArgumentParser(description="Test the Windows WebView2 host with the local component build.")
    parser.add_argument("--component-build", default="first-build-20261201", type=Path)
    parser.add_argument("--frame-size", default="160x96", choices=("160x96", "1920x1080"))
    parser.add_argument("--webview2-core", type=Path,
                        default=ide / "PrivateAssemblies/Microsoft.Web.WebView2.Core.dll")
    parser.add_argument("--webview2-loader", type=Path, default=ide
                        / "CommonExtensions/Microsoft/Markdown/runtimes/win-x64/native/WebView2Loader.dll")
    args = parser.parse_args()
    build = (agent_work / args.component_build).resolve(strict=True)
    if not build.is_relative_to(agent_work):
        parser.error("The component build must be in the project's .agent-work directory.")

    manifest = json.loads((build / "build-manifest.json").read_text(encoding="utf-8-sig"))
    backend = build / "media-backend/frame-clipper-prototype.exe"
    frontend = build / "frontend"
    expected = {entry["path"]: entry["sha256"] for entry in manifest["artifacts"]}
    artifact_files = {backend.relative_to(build).as_posix(): backend}
    for path in frontend.rglob("*"):
        if path.is_file():
            artifact_files[path.relative_to(build).as_posix()] = path
    if artifact_files.keys() != expected.keys():
        raise RuntimeError("The component build files differ from the manifest.")
    for relative, path in artifact_files.items():
        if not path.resolve(strict=True).is_relative_to(build) or digest(path) != expected[relative]:
            raise RuntimeError(f"Invalid component build artifact: {relative}")

    local_media = agent_work / "tools/ffmpeg/ffmpeg-9.1-essentials_build/bin"
    tools = Path(os.environ.get("FFMPEG_9_1_ESSENTIALS_BIN", local_media)).resolve(strict=True)
    ffmpeg = tools / "ffmpeg.exe"
    if digest(ffmpeg) != "ed8f66cb877087a96f5bbb40a2944f0e764f2ad8870d5cb647360d912e62bc07":
        raise RuntimeError("The fixture generator must be the pinned FFmpeg build.")

    loader = args.webview2_loader.read_bytes()
    header, = unpack_from("<I", loader, 60)
    if loader[:2] != b"MZ" or loader[header:header + 6] != b"PE\0\0\x64\x86":
        raise RuntimeError("The WebView2 loader must be an x64 DLL.")
    run = agent_work / f"webview2-probe-{uuid4().hex}"
    temp = run / "temp"
    temp.mkdir(parents=True)
    copytree(frontend, run / "www")
    dll_names = ("Microsoft.Web.WebView2.Core.dll", "WebView2Loader.dll")
    for path, name in zip((args.webview2_core, args.webview2_loader), dll_names, strict=True):
        copy2(path, run / name)
    backend = Path(copy2(backend, run / backend.name))

    probe = run / "Probe.exe"
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    environment = dict(os.environ, TEMP=str(temp), TMP=str(temp), TMPDIR=str(temp))
    launches = {"cwd": run, "env": environment, "creationflags": subprocess.CREATE_NO_WINDOW}
    subprocess.run([compiler, "/nologo", "/platform:x64", "/target:exe", f"/out:{probe}",
                    f"/reference:{run / dll_names[0]}", "/reference:System.Windows.Forms.dll",
                    "/reference:System.Drawing.dll", source / "Probe.cs"], check=True, timeout=30, **launches)
    fixture = temp / "fixture.mkv"
    graph = f"testsrc2=size={args.frame_size}:rate=4:duration=1"
    if args.frame_size == "1920x1080":
        graph += ",noise=alls=18:allf=u"
    subprocess.run([ffmpeg, "-nostdin", "-v", "error", "-xerror", "-f", "lavfi", "-i", graph,
                    "-c:v", "ffv1", "-threads:v", "1", fixture],
                   check=True, timeout=30, **launches)

    print(f"result_directory={run}", flush=True)
    source_hash = digest(fixture)
    result = subprocess.run([probe, backend, tools, args.frame_size], capture_output=True, encoding="utf-8",
                            errors="replace", timeout=100, **launches)
    record = {
        "windows": platform.version(),
        "fixture_size": args.frame_size,
        "utc": datetime.now(timezone.utc).isoformat(),
        "component_manifest_sha256": digest(build / "build-manifest.json"),
        "sdk_sha256": {name: digest(run / name) for name in dll_names},
        "exit_code": result.returncode,
        "stdout": result.stdout,
        "stderr": result.stderr,
        "fixture_unchanged": digest(fixture) == source_hash,
        "runtime_directory_created": (run / "runtime").is_dir(),
    }
    (run / "result.json").write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    print(result.stdout, end="")
    print(result.stderr, end="")
    result.check_returncode()
    if not record["fixture_unchanged"] or not record["runtime_directory_created"]:
        raise RuntimeError("The probe failed its file checks.")


if __name__ == "__main__":
    main()
