# Frame Clipper

Frame Clipper 是面向 Windows 10 和 11 的开源视频工具，用于按实际解码帧提取静帧与截取片段。当前 Windows x64 本地开发包已接入真实媒体打开、帧索引和逐帧 PNG 预览。静帧文件及视频片段导出仍在开发。

- [启动指令](INST.md)和[工程规范](SPEC.md)定义产品范围、职责和验收要求。
- [架构评估](docs/ARCHITECTURE.md)、[接口草案](docs/API.md)和[工程交接](docs/HANDOFF.md)记录原型及后续开发事项。
- [A01 正式图标及候选资料](art/icons/README.md)包含已验证的 PNG、ICO 和实际尺寸预览。
- [Antigravity 前端开发交接](handoff/frontend-v1/README.md)提供类型契约、模拟接口与验收流程。
- [前端运行说明](frontend/README.md)提供 Antigravity 首轮前端的构建和测试入口。

## 本地 Windows 开发包

从项目根目录执行 `python.exe desktop/windows/build.py --compile-only`，按输出取得四段构建版本。随后在正常 Windows 用户会话执行 `python.exe desktop/windows/build.py --verify-candidate <版本>`。验证成功的包由 `.agent-work/desktop-build/latest.json` 指向，直接启动包内的 `FrameClipper.exe`。构建复用项目内工具以及本机现有 WebView2 SDK，运行需要 Windows x64 系统上可用的 WebView2 Runtime。`manifest.json` 和 `verification.json` 与对应版本并存，包含工作树来源、产物校验值和 UI 实测结果。

## 运行媒体原型

在项目根目录执行。Windows 桌面构建使用 Node/npm、Python、Visual Studio Build Tools 内的 WebView2 组件，以及固定的 Rust 1.100.1 GNU 和 FFmpeg 9.1 x64 Essentials。GNU 编译器、Binutils 和本地离线 Cargo 缓存保留在项目目录，现有构建以这套链接目标验证。MSVC 版适用于其他项目。

本机通过 FFMPEG_9_1_ESSENTIALS_BIN 取得与 iTunes Upload Helper 共用的源码配套构建。原项目工具副本由共享位置接替。新设备按工程交接准备 GNU 目标，并把该变量指向校验匹配的 FFmpeg/ffprobe bin 目录。桌面候选用 python desktop/windows/build.py --compile-only 构建，成品仍携带锁定的媒体工具。[工程交接](docs/HANDOFF.md)

```powershell
$frameRust = (Resolve-Path .agent-work/tools/rust).ProviderPath
$env:CARGO_HOME = Join-Path $frameRust cargo
$env:RUSTUP_HOME = Join-Path $frameRust rustup
$frameCargo = Join-Path $env:CARGO_HOME bin/cargo.exe
$frameConfig = Join-Path $frameRust local-relay.toml
$frameSysroot = & (Join-Path $env:CARGO_HOME bin/rustc.exe) --print sysroot
$frameLinker = Join-Path $frameSysroot lib/rustlib/x86_64-pc-windows-gnu/bin/self-contained
$frameBinutils = (Resolve-Path .agent-work/tools/binutils/bin).ProviderPath
$env:Path = "$frameBinutils;$frameLinker;$env:Path"
$env:RUSTFLAGS = '-C link-self-contained=yes'
$mediaTools = (Resolve-Path $env:FFMPEG_9_1_ESSENTIALS_BIN).ProviderPath
$env:FC_TEST_MEDIA_BIN = $mediaTools
& $frameCargo --config $frameConfig build --offline --locked --target x86_64-pc-windows-gnu --manifest-path prototype/Cargo.toml
& $frameCargo --config $frameConfig test --offline --locked --target x86_64-pc-windows-gnu --manifest-path prototype/Cargo.toml -- --include-ignored
$core = '.\prototype\target\x86_64-pc-windows-gnu\debug\frame-clipper-prototype.exe'
& $core probe $mediaTools 'C:\Media\sample.mp4'
& $core index $mediaTools 'C:\Media\sample.mp4' 0
& $core locate $mediaTools 'C:\Media\sample.mp4' 0 t:00:00:00.500
& $core range $mediaTools 'C:\Media\sample.mp4' 0 f:2 f:8
& $core hash $mediaTools 'C:\Media\sample.mp4' 0 f:4
```

视频流索引以 `probe` 结果为准。原型验证帧号、时间映射和范围计算，可用 `preview-png` 获取真实预览帧。命令以二进制标准输出返回 PNG，正式桌面接入与导出工程仍在开发。[媒体接口说明](docs/API.md)

## 开发者和许可证

开发者为 [KamiyaShizumi](https://github.com/KamiyaShizumi)。项目以 [GNU General Public License](LICENSE) version 3 or (at your option) any later version 授权，SPDX 标识为 `GPL-3.0-or-later`。
