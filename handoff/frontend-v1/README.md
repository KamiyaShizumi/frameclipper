# Antigravity 前端开发交接

从这里开始 Frame Clipper 的前端开发。A01 图标已获用户选定，接口与模拟数据可用于制作和验证双面板、时间线、逐帧操作、自绘路径选择、预检确认和任务队列。可先在模拟环境完成交互，再按共同确认的桌面技术栈接入真实媒体服务。

## 工程入口

| 材料 | 用途 |
| --- | --- |
| [INST.md](../../INST.md) 和 [SPEC.md](../../SPEC.md) | 产品行为、职责、平台以及验收要求 |
| [架构评估](../../docs/ARCHITECTURE.md) | 桌面技术栈候选与实测条件 |
| [媒体接口说明](../../docs/API.md) 和 [后端交接](../../docs/HANDOFF.md) | 已验证的 Rust 原型和正式接入状态 |
| [contract.ts](contract.ts) | 前端开发基线 v1，定义传输边界及 JSON 载荷 |
| [mock.mjs](mock.mjs) 和 [mock.d.mts](mock.d.mts) | 框架无关的模拟适配器，可在浏览器开发环境或 Node 运行 |
| [A01 PNG](../../art/icons/approved/frame-clipper.png) 和 [Windows ICO](../../art/icons/approved/frame-clipper.ico) | 前端、应用窗口及安装入口使用的正式资源 |

在同一项目的 `main` 工作树读取当前规范和本交接包。Antigravity 负责窗口、布局、字体、组件、交互状态、动画、无障碍及本地化。双方对契约、依赖锁和共享构建配置串行修改。以 [ARCHITECTURE.md](../../docs/ARCHITECTURE.md) 的 Windows 10 原型验证共同确定最终桌面技术栈。

## 运行模拟接口

项目根目录执行以下命令。测试使用 Node 24.12.0，模拟器可直接导入，无需安装包或启动服务。

```powershell
node --test handoff/frontend-v1/mock.test.mjs
```

可从自绘目录选择器连接下面这条流程。示例用一个固定媒体文件和两个视频流覆盖切换和定位，用开发用的四张合成图模拟预览。路径、导出、编号、任务和验证状态均为模拟，前端应明确标示“模拟数据”。

```js
import { createMockTransport, fixtureOutputDirectory } from "./handoff/frontend-v1/mock.mjs";

const mediaPort = createMockTransport({ partialIndex: true });
const listing = await mediaPort.listDirectory("C:\\FrameClipperFixtures");
const source = await mediaPort.openMedia(listing.entries[0].path);
const stream = { source: source.source, stream_index: 0 };
const partial = await mediaPort.getIndex({ ...stream, first: 1, limit: 32 });
mediaPort.finishIndex();
const preview = await mediaPort.requestPreview({
  ...stream,
  request_id: "preview-1",
  target: { kind: "time", text: "0.250" },
  quality: "original",
});
const plan = await mediaPort.planExport({
  ...stream,
  kind: "clip",
  mode: "stream_copy",
  container: "mkv",
  encoder: null,
  first: { kind: "frame", number: 2 },
  last: { kind: "frame", number: 4 },
  streams: [],
  output_directory: fixtureOutputDirectory,
  validation: "default",
});
```

用户确认计划后，将 `plan_id`、`revision` 和本次接受的 `confirmation_id` 发送给 `startExport`。开发时用 `advanceTask(task_id)` 逐步推进，用 `advanceTask(task_id, "failed")` 或 `"interrupted"` 演练异常。前端只调用 `FrontendTransport` 中的正常方法，演练控制留在开发入口。图像由模块中的相对资源 URL 提供，真实适配器将以受控句柄提供预览。四张 PNG 由 FFmpeg 的 `testsrc2=size=192x108:rate=5:duration=0.8` 合成，模拟时间戳由夹具定义。

## 第一轮验收

| 交互 | 可用场景及预期 |
| --- | --- |
| 打开与选择流 | 使用应用自有路径选择器列出夹具；显示封面、音频、字幕及两条时序视频流，活动流切换使用全局流 ID |
| 逐帧定位 | 索引未完整时总帧数未知。档位按 SPEC.md 设置，切换档位不跳帧。聚焦输入框或 IME 组合时保留文字编辑行为 |
| 预览与时间线 | `0.250` 映射到主视频第 3 帧；按 `request_id`、源修订和流 ID 忽略迟到的预览。原始像素显示允许平移 |
| 预检及确认 | 无默认目录时引导设置。RAW 批量默认去重。PNG 像素转换需确认。Stream Copy 同时显示请求范围和可行范围；仅换封装与实际重编码使用不同状态 |
| 队列与恢复 | 根据任务 ID 和递增 `sequence` 接受更新，未知总量使用不确定进度；取消、失败、提交中、重试和模拟成功均有可见状态 |
| 设置和关于 | 记忆语言、时间精度、固定目录、快捷键。在模拟环境展示真实开发者和许可证，编译版本及编译周留空 |
| 中英与无障碍 | 两种语言切换后状态一致；使用键盘完成主要流程，焦点、错误和进度可由读屏理解并通过文字区分 |

为进度使用明确的阶段说明，已知总量时可显示具体进度，未取得总量时保持不确定进度。按 Windows 10 高 DPI、焦点和输入法实测自绘交互。[Apple HIG 无障碍](https://developer.apple.com/design/human-interface-guidelines/accessibility) / [Apple HIG 进度指示](https://developer.apple.com/design/human-interface-guidelines/progress-indicators)

## 连接真实后端的边界

当前真实原型可探测媒体、索引、定位、计算范围与像素哈希。持续播放的资源传输、应用数据路径、真实导出和任务事件、持久设置及存储清理、系统剪贴板和文件管理器等待在最终桌面方案中接入。画面和任务状态必须以适配器返回的数据为准；解码、编码策略、时间映射、导出编号和验证在真实后端执行。安装器、卸载器以及 Windows 10/11 桌面资源入口留待构建集成验收。
