# SPDX-License-Identifier: GPL-3.0-or-later

from argparse import ArgumentParser
from datetime import datetime, timezone
from hashlib import file_digest
import json
import msvcrt
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
from time import sleep
import tomllib


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
WORK = ROOT / ".agent-work"
BUILDS = WORK / "desktop-build"
VERSION_PATTERN = re.compile(r"([0-9]+)\.([0-9]+)\.([0-9]+)\.([0-9]{3})")
SERIES_PATTERN = re.compile(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")
RUST_TARGET = "x86_64-pc-windows-gnu"
BACKEND = ROOT / "backend"
MEDIA_VERSION = "9.1-essentials_build-www.gyan.dev"
MEDIA_HASHES = {
    "ffmpeg.exe": "ed8f66cb877087a96f5bbb40a2944f0e764f2ad8870d5cb647360d912e62bc07",
    "ffprobe.exe": "df0199f606faa88e9ad192732a7c3987acfb647663534c297772e17730611a08",
}


def digest(path):
    with path.open("rb") as source:
        return file_digest(source, "sha256").hexdigest()


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def run(args, *, cwd=ROOT, env=None, **kwargs):
    return subprocess.run(args, cwd=cwd, env=env, check=True, **kwargs)


def release_series():
    series = (ROOT / "VERSION").read_text(encoding="ascii").strip()
    match = SERIES_PATTERN.fullmatch(series)
    if not match:
        raise RuntimeError("VERSION must be MAJOR.MINOR.PATCH without leading zeros.")
    npm_manifest = json.loads((ROOT / "frontend/package.json").read_text(encoding="utf-8"))
    npm_lock = json.loads((ROOT / "frontend/package-lock.json").read_text(encoding="utf-8"))
    cargo_manifest = tomllib.loads((BACKEND / "Cargo.toml").read_text(encoding="utf-8"))
    if any(value != series for value in (
        npm_manifest["version"], npm_lock["version"], npm_lock["packages"][""]["version"],
        cargo_manifest["package"]["version"],
    )):
        raise RuntimeError("Frontend and backend package versions must match VERSION.")
    return tuple(map(int, match.groups()))


def next_version(series, recorded, known):
    versions = [(*series, 0), tuple(recorded), *known]
    if any(
        len(version) != 4
        or any(type(value) is not int or not 0 <= value <= 65535 for value in version)
        or version[3] > 999
        for version in versions
    ):
        raise RuntimeError("Invalid version in build state, release series or Git tags.")
    major, minor, patch, number = max(versions)
    if number == 999:
        patch, number = patch + 1, 0
    if patch > 65535:
        raise RuntimeError("PATCH exceeds the Windows file-version limit.")
    return major, minor, patch, number + 1


def reserve_version():
    state = BUILDS / "version.json"
    local_version = json.loads(state.read_text(encoding="utf-8")) if state.exists() else (0, 0, 0, 0)
    tags = run(["git", "tag", "--list", "v*"], capture_output=True, text=True).stdout.splitlines()
    candidates = (path.name for path in BUILDS.iterdir() if path.is_dir())
    known = [
        tuple(map(int, match.groups()))
        for name in [*(tag[1:] for tag in tags), *candidates]
        if (match := VERSION_PATTERN.fullmatch(name))
    ]
    major, minor, patch, number = next_version(release_series(), local_version, known)
    pending = BUILDS / "version.next"
    write_json(pending, [major, minor, patch, number])
    with pending.open("rb+") as stream:
        os.fsync(stream.fileno())
    pending.replace(state)
    return f"{major}.{minor}.{patch}.{number:03}"


def snapshot():
    def git(*args):
        return run(["git", *args], stdout=subprocess.PIPE).stdout.decode("utf-8", "replace")

    files = sorted(set(git("ls-files", "--cached", "--others", "--exclude-standard", "-z").split("\0")))
    inputs = {name: digest(ROOT / name) for name in files if name and (ROOT / name).is_file()}
    return {"git_head": git("rev-parse", "HEAD").strip(),
            "git_dirty": bool(git("status", "--porcelain=v1")), "source_sha256": inputs}


def compile_build(package, version, staging):
    tools = WORK / "tools"
    rust = tools / "rust"
    local_cargo_home = rust / "cargo"
    local_rust = (local_cargo_home / "bin/cargo.exe").is_file()
    temp = staging / "compile"
    temp.mkdir()
    env = dict(os.environ, TEMP=str(temp), TMP=str(temp), TMPDIR=str(temp), RUSTFLAGS="-C link-self-contained=yes")
    if local_rust:
        env.update(CARGO_HOME=str(local_cargo_home), RUSTUP_HOME=str(rust / "rustup"))
        env["PATH"] = str(local_cargo_home / "bin") + os.pathsep + env["PATH"]
    else:
        env.setdefault("CARGO_HOME", str(WORK / "cargo-home"))
    cargo = shutil.which("cargo.exe", path=env["PATH"])
    rustc = shutil.which("rustc.exe", path=env["PATH"])
    if not cargo or not rustc:
        raise RuntimeError(f"Install the Rust {RUST_TARGET} toolchain or make it available on PATH.")
    sysroot = Path(run([rustc, "--print", "sysroot"], env=env, capture_output=True, text=True).stdout.strip())
    compiler_paths = (tools / "binutils/bin", sysroot / f"lib/rustlib/{RUST_TARGET}/bin/self-contained")
    env["PATH"] = os.pathsep.join([*(str(path) for path in compiler_paths), env["PATH"]])

    media = Path(os.environ.get("FFMPEG_9_1_ESSENTIALS_BIN", tools / "ffmpeg/ffmpeg-9.1-essentials_build/bin"))
    destination = package / "bin"
    destination.mkdir()
    for name, expected in MEDIA_HASHES.items():
        if digest(media / name) != expected:
            raise RuntimeError(f"The locked media dependency changed: {name}")
        shutil.copy2(media / name, destination / name)
    compact = Path(os.environ["SystemRoot"]) / "System32/compact.exe"
    compression = subprocess.run([compact, "/C", "/Q", *(destination / name for name in MEDIA_HASHES)],
                                 cwd=destination, env=env, capture_output=True)
    compressed_tools = [name for name in MEDIA_HASHES
                        if (destination / name).stat().st_file_attributes & stat.FILE_ATTRIBUTE_COMPRESSED]
    if compression.returncode or len(compressed_tools) != len(MEDIA_HASHES):
        print(f"Transparent compression applied to {len(compressed_tools)} media tools on this volume.", flush=True)
    for name, expected in MEDIA_HASHES.items():
        if digest(destination / name) != expected:
            raise RuntimeError(f"The packaged media binary differs from its locked source: {name}")
    sdk = Path(os.environ["ProgramFiles(x86)"]) / "Microsoft Visual Studio/2022/BuildTools/Common7/IDE"
    dll = package / "Microsoft.Web.WebView2.Core.dll"
    shutil.copy2(sdk / "PrivateAssemblies" / dll.name, dll)
    loader = sdk / "CommonExtensions/Microsoft/Markdown/runtimes/win-x64/native/WebView2Loader.dll"
    shutil.copy2(loader, package / loader.name)
    shutil.copy2(ROOT / "LICENSE", package / "LICENSE")
    copyright_file = ROOT / "COPYRIGHT"
    shutil.copy2(copyright_file, package / "COPYRIGHT")
    copyright_notice = copyright_file.read_text(encoding="utf-8").splitlines()[0]
    licenses = package / "licenses"
    licenses.mkdir()
    node_modules = ROOT / "frontend" / "node_modules"
    for dependency in ("react", "react-dom", "scheduler", "lucide-react", "@fontsource/ibm-plex-sans",
                       "@fontsource/jetbrains-mono", "vite"):
        source = node_modules / dependency / ("LICENSE.md" if dependency == "vite" else "LICENSE")
        shutil.copy2(source, licenses / (dependency.rsplit("/", 1)[-1] + "-LICENSE.txt"))

    build_started = datetime.now(timezone.utc)
    iso = build_started.isocalendar()
    build_info = {"version": version, "compiled_utc": build_started.isoformat(),
                  "compiled_iso_week": f"{iso.year}.{iso.week:02}", "architecture": "x64",
                  "configuration": "local development", "tool_version": MEDIA_VERSION,
                  "tool_hashes": MEDIA_HASHES, "ntfs_compressed_tools": compressed_tools,
                  "commit": (run(["git", "rev-parse", "HEAD"],
                  capture_output=True, text=True).stdout.strip())}
    write_json(package / "build-info.json", build_info)

    npm = shutil.which("npm.cmd")
    if not npm:
        raise RuntimeError("The existing Node/npm installation was not found.")
    run([npm, "run", "build", "--", "--outDir", str(package / "www")], cwd=ROOT / "frontend", env=env)
    cargo_args = [cargo, "build", "--locked", "--release", "--target", RUST_TARGET,
                  "--manifest-path", BACKEND / "Cargo.toml", "--target-dir", BACKEND / "target"]
    relay = rust / "local-relay.toml"
    if local_rust and relay.is_file():
        cargo_args[1:1] = ["--config", relay]
        cargo_args.append("--offline")
    run(cargo_args, env=env)
    shutil.copy2(BACKEND / f"target/{RUST_TARGET}/release/frame-clipper-prototype.exe",
                 package / "FrameClipper.Media.exe")

    metadata = temp / "AssemblyInfo.cs"
    metadata.write_text('using System.Reflection;\n'
                        '[assembly: AssemblyProduct("Frame Clipper")]\n'
                        '[assembly: AssemblyTitle("Frame Clipper")]\n'
                        f'[assembly: AssemblyCopyright({json.dumps(copyright_notice)})]\n'
                        f'[assembly: AssemblyVersion("{version}")]\n'
                        f'[assembly: AssemblyFileVersion("{version}")]\n'
                        f'[assembly: AssemblyInformationalVersion("{version}")]\n', encoding="ascii")
    csc = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    icon = ROOT / "art/icons/approved/frame-clipper.ico"
    run([csc, "/nologo", "/target:winexe", "/platform:x64", "/optimize+", f"/out:{package / 'FrameClipper.exe'}",
         f"/win32icon:{icon}", f"/reference:{dll}", "/reference:System.Windows.Forms.dll",
         "/reference:System.Drawing.dll", "/reference:System.Web.Extensions.dll",
         HERE / "FrameClipper.cs", metadata], env=env)
    return build_info


def clean_generated(package, name):
    target = package / name
    if not target.exists():
        return
    if target.resolve(strict=True).parent != package.resolve(strict=True):
        raise RuntimeError(f"Generated test directory redirects outside the build: {target}")
    for attempt in range(8):
        try:
            shutil.rmtree(target)
            return
        except PermissionError:
            if attempt == 7:
                raise
            sleep(1)


def verify_build(package, record_dir):
    temp = package / "temp"
    temp.mkdir()
    fixture = temp / "媒体 验证.mkv"
    output = temp / "export-verification"
    output.mkdir()
    (output / "export verification directory ready").touch()
    shutil.copy2(HERE / "verify.js", temp / "verify.js")
    env = dict(os.environ, TEMP=str(temp), TMP=str(temp), TMPDIR=str(temp))
    run([package / "bin/ffmpeg.exe", "-nostdin", "-v", "error", "-xerror", "-f", "lavfi", "-i",
         "testsrc2=size=640x360:rate=4:duration=1,noise=alls=18:allf=u", "-c:v", "ffv1", "-threads:v", "1", fixture],
        env=env, timeout=30)
    source_hash = digest(fixture)
    log = temp / "verification.json"
    info = json.loads((package / "build-info.json").read_text(encoding="utf-8"))
    expected_version = f"{info['version']} ({info['compiled_iso_week']})"
    results = {}
    for window in ("wide", "compact"):
        log.unlink(missing_ok=True)
        options = ["--compact"] if window == "compact" else []
        result = subprocess.run([package / "FrameClipper.exe", "--verify", fixture, *options], cwd=package,
                                env=env, capture_output=True, timeout=110)
        evidence = json.loads(log.read_text(encoding="utf-8")) if log.exists() else {"ok": False}
        settings_path = package / "data/settings.json"
        settings = json.loads(settings_path.read_text(encoding="utf-8")) if settings_path.exists() else {}
        evidence.update({"exit_code": result.returncode, "source_unchanged": digest(fixture) == source_hash,
                         "locale_saved": settings.get("locale") == "en" and settings.get("revision", 0) > 1,
                         "runtime_under_package": (package / "runtime/EBWebView").is_dir(),
                         "verification_script_sha256": digest(HERE / "verify.js"),
                         "stderr": result.stderr.decode("utf-8", "replace")})
        exported = Path(evidence.get("export_path", ""))
        if not exported.is_file() or exported.resolve().parent != output.resolve():
            evidence["ok"] = False
        else:
            evidence["export_sha256"] = digest(exported)
        results[window] = evidence
        write_json(record_dir / "verification.json", results)
        print(json.dumps(evidence, ensure_ascii=True), flush=True)
        if (result.returncode or evidence.get("compact") != (window == "compact")
                or evidence.get("version") != expected_version
                or not all(evidence[key] for key in ("ok", "locale_saved", "source_unchanged", "runtime_under_package"))):
            raise RuntimeError(f"Desktop verification failed. See {record_dir / 'verification.json'}")
    for name in ("temp", "runtime", "data", "cache"):
        clean_generated(package, name)


def package_files(package):
    return {path.relative_to(package).as_posix(): digest(path) for path in sorted(package.rglob("*")) if path.is_file()}


def retire_clean_package(previous):
    version = previous["version"]
    old = BUILDS / version / "FrameClipper-Unpack-x64"
    if not VERSION_PATTERN.fullmatch(version) or not old.is_dir():
        return
    if old.resolve(strict=True) != old.absolute():
        return
    contents = list(old.rglob("*"))
    if any(path.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT for path in contents):
        return
    manifest = json.loads((old.parent / "manifest.json").read_text(encoding="utf-8"))
    managed = manifest["files_sha256"]
    directories = {parent for name in managed for parent in Path(name).parents}
    if any(path.is_dir() and path.relative_to(old) not in directories for path in contents):
        print(f"previous_package_retained={old}", flush=True)
        return
    if not manifest["verified"] or package_files(old) != managed:
        print(f"previous_package_retained={old}", flush=True)
        return
    for path in sorted(contents, key=lambda item: len(item.parts), reverse=True):
        if path.is_dir():
            path.rmdir()
        else:
            path.unlink()
    old.rmdir()
    print(f"retired_clean_package={old}", flush=True)


def accept_candidate(version, package, staging, manifest, *, keep_previous=False, leave_latest=False):
    if package_files(package) != manifest["files_sha256"]:
        raise RuntimeError("The candidate package no longer matches its build manifest.")
    verify_build(package, staging)
    run([sys.executable, HERE / "verify_worker.py", package, staging], timeout=150)
    if package_files(package) != manifest["files_sha256"]:
        raise RuntimeError("Application files changed during verification.")
    write_json(staging / "manifest.json", {**manifest, "verified": True})
    if leave_latest:
        return
    latest = BUILDS / "latest.json"
    previous = json.loads(latest.read_text(encoding="utf-8")) if latest.exists() else None
    marker = BUILDS / "latest.next"
    write_json(marker, {"version": version, "package": f"{version}/FrameClipper-Unpack-x64"})
    marker.replace(latest)
    if previous and previous.get("version") != version and not keep_previous:
        try:
            retire_clean_package(previous)
        except (OSError, ValueError, KeyError, TypeError) as error:
            print(f"Previous package cleanup did not complete: {error}", flush=True)


def main():
    parser = ArgumentParser(description="Build and verify a local Windows x64 Frame Clipper package.")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--compile-only", action="store_true", help="Build the candidate without updating the latest verified build.")
    action.add_argument("--verify-candidate", metavar="VERSION", help="Verify a compiled candidate using a normal Windows desktop session.")
    parser.add_argument("--keep-previous", action="store_true", help="Keep the previous verified package for migration rollback.")
    parser.add_argument("--leave-latest", action="store_true", help="Verify the candidate without changing the current local build marker.")
    args = parser.parse_args()
    if args.compile_only and (args.keep_previous or args.leave_latest):
        parser.error("--keep-previous and --leave-latest apply during verification.")
    BUILDS.mkdir(parents=True, exist_ok=True)
    with (BUILDS / "builder.lock").open("a+b") as lock:
        lock.seek(0)
        msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        version = args.verify_candidate or reserve_version()
        if not VERSION_PATTERN.fullmatch(version):
            parser.error("The candidate version must have four segments.")
        staging = BUILDS / version
        package = staging / "FrameClipper-Unpack-x64"
        if args.verify_candidate:
            manifest = json.loads((staging / "manifest.json").read_text(encoding="utf-8"))
            if manifest.get("verified") or manifest.get("version") != version:
                raise RuntimeError("Expected an unverified candidate matching this version.")
            if digest(HERE / "verify.js") != manifest["source_sha256"]["desktop/windows/verify.js"]:
                raise RuntimeError("The verification script changed since this candidate was built.")
            if digest(HERE / "verify_worker.py") != manifest["source_sha256"]["desktop/windows/verify_worker.py"]:
                raise RuntimeError("The media verification script changed since this candidate was built.")
            accept_candidate(version, package, staging, manifest,
                             keep_previous=args.keep_previous, leave_latest=args.leave_latest)
            print(f"built={package}", flush=True)
            return
        staging.mkdir()
        package.mkdir()
        print(f"candidate={package}", flush=True)
        inputs = snapshot()
        info = compile_build(package, version, staging)
        if snapshot()["source_sha256"] != inputs["source_sha256"]:
            raise RuntimeError("Source files changed during compilation. Build again from a fixed source snapshot.")
        manifest = {**info, **inputs, "files_sha256": package_files(package), "verified": False}
        write_json(staging / "manifest.json", manifest)
        if not args.compile_only:
            accept_candidate(version, package, staging, manifest,
                             keep_previous=args.keep_previous, leave_latest=args.leave_latest)
        print(f"built={package}", flush=True)


if __name__ == "__main__":
    main()
