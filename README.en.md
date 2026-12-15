<p align="center">
  <img src="art/icons/approved/frame-clipper.png" width="96" height="96" alt="Frame Clipper">
</p>

<h1 align="center">Frame Clipper</h1>

<p align="center">Copyright &copy; 2026 KamiyaShizumi &middot; <a href="COPYRIGHT">Copyright</a> &middot; <a href="LICENSE">GPL-3.0-or-later</a></p>

<p align="center">
  <a href="README.md" lang="zh-Hans">简体中文</a> / <strong>English</strong>
</p>

<p align="center">
  <strong>Find an exact frame in a video. Save a still or copy a clip without re-encoding.</strong><br>
  Frame Clipper numbers decoded frames in presentation order and shows you which pixels, color metadata and audio tracks the export will retain.
</p>

<p align="center">
  <a href="releases/README.md"><img src="https://img.shields.io/badge/Series-0.2.0-34536B?style=flat-square" alt="Version series 0.2.0"></a>
  <img src="https://img.shields.io/badge/Windows-x64-0078D4?style=flat-square" alt="Windows x64">
  <img src="https://img.shields.io/badge/HDR_PNG-16_bit-007D92?style=flat-square" alt="16-bit HDR PNG">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0--or--later-4B5563?style=flat-square" alt="GPL-3.0-or-later"></a>
</p>

<p align="center">
  <a href="#export-a-still">Quick start</a> &nbsp;·&nbsp;
  <a href="#choose-an-output">Formats</a> &nbsp;·&nbsp;
  <a href="#build-from-source">Build</a> &nbsp;·&nbsp;
  <a href="releases/README.md">Releases</a> &nbsp;·&nbsp;
  <a href="#project-guide">Project guide</a>
</p>

<p align="center">
  <a href="docs/images/workspace.png"><img src="docs/images/workspace.png" width="100%" alt="Video preview and timeline on the left, with frame selection, format and destination controls on the right."></a><br>
  <sub>Windows desktop workspace · Synthetic Parallax.mp4 fixture · Click to view full size</sub>
</p>

## Export a still

1. Press <kbd>Ctrl</kbd> + <kbd>O</kbd> to open a video. Frame Clipper indexes on demand for the first preview. Frame numbers start at 1.
2. Press <kbd>Ctrl</kbd> + <kbd>G</kbd> to jump to a timestamp or frame number. Step with <kbd>←</kbd> and <kbd>→</kbd>, then choose **Grab Frame** to set the current frame as the export target.
3. Pick a format and output folder. Press <kbd>Ctrl</kbd> + <kbd>E</kbd> to review the conversion and sidecars, then choose **Start Export**.

For example, exporting frame 3,271 of `Theater.mkv` with sequence number 1 produces `Theater.mkv.3271.1.png`. If the name is taken, Frame Clipper advances the counter.

**Working through a sequence?** Use <kbd>Q</kbd>, <kbd>W</kbd>, <kbd>E</kbd>, <kbd>R</kbd>, <kbd>T</kbd>, <kbd>Y</kbd> or <kbd>U</kbd> to set the step size to 1, 2, 4, 8, 12, 24 or 30 frames. Use the arrow keys to move. To export several stills, enter a list of targets or set a fixed interval.

## Choose an output

| Goal | Output | What the export preserves |
| --- | --- | --- |
| Keep the decoded samples | RAW + JSON | Native `yuv420p` or `yuv420p10le` samples. JSON describes the layout, frame timestamp and color metadata. |
| View or edit an SDR still | PNG, PPM, PAM | 8- or 16-bit RGB at source dimensions. Preflight lists the conversion and metadata changes. |
| Save an HDR still | 16-bit PNG | A 10-bit, limited-range BT.2020/PQ 4:2:0 base layer converts to full-range RGB with the PQ transfer function intact. |
| Archive per-frame Dolby Vision metadata | Separate `.rpu` file | Frame Clipper matches the RPU to the HEVC access unit and saves it alongside the image and JSON. |
| Copy a Dolby Vision clip | MP4 | Profile 8.1 HEVC retains its in-stream RPU data. You can include one packet-aligned 48 kHz AAC-LC track. |

### Set the clip boundaries

Build the full index, then mark the first and last frames with <kbd>I</kbd> and <kbd>O</kbd>. Both frames are included. Start on an IDR frame and end immediately before the next IDR or at the end of the video. Each clip must fit within both 60 seconds and 2,048 frames. The current index covers up to 500,000 frames.

Preflight checks the cut points and audio packet boundaries. The exporter then compares compressed packets, decoded frames and timestamps. When copying AAC it also compares decoded audio samples. A compatible Profile 7 base layer can supply HDR stills; clip export requires Profile 8.1. See the [verification rules](docs/API.md#视频与-aac-原码截取).

## Build from source

The development build targets Windows x64. Windows 10 22H2 x64 is the tested baseline. The [engineering log](docs/HANDOFF.md) tracks Windows 11 validation.

Follow the [build guide](docs/BUILD.md) to prepare the GNU Rust toolchain, WebView2 and the pinned FFmpeg and FFprobe binaries. From the repository root, run:

```powershell
Push-Location frontend
npm.cmd ci --cache ../.agent-work/npm-cache
Pop-Location
python.exe desktop/windows/build.py --compile-only
```

Run `python.exe desktop/windows/build.py --verify-candidate <version>` with the four-part version printed by the build. After verification, open `FrameClipper.exe` in the directory identified by `.agent-work/desktop-build/latest.json`.

For a browser preview with synthetic media, see the [frontend guide](frontend/README.md).

## Project guide

| Where to look | Contents |
| --- | --- |
| [Build and test](docs/BUILD.md) · [Release history](releases/README.md) | Toolchain, Windows packages and tagged source snapshots |
| [Specification](docs/SPEC.md) · [Development guidelines](docs/INST.md) | Product requirements, collaboration and acceptance criteria |
| [Architecture](docs/ARCHITECTURE.md) · [Media API](docs/API.md) · [UI contract](contracts/v1/README.md) | Communication between the Rust media service and WebView2 |
| [Frontend](frontend/) · [Backend](backend/) · [Windows host](desktop/windows/) | Source code, module tests and desktop build scripts |
| [App icon](art/icons/README.md) · [Engineering log](docs/HANDOFF.md) | Icon sources, size checks and validation records |

## License

Copyright (C) 2026 [KamiyaShizumi](https://github.com/KamiyaShizumi). Frame Clipper is licensed under [GNU GPL version 3 or later](LICENSE) (`GPL-3.0-or-later`). [Copyright](COPYRIGHT) · [Third-party components](NOTICE.md#third-party-components)
