# Frame Clipper Frontend

本目录包含 Frame Clipper 的开源桌面前端实现（`GPL-3.0-or-later`），基于 React + TypeScript + Vite 构建，遵循 [INST.md](../INST.md)、[SPEC.md](../SPEC.md) 与 [前端交接包](../handoff/frontend-v1/README.md)。

## 运行与验证

请在 `frontend/` 目录下执行（Windows PowerShell 环境请使用 `npm.cmd`）：

```powershell
# 安装依赖（缓存限定于项目 .agent-work/）
npm.cmd install --cache ../.agent-work/npm-cache

# 启动开发服务器
npm.cmd run dev

# 类型检查
npm.cmd run typecheck

# 运行单元与集成测试（Vitest）
npm.cmd test

# 构建生产包
npm.cmd run build
```

## 模拟模式与真实后端边界

- 当前前端通过 `FrontendTransport`（定义于 [contract.ts](../handoff/frontend-v1/contract.ts)）接入 [mock.mjs](../handoff/frontend-v1/mock.mjs) 模拟适配器，界面顶部明确标示“模拟数据”。
- 仅在 `transport.mode === "mock"` 时挂载折叠的 `DevSimBar` 演练栏，用于测试部分索引、延迟响应、任务推进与异常恢复；生产 UI 组件不依赖任何模拟专用方法。
- 所有交互控件（下拉选择器、复选框、开关、分段器、路径选择器、对话框）均由 `src/components/ui/` 自绘实现，不依赖浏览器原生 `<select>` 或 `<input type="file">`。
