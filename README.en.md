<p align="center">
  <img src="art/icons/approved/frame-clipper.png" width="96" height="96" alt="Frame Clipper icon">
</p>

<h1 align="center">Frame Clipper</h1>

<p align="center">
  <a href="README.md" lang="zh-Hans">简体中文</a> / <strong>English</strong>
</p>

<p align="center">
  <strong>Jump to a scene, then use the arrow keys to find the right frame.</strong><br>
  Save full-size stills, sample a sequence at regular intervals, or trim a Dolby Vision clip on Windows.
</p>

<p align="center">
  <a href="releases/README.md"><img src="https://img.shields.io/badge/Series-0.2.0-34536B?style=flat-square" alt="0.2.0"></a>
  <img src="https://img.shields.io/badge/Windows-x64-0078D4?style=flat-square" alt="Windows x64">
  <img src="https://img.shields.io/badge/HDR_PNG-16_bit-007D92?style=flat-square" alt="16-bit HDR PNG">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0--or--later-4B5563?style=flat-square" alt="GPL-3.0-or-later"></a>
</p>

<p align="center">
  <a href="#export-a-still"><strong>Quick start</strong></a> &nbsp;/&nbsp;
  <a href="#choose-an-output">Formats</a> &nbsp;/&nbsp;
  <a href="#build-from-source">Build from source</a> &nbsp;/&nbsp;
  <a href="releases/README.md">Release notes</a>
</p>

<p align="center">
  <a href="docs/images/workspace.png"><img src="docs/images/workspace.png" width="100%" alt="Frame Clipper showing the first frame of Parallax.mp4 with Single and PNG selected on the right."></a><br>
  <sub>Preview on the left. Frame number, format, and destination on the right.</sub>
</p>

## Export a still

1. Press <kbd>Ctrl</kbd> + <kbd>O</kbd> to open a video. Frame Clipper indexes the area around the playhead as you preview it.
2. Press <kbd>Ctrl</kbd> + <kbd>G</kbd> to jump to a time or frame number. Compare adjacent frames with <kbd>←</kbd> and <kbd>→</kbd>, then select **Grab Frame**.
3. Choose a format and output folder. Press <kbd>Ctrl</kbd> + <kbd>E</kbd> to review the export, then select **Start Export**.

**Comparing several shots?** Enter their frame numbers in **Batch List** to export them together. To see how a scene changes over time, use **Fixed Interval** to save a still every 24 frames, for example.

Frame numbers start at 1 and follow playback order. Each filename includes the source name and frame number. For example, `Theater.mkv.3271.1.png` is frame 3,271. If a name is taken, the last number increments.

## Choose an output

| Task | Format | What you get |
| --- | --- | --- |
| Edit an SDR still | PNG, PPM, PAM | 8-bit or 16-bit RGB at the original dimensions |
| Save an HDR still | 16-bit PNG | BT.2020 color and the PQ transfer function |
| Inspect pixel values | RAW + JSON | Native YUV samples with layout, timing, and color metadata |
| Archive Dolby Vision metadata | `.rpu` | The matching frame’s RPU alongside the image and JSON |

<details>
<summary>Still image specifications and frame step shortcuts</summary>

RAW supports `yuv420p` and `yuv420p10le`. HDR PNG converts a 10-bit limited-range BT.2020/PQ 4:2:0 base layer to 16-bit full-range RGB. This includes Dolby Vision Profile 7 and 8.1 sources with an HDR10-compatible base layer.

| Key | Q | W | E | R | T | Y | U |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Frames per step | 1 | 2 | 4 | 8 | 12 | 24 | 30 |

</details>

## Trim a Dolby Vision clip

For Dolby Vision Profile 8.1 HEVC in MP4, Frame Clipper copies the video stream directly and keeps the dynamic metadata for each frame. You can include one 48 kHz AAC-LC track if its packet boundaries align with the cut.

Build a full index, then mark the first frame with <kbd>I</kbd> and the last with <kbd>O</kbd>. Both frames are included. Start on an IDR frame and end just before the next IDR or on the last frame of the video. Preflight checks both the video and audio boundaries.

Each clip can span up to 60 seconds and 2,048 frames. The index covers the first 500,000 frames. See the [stream copy rules](docs/API.md#视频与-aac-原码截取).

## Build from source

The [Windows build guide](docs/BUILD.md) lists the Rust GNU, WebView2, FFmpeg, and FFprobe requirements. Run these commands at the repository root:

```powershell
Push-Location frontend
npm.cmd ci --cache ../.agent-work/npm-cache
Pop-Location
python.exe desktop/windows/build.py --compile-only
```

Run `python.exe desktop/windows/build.py --verify-candidate <version>` with the four-part version from the build output. Open the folder listed in `.agent-work/desktop-build/latest.json` and launch `FrameClipper.exe`.

[Browser preview](frontend/README.md) / [Release notes](releases/README.md) / [Media API](docs/API.md) / [Architecture](docs/ARCHITECTURE.md)

<details>
<summary>Source and design notes</summary>

- [Frontend](frontend/) / [Media service](backend/) / [Windows host](desktop/windows/) / [UI contract](contracts/v1/README.md)
- [App icon](art/icons/README.md) / [Engineering notes](docs/HANDOFF.md)

</details>

## License

Copyright (C) 2026 [KamiyaShizumi](https://github.com/KamiyaShizumi) Frame Clipper is licensed under the [GNU General Public License, version 3 or (at your option) any later version](LICENSE) (`GPL-3.0-or-later`).

[Copyright](COPYRIGHT) / [Third-party notices](https://github.com/KamiyaShizumi/frameclipper/blob/b88d3f42233cbd11f2338545e8460e2d32c19bea/NOTICE.md)
