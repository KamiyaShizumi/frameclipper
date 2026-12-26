# Windows 构建与验证

Windows 开发包的构建入口是 [`desktop/windows/build.py`](../desktop/windows/build.py)。从包含 Git 元数据的项目工作树执行，清单将记录提交号和源码摘要。

## 工具

| 工具 | 本项目使用的配置 |
| --- | --- |
| Git、Python、Node.js 和 npm | 已验证 Python 3.13.3、Node.js 24.12.0 和 npm 11.6.2 |
| Rust 和 GNU Binutils | Rust 1.100.1，目标 `x86_64-pc-windows-gnu`。构建优先读取 `.agent-work/tools/rust/` 和 `.agent-work/tools/binutils/bin/`，也可使用 PATH 中的工具 |
| .NET Framework 和 WebView2 | 用 .NET Framework 4.0.30319 x64 自带编译器，以及 Visual Studio 2022 Build Tools 中的 x64 WebView2 驱动和托管程序集。验收或运行时需要本机 WebView2 Runtime |
| FFmpeg 和 FFprobe | 固定使用 Gyan 的 `9.1-essentials_build-www.gyan.dev` Windows x64 构建。将 `FFMPEG_9_1_ESSENTIALS_BIN` 指向含两份可执行文件的 `bin` 目录。构建脚本校验实际文件的 SHA-256 |

现有工作站通过 `FFMPEG_9_1_ESSENTIALS_BIN` 使用共享的 FFmpeg 安装。单项目工具副本也可放在 `.agent-work/tools/ffmpeg/ffmpeg-9.1-essentials_build/bin/`。媒体工具来源见 [Gyan Windows Builds](https://www.gyan.dev/ffmpeg/builds/)，精确校验值见 [构建配置](../desktop/windows/build.py)。

## 安装前端依赖

从项目根目录执行。npm 依照 `frontend/package-lock.json` 安装。

```powershell
Push-Location frontend
npm.cmd ci --cache ../.agent-work/npm-cache
Pop-Location
```

## 生成并验收 Windows x64 开发包

```powershell
python.exe desktop/windows/build.py --compile-only
python.exe desktop/windows/build.py --verify-candidate <构建输出的四段版本号>
```

在常规 Windows 桌面会话执行验收。核对目录结构等迁移时，可给验收命令加上 `--keep-previous`，保留旧开发包供回退。[VERSION](../VERSION) 是当前发布序列的下限。构建器从该下限、本地构建目录与计数记录、已获取的四段版本标签中选最高值，再增加构建号。新序列从 001 开始。维护者应在同一工作树串行分配拟发布的版本号。

通过验收后，`.agent-work/desktop-build/latest.json` 指向可启动的本地开发包。运行包内的 `FrameClipper.exe`。同一版本目录下的 `manifest.json`、`verification.json` 和 `media-service-verification.json` 分别记录源码、文件校验值、窗口验收和媒体服务检查。程序运行数据保存在包根目录内。

## 单模块检查

- 从项目根目录运行 `python.exe -B desktop/windows/test_version.py`，检查版本对齐、构建号分配和进位。
- React 前端的类型检查、测试和浏览器预览见[前端说明](../frontend/README.md)。
- 从项目根目录运行 `node --test contracts/v1/mock.test.mjs` 验证模拟接口。
- 已配置 GNU Rust 和 Binutils 时，可运行下面的 Rust 检查。媒体测试使用项目内生成的样本。

```powershell
$env:FC_TEST_MEDIA_BIN = (Resolve-Path $env:FFMPEG_9_1_ESSENTIALS_BIN).ProviderPath
$env:RUSTFLAGS = '-C link-self-contained=yes'
cargo test --locked --target x86_64-pc-windows-gnu --manifest-path backend/Cargo.toml -- --include-ignored
cargo clippy --locked --all-targets --target x86_64-pc-windows-gnu --manifest-path backend/Cargo.toml -- -D warnings
```

本项目已有本地 Rust 工具时，将 `.agent-work/tools/rust/cargo/bin/` 和 `.agent-work/tools/binutils/bin/` 加入当前进程 PATH，再将 `CARGO_HOME` 与 `RUSTUP_HOME` 指向该 Rust 目录下的 `cargo/` 与 `rustup/`。保留有离线缓存时，可为 Cargo 追加 `--config .agent-work/tools/rust/local-relay.toml` 和子命令的 `--offline` 参数。

需要隔离复验共享缓冲时，可复用首次组件构建运行 [WebView2 探针](ARCHITECTURE.md#2026-12-01-webview2-首选验证)。日常验收使用上面的完整桌面构建。

## Public release gate / 发行验收

- Use the exact Git revision and dependency lockfiles to identify the shipped dependency closure. Include original copyright and license texts, the corresponding sources and build/installer recipe, and exact Rust/GNU/NSIS provenance. Review the actual packaged binaries, not only the dependency manifest.
- Verify installed payloads against the SHA-256 manifest. Separately verify install, native GUI, synthetic frame export, uninstall and preservation of user-created files in an isolated Windows environment. Keep external prerequisites out of the package unless separately approved for redistribution.
- For notice-only reissues, explicitly distinguish packaging revisions from application versions. Keep the original tag and record the new asset names and checksums.
