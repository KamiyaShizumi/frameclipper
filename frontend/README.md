# Frame Clipper Frontend

本目录包含 Frame Clipper 的 React、TypeScript 和 Vite 前端。功能要求见 [SPEC.md](../SPEC.md)，前端与桌面宿主通过 [v1 接口契约](../contracts/v1/README.md) 对接。

## 运行与验证

请在 `frontend/` 目录下执行（Windows PowerShell 环境请使用 `npm.cmd`）：

```powershell
# 安装依赖（缓存限定于项目 .agent-work/）
npm.cmd ci --cache ../.agent-work/npm-cache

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

- 浏览器开发模式通过 [模拟适配器](../contracts/v1/mock.mjs) 提供夹具，界面顶部显示“模拟数据”。Windows 桌面宿主通过同一 [FrontendTransport 契约](../contracts/v1/contract.ts) 接入 [WebView2](src/core/webview2Transport.ts)，提供真实媒体打开、索引和预览。
- 仅在 `transport.mode === "mock"` 时挂载折叠的 `DevSimBar` 演练栏，用于测试部分索引、延迟响应、任务推进与异常恢复；生产 UI 组件不依赖任何模拟专用方法。
- 所有交互控件（下拉选择器、复选框、开关、分段器、路径选择器、对话框）均由 `src/components/ui/` 自绘实现，不依赖浏览器原生 `<select>` 或 `<input type="file">`。
