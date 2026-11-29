# iTunes Upload Helper 开发说明

本文件适用于 `tool.program/frame.clipper`。开始工作前，完整阅读 [INST.md](INST.md) 和 [SPEC.md](SPEC.md)，并查阅 [README.md](README.md) 的当前状态。用户最新的明确要求优先。`INST.md` 规定启动与协作分工，`SPEC.md` 是详细技术与验收依据。

## 开发分工

- Codex 主责 Rust/Tauri 后端、音频处理、文件安全、测试与构建。前端相关工作限于必要的 IPC 接入、非视觉测试工具和模拟接口。
- Antigravity 主责正式 React 前端、视觉和交互、界面文案与无障碍。
- 双方共同维护版本化 IPC 契约、集成测试和工程文档。共享接口先记录契约，再进行实现变更。

## 路径与交接

- 应用目录以实际工程结构为准。首次开发前核对目标目录、Git 边界、在途改动以及已有交接材料。
- 依 [SPEC.md 第 14 节](SPEC.md#14-仓库协作和维护纪律) 维护工程文档。阶段性交接记录在 `docs/HANDOFF.md`，包括改动、接口、测试证据与待办。
