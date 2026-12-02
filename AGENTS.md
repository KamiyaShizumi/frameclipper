# Frame Clipper 开发说明

本文件适用于 `tool.program/frame.clipper`。开始任务前完整阅读 [INST.md](INST.md) 和 [SPEC.md](SPEC.md)，并查阅 [README.md](README.md) 与[工程交接](docs/HANDOFF.md)。

- 在本地 `main` 分支开发。共享接口、依赖锁和双方共用文件按规范协调串行修改。
- 自 2026-12-02 起，维护者授权 Codex 接管本项目完整开发，涵盖前端、后端、UI/UX、桌面宿主及工程交付。Antigravity 在维护者单独指派时处理重复性文本工作。
- 架构依据[联审记录](docs/ARCHITECTURE.md)，由 Codex 继续维护接口、架构决策、构建和集成测试。
- 使用软件根目录内的受控数据路径。生成的测试媒体和专用 GNU 构建工具留在 `.agent-work/`。共享 FFmpeg、构建命令和验收流程见 [构建说明](docs/BUILD.md)。保留既有用户文件，只提交经验证的本任务文件。
