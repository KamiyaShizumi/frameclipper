# Frame Clipper

Frame Clipper 是面向 Windows 10 和 11 的视频工具，用于按实际解码帧提取静帧与截取片段。Windows x64 开发版支持打开本地媒体、切换视频流、按时间或全片帧号定位和 PNG 预览。默认按需读取目标附近的帧，也可在设置中选择完整索引。打开、定位和完整索引均提供可取消的进度反馈。界面跟随系统浅色或深色外观。静帧文件与视频片段导出仍在开发。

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
