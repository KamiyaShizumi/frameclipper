# 媒体接口草案 v1

Rust 库、JSON 命令行和 Windows 桌面服务共用媒体实现。[SPEC.md 第 2 节](../SPEC.md#2-架构协作及数据契约)定义后续功能的数据要求。

前端开发可使用 [v1 类型契约和模拟适配器](../contracts/v1/README.md)。模拟场景涵盖预览、导出预检、确认、任务事件和设置。真实宿主的功能范围见 [Windows 开发版桌面桥接](#windows-开发版桌面桥接)。

| 操作 | 请求 | 返回 |
| --- | --- | --- |
| `capabilities` | 固定工具目录 | 构建版本、工具报告的候选编码器及封装器 |
| `probe` | 源路径 | `MediaSource`，含规范路径、系统文件 ID、大小、修改时间、完整文件 SHA-256、版本、容器、流及章节 |
| `index` | 源及全局流索引 | `FrameIndex`，含源 SHA-256、工具版本、时间基、相对零点及按软件解码呈现顺序排列的帧 |
| `locate` | 源、全局流索引、`f:帧号` 或 `t:相对时间` | 完整帧记录或结构化失败 |
| `range` | 源、全局流索引、首尾目标 | 首尾帧、包含两端的帧数、可判定时的起点与右开结束时间 |
| `hash` | 源、全局流索引、单个目标 | 目标帧、解码像素格式、紧密打包字节数及 SHA-256 |
| `preview-png` | 工具目录、源路径、全局流索引、单个目标、`fit` 或 `original` | 单张 RGBA PNG，使用二进制标准输出 |

流类型区分时序视频、音频、字幕、封面、附件、数据与未知，附原始流参数及标签。帧记录包含从 1 开始的序号、PTS、可得的解码时间、呈现时间、持续时间及其依据、像素格式、尺寸和关键帧线索。关键帧线索仍需验证独立可解码性。

时间基表示为正整数分子和分母，帧 tick 与修改时间用十进制字符串传输。时间输入使用十进制秒或 `HH:MM:SS[.fraction]`，原型精度到纳秒。重复时间、空隙、缺失证据有独立错误代码。只有解码器估计时间戳时，索引保留该证据，定位使用帧号。`range` 可接受已知的精确末尾时刻。界面依据稳定错误代码选择本地化文案。

后续共同确定预览请求、不可变导出计划、绑定源身份的确认、导出结果和任务事件。候选能力来自工具声明，实际可用组合由像素、编码和容器验证确认。

## 真实预览的适配边界

命令格式为 `preview-png TOOL_DIR MEDIA STREAM TARGET fit|original`。`TARGET` 接受 `f:4` 或 `t:00:00:00.400`。调用进程用二进制管道读取标准输出。运行失败通过退出状态和标准错误报告。

桌面适配层可在后台复用 `Tools::open`、`MediaSource` 与 `FrameIndex`，用 `Tools::preview_png` 取得 PNG 字节和实际输出尺寸。将原始帧记录填入 v1 `PreviewResult.frame`，并回传请求 ID、源修订、全局流号和质量。丢弃过期回复并释放该请求的图像资源。真实图像通过 `local_handle` 暴露给前端，句柄编码与释放机制在桌面技术栈确认后实现。

原型按呈现序号顺序解码，读取前后复核源身份。`original` 保留帧存储尺寸，`fit` 等比缩到 1280 × 720 范围内，较小帧保持原尺寸。预览的 8 位 RGBA 用于显示。当前原型对单帧设有 16,777,216 像素上限，目标帧之前若发生分辨率或像素格式变化则返回 `frame_format_changed`。[FFmpeg 命令行参考](https://ffmpeg.org/ffmpeg.html)

## 原生 RAW 像素验证

Rust 库的 `Tools::native_raw_frame` 接收源快照、索引、目标帧号和取消令牌，返回内存中的 `NativeRawFrame`。当前验证范围为 `yuv420p` 和 `yuv420p10le`，保留原始存储尺寸。v1 布局按 Y、U、V 平面顺序连续存放，每行不含对齐填充，色度平面宽高分别向上取半。10 位样本使用小端 16 位存储字，布局中分别记录有效位数、存储位数、每个平面的偏移、宽高和行字节数。

媒体后端独立读取源并生成 RAW 数据，再以 `framehash` 参考结果核对字节数和 SHA-256，返回前复核源身份。未验证的布局返回 `raw_layout_unsupported`。这项接口供静帧导出服务调用。用户文件提交还需补齐来源与色彩元数据、RAW/JSON 成组验证、持久化编号及崩溃恢复。

## Windows 开发版桌面桥接

宿主启动 `FrameClipper.Media.exe desktop-service <工具目录>`。输入沿用 `webview2-v1` 的 JSON RPC，并以 UTF-8 换行分隔。输出每条以 4 字节小端长度开头，后接 JSON 回复和可选的 PNG 字节。PNG 长度取自回复的预览元数据，由宿主转换成 WebView2 只读共享缓冲。每个窗口会话持有一个源修订和一份活动视频流索引，索引页最多 2,000 帧。扫描达到 500,000 帧时，返回可定位的前段和 `limit_reached: true`，总帧数保持未知。

当前真实桥接支持本地目录和文件路径、媒体打开、分页索引、预览及取消、设置读取与写入和版本信息。粘贴完整媒体路径时，`listDirectory` 返回 `selected_file` 并预选该文件。

### 静帧文件导出

`planExport` 接收最多 500 个帧号或相对时间目标。按需模式下，若某个时间已确认但对应全片帧号尚未知，返回 `still_frame_number_pending`。建立完整索引后重新预检。输出命名使用真实全片帧号和持久化编号。默认按实际帧号去重。

`startExport` 校验当前计划、源及用户确认，然后分配一个后台任务。`getTask`、`listTasks` 与 `cancelTask` 提供进度、结果和取消。写入前会独立解码并验证暂存产物。单个文件组提交期间暂停取消。失败或中断保留已确认发布的文件，任务记录包含待检查的路径。重试在当前会话重新预检，重新确认后分配新序号。

当前 RAW 支持 `yuv420p` 和 `yuv420p10le`，保持原生 YUV 采样。伴随 JSON 记录布局、源帧时间、色彩和可探测的 HDR 字段。PNG 保持存储尺寸。SDR PNG 使用 8 位或 16 位 RGB。HDR PNG 接受已核实的 10 位限幅 BT.2020/PQ 基本层，输出 16 位全幅 RGB，继续使用 PQ 传递函数。导出时以解码后的 PNG 样本与独立转换缓冲核对。HDR PNG 用逐帧元数据生成标准 `mDCV` 和 `cLLI`，验证长度、数值、`cICP` 与 CRC，源帧缺少的可选静态字段保持缺失。显示用 PNG 保留 `cICP` 和 `cLLI` 并省略固定 FFmpeg 写错的 `mDCV`。[W3C PNG Third Edition](https://www.w3.org/TR/png/)

Dolby Vision 仅在源流声明原始 RPU 且能确认 HEVC 长度前缀和唯一匹配访问单元时归档。PTS 绑定原始压缩包和已验证的呈现帧。若存在 RPU，`<图像文件名>.rpu` 存储四字节 Annex B 起始码和完整的单个 type 62 NAL，原始 NAL 字节及防竞争码保持原样。封装前缀从包中的长度转成起始码。JSON 报告源 Profile、Level、基本层兼容 ID、访问单元 PTS 和 DTS、字节数与 SHA-256。确认缺失的帧只记录缺失状态。图像、JSON 和 RPU 同组提交，同名冲突分配新序号。RPU 伴随件供归档和后续处理，增强层视频（包含 Profile 7 FEL）和 Dolby Vision 播放或渲染在此格式范围之外。HDR PNG 仅接受内含 HDR10 兼容基本层的已识别 Dolby Vision Profile 7（兼容 ID 6）或 Profile 8.1（兼容 ID 1）。[Dolby Vision bitstream profiles](https://ott.dolby.com/OnDelKits/Dolby_Vision_Online_Delivery_Kit/v1/Documentation/Specs/Visio_Profiles/help_files/topics/c_dovi_profiles_public.html)

SDR PPM（P6）和 PAM（P7）以无压缩 RGB 写入保留尺寸的 8 位或 16 位像素。预检确认 RGB 转换及缺少色彩标记等元数据。后端检查完整头部与像素字节数，并独立解码核对每个输出。HDR 源使用 RAW。

### 视频与 AAC 原码截取

`planExport` 接收 `kind: "clip"`、`mode: "stream_copy"`、`container: "source"` 或 `"mp4"` 和 `encoder: null`。当前支持 `hvc1` 或 `hev1` 的 Dolby Vision Profile 8.1 MP4，含 HDR10 兼容基本层且无增强层。首尾帧均包含在内，须先建立完整索引。起点须为实际 HEVC IDR，终点须为下一个 IDR 的前一帧或源视频末帧。预检核对文件中真实 NAL 类型、完整包序列和呈现时间戳。范围不安全时返回 `clip_boundary_unsafe`，请求与实际范围一致才生成可执行的计划。单次最多 60 秒且不超过 2,048 帧。

桌面默认只选择参考视频。调用者须明确指定每个其他轨道的处理方式，可将其中一条 48 kHz 单声道或立体声 AAC-LC 标为 `retain`。所有省略的轨道和章节在预检中要求确认。输出文件名为 `<源文件名>.<首帧>.<末帧>.<全局序号>.mp4`。导出把首个呈现时间归零，按相同偏移平移 PTS 和 DTS，保留 B 帧的相对解码顺序。提交输出前核对视频配置（含 Dolby Vision、HDR 信号）、逐包哈希和时长，以及软件解码的全部帧像素和呈现时间。成功结果包含 `actual_range` 和 `validation: "deep"`。

保留 AAC 时，按整数时基将视频的半开时间范围精确映射到音频采样单位。要求完整、连续的 1,024 样本包，首尾须与视频边界重合。允许标准 1 倍速、可精确表示的前置延时及从媒体时间零开始的编辑列表。正的媒体起始编辑、选中区间内的样本丢弃、未确认的编码延迟或尾部填充会阻止导出。AAC 一包预滚由源音轨连续解码与截片独立解码的逐样本对照验证。暂存结果须保留包字节、时钟、布局和编码配置，并和从头解码的源音轨对照所选区间的每个浮点 PCM 样本，包含首包和末包。校验失败时清理暂存文件。计划与结果的可选 `audio_copy` 记录所选轨道、源采样范围、声道、采样率及包数，源结束位置为排他边界。音频和视频的硬件播放仍需单独验证。[Apple AAC 编码延迟说明](https://developer.apple.com/documentation/quicktime-file-format/appendix_g_audio_priming_handling_encoder_delay_in_aac)

桌面预览对大于 2 MiB 的文件采用分布式抽样摘要，读取总量为 2 MiB，响应以 `identity.hash_scope: "sampled"` 标记。缓存页仍复核文件标识、大小和修改时间，索引与预览还会复核抽样摘要。抽样指纹可能无法发现采样范围外且保持文件大小、修改时间与标识不变的修改。CLI 媒体命令继续使用全文件 SHA-256。

探测和定位通过 `rpc_progress` 报告当前阶段。桌面 UI 在 `getIndex` 和 `requestPreview` 中传递 `use_index_mode: true`。持久设置 `index_mode` 取 `on_demand`（默认）或 `full`。按需模式的索引页带 `on_demand: true`，启用按时间浏览的界面。完整模式使用 `getIndex` 的 `progressive: true` 启动独立后台扫描，返回已验证前缀、`indexing` 和可估算的 `progress_percent`。取消扫描发送 `cancelIndex`，已验证前缀仍可用于已有帧号。切换源、切换流或关闭窗口会停止旧解码。`startFullIndex` 只为当前流启用完整索引。

`requestPreview` 支持 `frame`、`time`、`relative`（上一条已确认预览的 `request_id` 和有符号帧偏移）及 `last`。时间定位解码目标附近的连续帧；全片帧号未经验证时返回 `frame.number: null`。末帧由解码器实际到达视频流尾部确认。局部范围不足时返回 `index_seek_unconfirmed`，界面可传 `wider: true` 发起有界重试。新预览取代旧请求，图像仍通过现有只读共享缓冲传输。

`getIndexCache` 返回 `used_bytes` 和 `limit_bytes`，`clearIndexCache` 清除磁盘中的索引记录并返回更新后的占用。缓存按源指纹、视频流、解码版本和结构版本区分，上限为 128 MiB，满时淘汰最久未使用的记录。

索引只解析所需的视频帧字段，Dolby Vision 等重复帧侧数据不进入索引。4K 桌面扫描可使用最多四个 FFmpeg 解码线程，保留顺序扫描的真实呈现序号。CLI 完整索引和桌面预览的帧身份验证沿用原有规则。

预览的尺寸和像素格式稳定区间在索引时计算，重复帧类型及像素格式字串共享存储。Windows 上探测、索引和预览会尝试持有禁止并发写入和重命名的只读句柄，在释放前复核元数据。无法取得兼容的共享方式时，操作结束后再次校验源身份。宿主以 128 KiB 可复用缓冲分段写入 WebView2 共享缓冲，等待媒体管道期间继续处理界面消息。[Windows 文件共享规则](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew) [WebView2 线程模型](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/threading-model)
