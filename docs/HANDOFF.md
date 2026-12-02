# Frame Clipper 工程交接

记录日期为 2026-11-29。依据 INST.md 和 SPEC.md 1.2，在本地 `main` 建立无界面原型。联合架构评估见 [ARCHITECTURE.md](ARCHITECTURE.md)，媒体数据模型见 [API.md](API.md)。

## 清理与复用

移除了旧音频工具专用源码、测试、Cargo 清单与锁文件及旧构建产物。将进程执行、取消、受限诊断输出和流式指纹迁入 `prototype/`，复用项目内已核验的 Rust、Binutils 和 FFmpeg/FFprobe。早期音频规范可在既有本地提交历史查验。中央登记覆盖上级工作区，Frame Clipper 尚无独立登记与已发放的专属美术包；候选审查参考中央共同美术规范 4.2.0。

## 原型和验证

- 探测流、章节及技术参数，区分时序视频和封面，计算源系统身份及完整 SHA-256，在索引前后复核源。
- 从解码呈现顺序建立帧号及时间映射，用精确整数计算范围；原型最多保留 500,000 条帧记录。
- 视频集成用例由 FFmpeg 即时合成，包含 VFR、B 帧、非零视频起始时间和独立音轨。Windows 10 上通过 3 项单元测试及 1 项视频集成测试，验证重复及缺失时间、首尾包含、音视频流选择、源变化与取消。指定帧的像素哈希与独立顺序解码一致。
- Clippy 全目标检查通过。用 CFR FFV1 夹具运行命令行 `range`，从 0.250 秒映射到第 2 帧，至第 4 帧得到 3 帧。
- 用户已选定 A01。正式 PNG 和含七种尺寸的 ICO 已交付，Windows 10 逐层加载成功。[图标材料](../art/icons/README.md)
- Antigravity 可开始模拟前端开发。已提供 v1 类型契约、可运行的模拟适配器、合成预览图和六项交互验证。接入真实媒体服务和最终技术栈作为后续联合工作。[前端开发交接](../handoff/frontend-v1/README.md)

## 固定开发构建

| 项目 | 实际值 |
| --- | --- |
| Windows | x64，Build 19045 |
| Rust | 1.100.1，`x86_64-pc-windows-gnu`，项目内 Binutils 2.47-5 |
| FFmpeg / FFprobe | `9.1-essentials_build-www.gyan.dev`，Windows x64 |
| 下载 ZIP SHA-256 | `b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd` |
| ffmpeg.exe SHA-256 | `ed8f66cb877087a96f5bbb40a2944f0e764f2ad8870d5cb647360d912e62bc07` |
| ffprobe.exe SHA-256 | `df0199f606faa88e9ad192732a7c3987acfb647663534c297772e17730611a08` |

该构建标记 `--enable-gpl --enable-version3`，用于本地原型。完整选项可通过 `-version` 获取。发布前需落实最终构建匹配的对应源码、配置、许可证、第三方声明及格式回归。[FFmpeg 下载页](https://ffmpeg.org/download.html) / [Gyan 构建页](https://www.gyan.dev/ffmpeg/builds/) / [FFmpeg 许可说明](https://ffmpeg.org/legal.html)

项目内 GNU 环境用现有本地 Cargo 缓存编译，并将已验证的 Binutils 与 Rust GNU 自包含工具目录加入当前进程 PATH。测试入口为 `cargo test --locked --manifest-path prototype/Cargo.toml -- --include-ignored`，其中 `FC_TEST_MEDIA_BIN` 选定上述构建。正式桌面技术栈待联合评估，持久索引、预览、静帧和视频文件导出、提交恢复及 Windows 11 和安装/卸载验收待开发。

## 2026-12-01 首轮前端构建与真实预览准备

- Antigravity 在 `frontend/` 完成 React、TypeScript 与 Vite 首轮实现。使用现有锁定依赖运行 `npm.cmd run typecheck`、`npm.cmd test` 和生产构建，14 项前端测试通过，构建内的 A01 与正式 PNG 的字节一致。v1 模拟适配器的 6 项测试通过。前端运行使用模拟适配器。
- 后端新增真实单帧 PNG 预览及二进制命令入口。Rust 的 4 项单元测试、2 项媒体集成测试和 Clippy 检查通过。1440 × 810 样本经命令行生成 1280 × 720 预览，VFR 样本的第 4 帧在 PNG 解码后与顺序解码的对应 RGBA 像素一致。测试同时检查了源文件变更拒绝、预先取消和源文件完整性。[媒体接口说明](API.md#真实预览的适配边界)
- 真实接入需要双方确认桌面适配层。现有视口处理 `fixture_asset`，接入时需解析 `local_handle` 并释放过期图像资源。当前索引请求使用首页 `first: 1, limit: 2000`，长媒体需增加翻页与连续导航验证。[前端视口](../frontend/src/components/PreviewViewport.tsx) / [索引请求](../frontend/src/App.tsx)
- 文案检查发现 7 个前端源文件仍以 U+00B7 作分隔符，包含两种语言资源和视口等组件。由前端负责人修订相应文案和集成测试断言。可在项目根目录用 `rg -n --pcre2 '\x{00B7}' frontend/src` 复查。
- 前端依赖和构建目录已列入项目 Git 忽略规则。源文件共核对 49 个，首轮前端内容按校验值保留。

## 2026-12-01 联席审计修订与首次构建准备

- **已作好首次构建准备**：Antigravity 已完成联席审计全部前端待办修订，前端现已作好首次构建准备，可由 Codex 执行第一版打包构建。
- **清除全部 `U+00B7` 分隔符**：已清理 `frontend/src` 内所有组件、语言资源（`zh-CN.ts`、`en.ts`）及集成测试中的 `U+00B7`，并在测试中加入防回归校验；复查 `frontend/src` 现存 `U+00B7` 为 0 处。
- **补充 `frame_format_changed` 本地化**：已在 `zh-CN.ts` 与 `en.ts` 的 `formatNotice` 中补充目标帧前画面格式变化的结构化错误文案。
- **真实预览 `local_handle` 解析与资源释放**：新增 `PreviewHandleResolver` 接口与默认 `blob:` 释放实现，[PreviewViewport.tsx](../frontend/src/components/PreviewViewport.tsx) 支持 `local_handle` 渲染，[App.tsx](../frontend/src/App.tsx) 在切换预览、丢弃迟到回复、切换流及卸载时及时释放过期句柄，并修复了时间线点击重复触发预览请求的问题。
- **长媒体分页索引与连续导航**：新增 [indexStore.ts](../frontend/src/core/indexStore.ts)（默认 `2000` 帧分页窗口），在步进、首末帧跳转、跳转弹窗与播放时按需加载对应分页，并在 [FrameTimeline.tsx](../frontend/src/components/FrameTimeline.tsx) 提供多页翻页控件。
- **复验结果**：`frontend/` 下 `npm.cmd run typecheck` 通过、`npm.cmd test`（4 个测试文件、17 项单元与集成测试）全部通过、`npm.cmd run build` 成功生成 `frontend/dist/`，`handoff/frontend-v1/mock.test.mjs` 6 项测试通过。

## 2026-12-01 首次本地构建

- 已根据 Antigravity 更新后的交接记录生成两项产物。Vite 生产前端位于 `.agent-work/first-build-20261201/frontend/`，启动时使用模拟适配器。Rust 优化版媒体后端位于 `.agent-work/first-build-20261201/media-backend/frame-clipper-prototype.exe`，目标为 `x86_64-pc-windows-gnu`，运行时使用项目内固定的 FFmpeg 和 FFprobe。
- 复验通过前端类型检查、17 项前端测试、6 项模拟适配器测试，以及 4 项 Rust 单元测试和 2 项真实媒体集成测试。经本地 HTTP 读取，前端 79 个文件均与磁盘产物一致，打包后的 A01 PNG 与批准文件字节一致。
- 在 Windows 10 22H2（19045）运行落盘后的优化版后端。合成样本的 `00:00:00.250` 至第 4 帧解析为第 2 至 4 帧，共 3 帧。第 2 帧的 160 × 96 PNG 解码后与 FFmpeg 顺序解码所得 RGBA 逐字节一致，源文件 SHA-256 未变化。
- 构建清单 `.agent-work/first-build-20261201/build-manifest.json` 记录 Git HEAD、工作树状态、来源快照、产物和固定工具的 SHA-256，以及测试结果。源文件快照采集于 2026-12-01 12:31:38 UTC，产物验证完成于 12:35:10 UTC（ISO 周 `2026.49`）。
- 在项目根目录运行 `python.exe -m http.server 4173 --bind 127.0.0.1 --directory .agent-work/first-build-20261201/frontend` 可本地预览前端。后端命令通过 `frame-clipper-prototype.exe --help` 查看，TOOL_DIR 使用 FFMPEG_9_1_ESSENTIALS_BIN 指向的已校验共享目录。
- 复现前端时在 `frontend/` 运行 `npm.cmd run build -- --outDir <新产物目录>`。后端沿用项目内 Rust、GNU Binutils 及 Cargo 缓存，在当前进程设置 `RUSTFLAGS='-C link-self-contained=yes'`，以 `cargo --config .agent-work/tools/rust/local-relay.toml build --offline --locked --release --target x86_64-pc-windows-gnu --manifest-path prototype/Cargo.toml` 编译。
- 本轮构建范围为可独立验证的前端和媒体原型。依据 [架构决策草案](ARCHITECTURE.md)，桌面宿主仍在评估，真实媒体接入、统一四段软件版本、Unpack 和 Install 交付及 Windows 11 验收待后续集成。

## 2026-12-01 WebView2 联审材料与原生静帧验证

- 维护者确认先验证 WebView2。Windows 10 22H2 x64 上，探针以 WebView2 加载前端生产构建，通过只读共享内存传输固定工具实际解码的 160 × 96 和 1920 × 1080 PNG。页面校验 SHA-256 和图像尺寸，释放共享缓冲并撤销 Blob URL，两个源样本均保持原样。[架构草案及复现命令](ARCHITECTURE.md#2026-12-01-webview2-首选验证)
- 材料可交 Antigravity 联审。建议先复验宿主并共同确认 `FrontendTransport` 注入、预览句柄和取消语义，之后验证实际媒体文件选择、索引复用及连续定位。Windows 11、干净系统离线部署、运行目录完整审计以及安装和卸载仍待验收。前端源文件、v1 共享契约和批准图标已对照首次构建的 SHA-256 核验。
- Rust 后端增加 `Tools::native_raw_frame`。当前支持 `yuv420p` 与 `yuv420p10le` 的已验证逐平面数据，8 位 VFR 非关键帧的 SHA-256 与顺序解码一致，65 × 33 的 10 位第 2 帧与已知源样本逐字节一致，复核了色度平面尺寸、取消、源变更拒绝和源文件完整性。后续导出仍需补齐计划确认、RAW/JSON 成组提交和持久化序号。[RAW 原型接口](API.md#原生-raw-像素验证)
- Rust 格式检查、4 项单元测试、3 项真实媒体集成测试、Clippy 和 Windows x64 优化构建均通过。

## 2026-12-01 Antigravity WebView2 联审与桥接适配

- **WebView2 探针独立复验通过**：在 Windows 10 22H2 x64（`10.0.19045`）复跑 `prototype/windows-webview2/run.py`，`160 × 96`（`total_ms=4834`，`transfer_and_decode_ms=22`）与 `1920 × 1080`（`total_ms=7754`，`transfer_and_decode_ms=150`）均以 `exit_code: 0` 通过，源样本哈希与 `runtime/` 目录检查均正常。[架构决策与桥接契约](ARCHITECTURE.md#2026-12-01-前端联审结论与-webview2-桥接契约-v1)
- **前端桥接与取消语义已就绪**：新增 [webview2Transport.ts](../frontend/src/core/webview2Transport.ts) 与 [hostBootstrap.ts](../frontend/src/core/hostBootstrap.ts)，并在 [main.tsx](../frontend/src/main.tsx) 与 [App.tsx](../frontend/src/App.tsx) 接入 `window.__FRAME_CLIPPER_HOST__` 引导、旧预览请求自动 `cancelPreview` 通知、只读共享缓冲 `releaseBuffer` 及上限淘汰（`maxPendingSharedBuffers = 4`）。
- **新增后端错误码本地化**：已在 `zh-CN.ts` 与 `en.ts` 补充 `raw_layout_unsupported`、`preview_cancelled` 与 `rpc_timeout` 文案，保持 `frontend/src` 内 `U+00B7` 为 0 处。
- **验证结果**：`frontend/` 下 `npm.cmd run typecheck` 通过、`npm.cmd test`（5 个测试文件、22 项单元与集成测试，含 `webview2Transport.test.ts` 5 项）全部通过、`npm.cmd run build` 成功、`handoff/frontend-v1/mock.test.mjs` 6 项测试通过。
- **下一步联合里程碑**：请 Codex 侧在 WebView2 桌面宿主注入 `window.__FRAME_CLIPPER_HOST__ = { protocol_version: 1, bridge: "webview2-v1" }` 并对接真实媒体服务（`openMedia`、`listDirectory`、分页 `getIndex`、`requestPreview` + `PostSharedBufferToScript`、`cancelPreview`），共同联调实际媒体文件选择、索引复用与连续逐帧定位。

## 2026-12-02 项目接管与 Windows 开发版

- 维护者确认联审完成，授权 Codex 接管前端、后端、UI/UX、桌面宿主及构建交付。Antigravity 后续仅接受维护者单独指派的重复性文本工作。继续在本地 `main` 开发，基准 `8689dbd`，构建清单另外保存未提交输入的完整 SHA-256。[职责更新](../INST.md#2-ai-开发职责硬性约束)
- `0.0.0.003` 首次验证真实桌面链路。`0.0.0.004` 增加完整媒体路径预选、目录回复防串扰和语言设置写入验证。`0.0.0.005` 在复用索引时复核源文件标识、大小和修改时间，源变化后要求重新打开。已验证的最新 Unpack 包为 `.agent-work/desktop-build/0.0.0.005/FrameClipper-Unpack-x64/`。旧包中与清单完全一致的程序文件已退役，构建和验证记录仍保留。
- Windows 10 22H2 x64 实测通过打开带中文文件名的合成视频、逐帧显示不同 PNG、语言设置写入及关于页版本。真实媒体服务通过 2,005 帧分页、取消后重新预览和拒绝已从外部修改的源文件的检查。测试源文件完整性检查通过。22 项前端测试、6 项模拟契约测试、7 项 Rust 测试及 Clippy 通过。
- 当前开发包使用本机已有 WebView2 Runtime 并包含固定 FFmpeg 与 FFprobe。静帧和视频文件导出、Windows 11、干净系统离线部署和正式安装卸载继续待验收。[本地构建与启动](../README.md#本地-windows-开发包)

## 2026-12-02 界面、性能与磁盘迭代

- `0.0.0.007` 是当前通过验证的 Windows x64 开发包。预览在宽窗口中获得更多空间，窄窗口将两块面板上下排列。时间线保留帧时长比例，只挂载当前可见范围及邻近帧。支持键盘调整面板宽度。UI 使用 A01 的 128 px 已有预览和 5 个 WOFF2 字体资源，中文使用系统字体回退。[A01 图标与批准记录](../art/icons/README.md) [Apple 窗口布局参考](https://developer.apple.com/design/human-interface-guidelines/designing-for-macos/)
- 索引预先计算格式稳定区间，复用重复帧类型和像素格式字串。Windows 进程在可取得兼容只读句柄时，每次预览只读一次完整源文件以校验摘要。WebView2 宿主用 128 KiB 缓冲分段传输 PNG。开发包对 FFmpeg 和 FFprobe 使用 NTFS 透明压缩，两个工具的逻辑内容与固定 SHA-256 一致。[媒体接口说明](API.md#windows-开发版桌面桥接)
- `0.0.0.006` 的窄窗口截图发现预览高度计算错误。`0.0.0.007` 修复并加入两个实际窗口的验收，确认 1240 × 780 和 780 × 620 都正常显示视频，宽窗口可用键盘调整分隔条，第二次启动后恢复语言设置。通过多段 PNG 传输、真实索引分页、取消和源文件变化检查。22 项前端测试、6 项模拟契约测试、8 项 Rust 测试及 Clippy 通过。

在同一 Windows 10 22H2 x64 环境下使用 640 × 360、2,005 帧 FFV1 合成样本。宽窗口各测一次会话的连续六次逐帧操作，报告按钮触发至新预览显示的中位数。私有内存为 75 ms 间隔采样峰值，磁盘占用为 Windows 对开发包文件报告的 NTFS 字节数。原始记录与宽、窄窗口截图位于 `.agent-work/ui-perf-20261202/`。实验程序副本和合成样本已清理。

| 指标 | 0.0.0.005 | 0.0.0.007 |
| --- | ---: | ---: |
| 同一页挂载的帧按钮 | 2,000 | 13 |
| 逐帧操作中位耗时 | 829 ms | 455 ms |
| 渲染进程私有内存峰值 | 113.25 MiB | 49.89 MiB |
| 进程树私有内存峰值 | 319.58 MiB | 273.95 MiB |
| 前端静态资源逻辑大小 | 2.40 MiB | 0.55 MiB |
| 开发包在 NTFS 上的磁盘占用 | 216.09 MiB | 132.33 MiB |
