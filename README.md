# Frame Clipper

Frame Clipper 是面向 Windows 10 和 11 的视频工具，用于按实际解码帧提取静帧与截取片段。Windows x64 开发版支持本地媒体、按需索引、完整索引及原始帧定位。桌面静帧导出提供原生 RAW（含 JSON）、符合条件的 SDR PNG、PPM、PAM 和 16 位 BT.2020/PQ HDR PNG。符合条件的 Dolby Vision HEVC 可逐帧保存 RPU 伴随文件。视频截取支持 Dolby Vision Profile 8.1 MP4 在已核实 IDR 边界上的原码复制。默认只输出参考视频，可选保留一条完整包边界对齐的 48 kHz AAC-LC 音轨。右侧面板可选择目标和目录、核对预检结果并跟踪写入。

## 从这里开始

- [构建和验证](docs/BUILD.md)列出准备工具、构建 Windows 开发版和运行测试的步骤。
- [版本记录](releases/README.md)对应已标记的源码版本、验收结果和 GitHub Releases。
- [工程规范](SPEC.md)和[项目指令](INST.md)定义功能、平台和交付要求。

## 项目目录

| 目录 | 内容 |
| --- | --- |
| [`frontend/`](frontend/README.md) | React 界面、本地化和组件测试 |
| [`backend/`](backend/Cargo.toml) | Rust 媒体服务、诊断命令和媒体集成测试 |
| [`desktop/windows/`](desktop/windows/) | Windows 宿主、构建脚本和桌面验收 |
| [`contracts/v1/`](contracts/v1/README.md) | 前端接口类型、模拟适配器及合成夹具 |
| [`art/icons/`](art/icons/README.md) | 已选 A01 图标、候选原图及尺寸预览 |
| [`docs/`](docs/) | [接口](docs/API.md)、[架构](docs/ARCHITECTURE.md)和[开发交接](docs/HANDOFF.md) |
| [`releases/`](releases/README.md) | 按四段版本号保存的发布记录 |

本机构建的程序、开发工具和运行数据保存在 `.agent-work/`。Git 追踪人可维护的源码、资源、配置和文档。

## 开发者和许可证

[版权声明](COPYRIGHT)记录 `Copyright (C) 2026 KamiyaShizumi`。项目以 [GNU General Public License](LICENSE) version 3 or (at your option) any later version 授权，SPDX 标识为 `GPL-3.0-or-later`。[开发者主页](https://github.com/KamiyaShizumi)
