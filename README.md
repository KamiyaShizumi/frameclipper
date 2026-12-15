<p align="center">
  <img src="art/icons/approved/frame-clipper.png" width="96" height="96" alt="Frame Clipper">
</p>

<h1 align="center">Frame Clipper</h1>

<p align="center">Copyright &copy; 2026 KamiyaShizumi &middot; <a href="COPYRIGHT">Copyright</a> &middot; <a href="LICENSE">GPL-3.0-or-later</a></p>

<p align="center">
  <strong>简体中文</strong> / <a href="README.en.md" lang="en">English</a>
</p>

<p align="center">
  <strong>在 Windows 上逐帧定位画面，导出静帧或原码片段。</strong><br>
  帧号按画面的实际呈现顺序排列。导出前就能核对像素格式、色彩信息和音轨。
</p>

<p align="center">
  <a href="releases/README.md"><img src="https://img.shields.io/badge/Series-0.2.0-34536B?style=flat-square" alt="Version series 0.2.0"></a>
  <img src="https://img.shields.io/badge/Windows-x64-0078D4?style=flat-square" alt="Windows x64">
  <img src="https://img.shields.io/badge/HDR_PNG-16_bit-007D92?style=flat-square" alt="16-bit HDR PNG">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0--or--later-4B5563?style=flat-square" alt="GPL-3.0-or-later"></a>
</p>

<p align="center">
  <a href="#导出一张静帧">快速上手</a> &nbsp;·&nbsp;
  <a href="#选择输出格式">输出格式</a> &nbsp;·&nbsp;
  <a href="#从源码构建">从源码构建</a> &nbsp;·&nbsp;
  <a href="releases/README.md">版本记录</a> &nbsp;·&nbsp;
  <a href="#文档导航">文档导航</a>
</p>

<p align="center">
  <a href="docs/images/workspace.png"><img src="docs/images/workspace.png" width="100%" alt="左侧为带时间轴的视频预览，右侧为静帧目标、格式和输出目录。"></a><br>
  <sub>Windows 桌面版 · 合成测试视频 Parallax.mp4 · 点击查看原图</sub>
</p>

## 导出一张静帧

1. 按 <kbd>Ctrl</kbd> + <kbd>O</kbd> 打开视频。首次预览按需建立索引，帧号从 1 开始。
2. 按 <kbd>Ctrl</kbd> + <kbd>G</kbd> 跳到指定时间或帧号，用 <kbd>←</kbd> 和 <kbd>→</kbd> 微调。选 **抓取当前帧**，把画面对应的帧号填入静帧面板。
3. 选格式和输出目录，按 <kbd>Ctrl</kbd> + <kbd>E</kbd> 预检。核对颜色转换和伴随文件后，点 **开始导出**。

例如，取出 `Theater.mkv` 的第 3,271 帧，若下一个全局序号是 1，输出文件就是 `Theater.mkv.3271.1.png`。同名文件会自动避让。

**连续选帧**　按 <kbd>Q</kbd>、<kbd>W</kbd>、<kbd>E</kbd>、<kbd>R</kbd>、<kbd>T</kbd>、<kbd>Y</kbd>、<kbd>U</kbd> 分别切换到 1、2、4、8、12、24、30 帧步长，再用方向键移动。一次取多帧时，切换到 **批量列表** 或 **固定间隔**。

## 选择输出格式

| 目标 | 输出 | 核对内容 |
| --- | --- | --- |
| 保存解码后的原始采样 | RAW + JSON | 保留 `yuv420p` 或 `yuv420p10le` 样本。JSON 记录像素布局、帧时间和色彩信息。 |
| 查看或编辑 SDR 静帧 | PNG、PPM、PAM | 按源尺寸转换为 8 位或 16 位 RGB。预检列出转换与元数据差异。 |
| 提取 HDR 静帧 | 16 位 PNG | 适用于 10 位、限幅、BT.2020/PQ、4:2:0 基本层。输出全幅 RGB，保留 PQ 曲线。 |
| 归档单帧 Dolby Vision 动态数据 | 独立的 `.rpu` 文件 | 从 HEVC 访问单元提取对应帧的 RPU，随图像和 JSON 保存。 |
| 截取 Dolby Vision 原码片段 | MP4 | 支持 Profile 8.1 HEVC，逐帧保留码流中的 RPU。可选一条包边界对齐的 48 kHz AAC-LC 音轨。 |

### 如何选取截片范围

先建立完整索引，再用 <kbd>I</kbd> 和 <kbd>O</kbd> 标记首尾帧，两端都计入片段。起点选 IDR 帧，终点选下一个 IDR 的前一帧或视频末帧。每段最长 60 秒、最多 2,048 帧。当前索引上限为 500,000 帧。

预检会核对切点和音频包边界。导出时，程序再比对压缩包、解码后的画面和时间戳；保留 AAC 时还会核对解码样本。Profile 7 可在具备兼容基本层时提取 HDR 静帧，视频截取限 Profile 8.1。详见[媒体接口与校验规则](docs/API.md#视频与-aac-原码截取)。

## 从源码构建

当前提供 Windows x64 开发版构建流程。桌面基线为 Windows 10 22H2 x64，Windows 11 验收进度见[工程记录](docs/HANDOFF.md)。

按[构建说明](docs/BUILD.md)准备 GNU Rust 工具链、WebView2、固定版本的 FFmpeg 与 FFprobe，再从仓库根目录运行：

```powershell
Push-Location frontend
npm.cmd ci --cache ../.agent-work/npm-cache
Pop-Location
python.exe desktop/windows/build.py --compile-only
```

用构建输出的四段版本号执行 `python.exe desktop/windows/build.py --verify-candidate <版本号>`。验收通过后，按 `.agent-work/desktop-build/latest.json` 指向的目录启动 `FrameClipper.exe`。

只想试试界面？[前端说明](frontend/README.md)提供带合成素材的浏览器预览。

## 文档导航

| 入口 | 内容 |
| --- | --- |
| [构建与验证](docs/BUILD.md) · [版本记录](releases/README.md) | 环境配置、Windows 开发包、已标记的源码快照 |
| [产品规范](docs/SPEC.md) · [开发约定](docs/INST.md) | 目标功能、协作方式与验收标准 |
| [架构](docs/ARCHITECTURE.md) · [媒体 API](docs/API.md) · [界面契约](contracts/v1/README.md) | Rust 媒体服务与 WebView2 的接口边界 |
| [前端](frontend/) · [后端](backend/) · [Windows 宿主](desktop/windows/) | 源码、模块测试和桌面构建入口 |
| [应用图标](art/icons/README.md) · [开发记录](docs/HANDOFF.md) | 图标原始素材、尺寸校验和历次工程验证 |

## 许可

Copyright (C) 2026 [KamiyaShizumi](https://github.com/KamiyaShizumi)。Frame Clipper 采用 [GNU GPL 第 3 版或任意后续版本](LICENSE)（`GPL-3.0-or-later`）。[版权声明](COPYRIGHT) · [第三方组件](NOTICE.md)
