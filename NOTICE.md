# 第三方组件

[English](#third-party-components) · [项目许可](LICENSE) · [版权声明](COPYRIGHT)

Frame Clipper 的源码采用 `GPL-3.0-or-later`。第三方组件各自保留原有版权、许可及署名。下表列出开发包用到的主要组件，完整依赖版本见 [npm 锁文件](frontend/package-lock.json) 和 [Cargo 锁文件](backend/Cargo.lock)。

| 组件 | 用途与许可记录 |
| --- | --- |
| React、React DOM、Scheduler | 界面与调度，MIT 许可。 |
| Lucide React | 界面图标，ISC 许可，含采用 MIT 许可的 Feather 图标部分。 |
| IBM Plex Sans、JetBrains Mono | 通过 Fontsource 提供，SIL Open Font License 1.1。 |
| FFmpeg、FFprobe | 媒体处理。Windows 构建固定工具版本并校验 SHA-256，具体构建与来源见[构建说明](docs/BUILD.md)。 |
| Microsoft Edge WebView2 | Windows 宿主。开发包使用 WebView2 加载器及托管程序集，运行时依赖本机 WebView2 Runtime。 |

[构建脚本](desktop/windows/build.py)将前端依赖的许可文本复制到开发包的 `licenses/`。发布 Windows 安装包前要逐项核对实际打包组件、对应源码、许可和再分发条件，见[工程规范](docs/SPEC.md#1-平台分发许可及本地化)。

## Third-party components

[简体中文](#第三方组件) · [Project license](LICENSE) · [Copyright](COPYRIGHT)

Frame Clipper source is licensed under `GPL-3.0-or-later`. Third-party components retain their own copyright, license and attribution notices. The [npm lockfile](frontend/package-lock.json) and [Cargo lockfile](backend/Cargo.lock) pin dependency versions.

| Component | Use and notices |
| --- | --- |
| React, React DOM, Scheduler | UI and scheduling. MIT. |
| Lucide React | Interface icons. ISC, with MIT-licensed portions from Feather. |
| IBM Plex Sans, JetBrains Mono | Distributed through Fontsource. SIL Open Font License 1.1. |
| FFmpeg, FFprobe | Media processing. The Windows build pins versions and verifies SHA-256 hashes. See the [build guide](docs/BUILD.md) for the binaries and their source. |
| Microsoft Edge WebView2 | Windows host. The development package uses the WebView2 loader and managed assembly with a locally installed WebView2 Runtime. |

The [build script](desktop/windows/build.py) copies frontend license texts into the development package’s `licenses/` directory. The [release checklist](docs/SPEC.md#1-平台分发许可及本地化) requires a review of the packaged components, corresponding source, licenses and redistribution terms before distributing an installer.

## Public binary distribution / 公开二进制分发

For a downloadable Windows installer, include the exact third-party copyright and license texts for the locked Cargo dependency closure, the Rust standard library and self-contained Windows GNU runtime used by the shipped media executable, and the actual NSIS installer toolchain. Preserve the original locked crate sources, runtime/source provenance, corresponding installer recipe and SHA-256 manifest. Before public distribution, validate installation, native GUI startup, synthetic still-frame export and uninstall in an isolated Windows environment. Do not bundle FFmpeg/FFprobe or the Evergreen WebView2 Runtime without a separate redistribution review.

Windows 公开安装包必须附齐锁定依赖、Rust 标准库、Windows GNU 运行时和实际安装工具链的版权、许可证、对应源码、来源与打包配方。并提供 SHA-256 校验清单与独立 Windows 实机验收。FFmpeg/FFprobe 及 WebView2 Evergreen Runtime 保持外置，除非另行完成再分发检查。
