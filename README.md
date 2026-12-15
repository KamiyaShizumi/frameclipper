<p align="center">
  <img src="art/icons/approved/frame-clipper.png" width="96" height="96" alt="Frame Clipper 图标">
</p>

<h1 align="center">Frame Clipper</h1>

<p align="center">
  <strong>简体中文</strong> / <a href="README.en.md" lang="en">English</a>
</p>

<p align="center">
  <strong>按时间找到镜头，再用方向键选出想要的那一帧。</strong><br>
  在 Windows 上保存原尺寸画面、批量提取静帧，或截取 Dolby Vision 片段。
</p>

<p align="center">
  <a href="releases/README.md"><img src="https://img.shields.io/badge/Series-0.2.0-34536B?style=flat-square" alt="0.2.0"></a>
  <img src="https://img.shields.io/badge/Windows-x64-0078D4?style=flat-square" alt="Windows x64">
  <img src="https://img.shields.io/badge/HDR_PNG-16_bit-007D92?style=flat-square" alt="16-bit HDR PNG">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0--or--later-4B5563?style=flat-square" alt="GPL-3.0-or-later"></a>
</p>

<p align="center">
  <a href="#导出一张静帧"><strong>快速上手</strong></a> &nbsp;/&nbsp;
  <a href="#选择输出格式">输出格式</a> &nbsp;/&nbsp;
  <a href="#从源码构建">从源码构建</a> &nbsp;/&nbsp;
  <a href="releases/README.md">版本记录</a>
</p>

<p align="center">
  <a href="docs/images/workspace.png"><img src="docs/images/workspace.png" width="100%" alt="Frame Clipper 正在预览 Parallax.mp4 的第一帧，右侧已选中单帧和 PNG 格式。"></a><br>
  <sub>左侧预览画面，右侧选择帧号、格式和保存位置。</sub>
</p>

## 导出一张静帧

1. 按 <kbd>Ctrl</kbd> + <kbd>O</kbd> 打开视频。预览时，Frame Clipper 会按需为当前镜头建立索引。
2. 按 <kbd>Ctrl</kbd> + <kbd>G</kbd> 跳到时间点或帧号，用 <kbd>←</kbd> 和 <kbd>→</kbd> 逐帧比较。选好后，点击 **抓取当前帧**。
3. 选择格式和输出目录，按 <kbd>Ctrl</kbd> + <kbd>E</kbd> 查看导出预检，再点 **开始导出**。

比较多个镜头时，可以在 **批量列表** 中填写几个帧号，一次导出对应画面。想观察一段连续动作，可以选 **固定间隔**，例如每 24 帧取一张。

帧号从 1 开始，按画面播放顺序排列。文件名保留原视频名和帧号，例如 `Theater.mkv.3271.1.png` 对应第 3,271 帧。遇到同名文件时，末尾序号自动递增。

## 选择输出格式

| 用途 | 格式 | 保存内容 |
| --- | --- | --- |
| 编辑 SDR 画面 | PNG、PPM、PAM | 原尺寸的 8 位或 16 位 RGB 图像 |
| 保存 HDR 画面 | 16 位 PNG | BT.2020 色域和 PQ 曲线 |
| 分析原始像素 | RAW + JSON | 原生 YUV 采样，以及像素布局、时间戳和色彩信息 |
| 归档 Dolby Vision 动态元数据 | `.rpu` | 与这一帧匹配的 RPU，随图像和 JSON 一起保存 |

<details>
<summary>静帧规格与步长快捷键</summary>

RAW 支持 `yuv420p` 和 `yuv420p10le`。HDR PNG 将 10 位限幅 BT.2020/PQ 4:2:0 基本层转换为 16 位全幅 RGB。带 HDR10 兼容基本层的 Dolby Vision Profile 7 和 8.1 也适用。

| 快捷键 | Q | W | E | R | T | Y | U |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 每次移动的帧数 | 1 | 2 | 4 | 8 | 12 | 24 | 30 |

</details>

## 截取 Dolby Vision 片段

对于 Dolby Vision Profile 8.1 的 HEVC MP4，Frame Clipper 可以直接复制视频码流，保留逐帧动态元数据。需要声音时，可选一条与切点对齐的 48 kHz AAC-LC 音轨。

建立完整索引后，用 <kbd>I</kbd> 标记起点，<kbd>O</kbd> 标记终点。两端画面都会保留。选择一个 IDR 帧作为起点，终点选下一个 IDR 的前一帧或视频末帧。预检会核对画面和音频的切点。

每段最长 60 秒，最多 2,048 帧。索引覆盖前 500,000 帧。详见[原码截取规则](docs/API.md#视频与-aac-原码截取)。

## 从源码构建

[Windows 构建指南](docs/BUILD.md)列出了 Rust GNU、WebView2、FFmpeg 和 FFprobe 的版本及配置。在仓库根目录运行：

```powershell
Push-Location frontend
npm.cmd ci --cache ../.agent-work/npm-cache
Pop-Location
python.exe desktop/windows/build.py --compile-only
```

用构建输出的四段版本号运行 `python.exe desktop/windows/build.py --verify-candidate <版本号>`。完成后，打开 `.agent-work/desktop-build/latest.json` 指向的目录，启动 `FrameClipper.exe`。

[浏览器界面预览](frontend/README.md) / [版本记录](releases/README.md) / [媒体接口](docs/API.md) / [架构](docs/ARCHITECTURE.md)

<details>
<summary>源码与设计文档</summary>

- [前端](frontend/) / [媒体服务](backend/) / [Windows 宿主](desktop/windows/) / [界面契约](contracts/v1/README.md)
- [应用图标](art/icons/README.md) / [工程记录](docs/HANDOFF.md)

</details>

## 许可

Copyright (C) 2026 [KamiyaShizumi](https://github.com/KamiyaShizumi)。Frame Clipper 采用 [GNU GPL 第 3 版或任意后续版本](LICENSE)（`GPL-3.0-or-later`）。

[版权声明](COPYRIGHT) / [第三方许可](https://github.com/KamiyaShizumi/frameclipper/blob/b88d3f42233cbd11f2338545e8460e2d32c19bea/NOTICE.md)
