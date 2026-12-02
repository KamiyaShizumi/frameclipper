# 架构决策草案 001

状态为评估中。Rust 与 FFmpeg/FFprobe 当前仅用于无界面媒体原型。最终桌面方案须由 Codex 与 Antigravity 共同验证并确认。

| 候选方案 | 原型关注点 | 带样本验证的决策依据 |
| --- | --- | --- |
| Rust 媒体服务与 WebView 桌面层 | 复用原型边界和共享 JSON/类型，自有控件与二进制数据传输 | Windows 10 部署、WebView 用户数据目录、低延迟预览、输入法、无障碍、可复现安装与卸载 |
| Rust 媒体服务与 Windows 原生桌面层 | 在原生窗口中渲染预览，经窄 IPC 或本地库调用访问媒体服务 | Windows 10/11 兼容、跨进程延迟和大帧传输、应用自有控件、macOS 平台迁移成本 |
| 与桌面层同进程的 libav 原型 | 在实际解码层保留帧身份、动态格式和流时序 | 开放 GOP 随机访问、取消与资源上限、错误隔离、对应源码及构建可追溯性 |

桌面技术选型使用同一组夹具，记录实际 Windows 版本、依赖版本、首帧延迟、连续定位延迟、长文件索引速度及峰值内存。优先覆盖非零/负 PTS、VFR 与 B 帧、长和开放 GOP、多流偏移、YUV 高位深、HDR/旋转和动态像素格式。增加 8/10/12/16 位、alpha、不同字幕系统及相对时间的独立验证。正式封装同时验证干净离线安装、普通用户目录、数据 I/O、升级与专用卸载。

后端接口使用源身份、全局流索引、解码帧号及有理时间基。基准以固定版本 FFprobe 的连续帧记录与 FFmpeg 独立软件解码对照。应用正式路径须为软解和硬解预览分别验证，导出独立从源读取并验证像素或媒体边界。

Codex 负责媒体链路、后端安全、验证和美术候选。Antigravity 负责桌面组件和预览呈现。IPC 版本、多语言错误代码、依赖锁、集成测试和正式选型共同确认；两项职责在同一 `main` 中对共享文件串行写入。

## 2026-12-01 WebView2 首选验证

维护者确认先验证 WebView2。探针在 Windows 10 22H2 x64（19045）使用既有 WebView2 Runtime `151.0.4129.72` 和 Microsoft 签名的 SDK `1.0.2903.40`，以独立进程加载 Antigravity 的 Vite 生产构建。C# 和 WinForms 仅用于验证控制器及消息传输。前端构建从虚拟 HTTPS 主机加载，用户数据目录由宿主显式指向本次探针根目录下的 `runtime/`，媒体临时文件位于同根的 `temp/`。[WebView2 本地资源和虚拟主机](https://learn.microsoft.com/microsoft-edge/webview2/concepts/working-with-local-content)

页面向宿主发送请求，宿主在后台调用已校验的 Rust CLI 解码 FFV1 合成视频第 2 帧。PNG 经只读共享内存送回页面，页面校验完整字节的 SHA-256，使用 Blob URL 实际解码并校验尺寸，随后释放共享缓冲并撤销 URL。源视频 SHA-256 保持一致。两个样本各运行一次，传输及解码时间均包含浏览器校验与完成回执。[WebView2 共享缓冲区](https://learn.microsoft.com/en-us/dotnet/api/microsoft.web.webview2.core.corewebview2.postsharedbuffertoscript)

| 样本 | PNG 字节 | 控制器启动 | React 挂载（累计） | 后端 CLI | 传输、浏览器解码及校验 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 160 × 96 | 3,415 | 1,327 ms | 3,220 ms | 9,363 ms | 14 ms |
| 1920 × 1080 | 4,376,161 | 1,235 ms | 2,867 ms | 10,911 ms | 356 ms |

后端 CLI 耗时包含每次校验固定工具、探测和重建索引；连续定位仍需复用媒体进程、源与索引后再测。命令沙箱内的渲染子进程启动失败，采用正常 Windows 用户权限复测通过，保留 WebView2 自身沙箱。当前证据涵盖本机已有运行时，干净系统离线安装、完整文件 I/O 审计、Windows 11、输入法、无障碍、连续定位及峰值内存仍待验证。[WebView2 运行时分发选项](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)

供联席评审的集成方式是由宿主持有 `Tools`、源快照和索引，结构化消息沿用 v1 的请求 ID、源修订、全局流号和预览质量。只读缓冲附带这些标识，Antigravity 的适配器将 PNG 转为现有 `local_handle` 使用的 Blob URL，由现有视口负责过期释放。前端入口、接口版本、旧请求取消、缓冲数量上限以及运行时分发由双方确认。量产依赖须通过正式来源锁定，探针复用本机 SDK 仅作为验证依据。

从项目根目录执行 `python.exe prototype/windows-webview2/run.py`，追加 `--frame-size 1920x1080` 验证大帧。探针复用首次组件构建和项目内固定 FFmpeg，结果保存于 `.agent-work/webview2-probe-*/result.json`。共享仓库按 `INST.md` 在 `main` 协作，本轮避开前端实现文件。

## 2026-12-01 前端联审结论与 WebView2 桥接契约 v1

Antigravity 已在 Windows 10 22H2 x64（`10.0.19045`）独立复跑 `prototype/windows-webview2/run.py`，`160 × 96` 与 `1920 × 1080` 均以 `exit_code: 0` 通过（Runtime `151.0.4129.72`，SDK `1.0.2903.40`，源样本哈希未变且各自建立独立 `runtime/` 目录）：

| 样本 | PNG 字节 | 控制器启动 | React 挂载（累计） | 后端 CLI | 传输与解码 | 总耗时 | 结果记录 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 160 × 96 | 3,415 | 689 ms | 1,401 ms | 3,392 ms | 22 ms | 4,834 ms | `.agent-work/webview2-probe-a1903ac1a2e04ac59fc2f9aebffb4736/result.json` |
| 1920 × 1080 | 4,376,161 | 726 ms | 2,030 ms | 5,554 ms | 150 ms | 7,754 ms | `.agent-work/webview2-probe-376dd216116f4ddaa4adea00dd5c7dc1/result.json` |

联合评审结论：**确认将 `Rust 媒体服务 + WebView2 桌面层` 作为 Windows 首选桌面方案继续推进**；正式锁定前仍须补齐干净系统离线运行时分发（避免在线 Evergreen 引导器，在安装器 ADR 中评估 Fixed Version Runtime 或离线安装包）、完整 `runtime/` 文件 I/O 与注册表审计、Windows 11、输入法组合及无障碍实测。

前端已完成 `webview2-v1`（`protocol_version: 1`）桥接层实现（[webview2Transport.ts](../frontend/src/core/webview2Transport.ts) 与 [hostBootstrap.ts](../frontend/src/core/hostBootstrap.ts)），供宿主按以下契约接入：

1. **宿主注入与安全回退**：宿主在页面加载前注入 `window.__FRAME_CLIPPER_HOST__ = { protocol_version: 1, bridge: "webview2-v1" }`（或直接注入 `transport` 实例）即启用 `live` 传输；未注入时自动回退至模拟适配器，不影响 `Probe.cs` 独立探针。前端同步冻结暴露 `window.__FRAME_CLIPPER_FRONTEND__` 供宿主校验协议版本。
2. **结构化 RPC 与任务推送**：通过 `WebMessage` 收发 `{ protocol_version: 1, kind: "rpc_request" | "rpc_response", rpc_id, method, payload / ok / result / error }`，覆盖 `FrontendTransport` 全部 13 项方法；后端异步任务状态通过 `{ protocol_version: 1, kind: "task_event", snapshot }` 推送。
3. **只读共享内存预览与过期释放**：宿主调用 `PostSharedBufferToScript`（`ReadOnly`）并附带 `additionalDataAsJson`（`{ protocol_version: 1, kind: "preview_buffer", request_id, source, stream_index, quality, mime_type, byte_length }`）。前端支持 `sharedbufferreceived` 与 `rpc_response` 任意先后到达，在 `try/finally` 内立即调用 `releaseBuffer`，已取消或过期请求的缓冲不生成 `Blob URL`；未消费缓冲上限默认 `maxPendingSharedBuffers = 4`，超出时自动淘汰并 `revokeObjectURL`，当前显示帧的 `local_handle` 由 [App.tsx](../frontend/src/App.tsx) 在切换、切流或卸载时释放。
4. **旧预览请求取消**：发起新 `requestPreview`、切换流、重开媒体或卸载时，前端调用 `cancelPreview({ request_id, source, stream_index })` 通知宿主中止滞后解码。

## 2026-12-02 Windows 开发版实现

Codex 接管全项目后，按联审结论将 WebView2 与 Rust 媒体服务接入本地 Windows x64 开发版。Windows 宿主加载打包的 React 页面，限定桥接消息来源，使用只读共享内存传回 PNG。Rust 子进程为整个窗口会话复用并校验一次固定媒体工具，缓存当前源和活动视频流索引，响应分页及可取消的预览请求。宿主运行目录和项目设置各自在开发包根目录内。Windows 11、干净环境的离线运行时分发、安装卸载和数据路径审计仍列入验收。 [WebView2 消息安全指南](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/security)
