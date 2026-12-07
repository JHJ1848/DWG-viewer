# [变更记录] task_desktop_fix_loadurl_and_preload_dialog: 根治 Failed to fetch、loadURL 同源直载与 preload 原生能力加固

## 变更信息
* **任务标识**: `task_desktop_fix_loadurl_and_preload_dialog`
* **所属专题**: `07_desktop_release`
* **模式**: `[WORK]`
* **日期**: 2026-10-26

## 变更内容概述
1. **根治 `Failed to fetch` 跨协议限制 (`electron/main.cjs`)**:
   - **根因**: 此前主窗口采用 `loadFile(dist/index.html)` 直载方式，导致前端运行在 `file:///` 协议下；Chromium 策略将相对请求解析为 `file:///C:/api/...`，且严禁 `file://` 跨协议向 `http://127.0.0.1:3000` 发起 fetch 或跟随重定向，导致 MinIO 及工作区接口报 `Failed to fetch`；
   - **架构解法**: 主窗口优先载入进程内 Express 服务的同源 HTTP 根路径 `mainWindow.loadURL(activeServerUrl)`（如 `http://127.0.0.1:3000`）。前端在标准 HTTP 同源环境下运行，所有 `/api`、`/samples` 请求完全同源无跨域无拦截，彻底根除 `Failed to fetch`；
   - **降级兜底**: 仅在服务端口不可达 (`-102 ERR_CONNECTION_REFUSED`) 或启动超时时降级采用 `loadFile`。
2. **请求网络拦截器增强 (`setupRequestInterception`)**:
   - 增强正则表达式匹配：支持同时拦截 `file:///api/`、`file:///samples/` 以及 Windows 盘符形式 `file:///C:/api/`、`file:///C:/samples/`，并安全重定向至本地 Express 对应端点。
3. **原生能力预加载桥接加固 (`electron/preload.cjs`)**:
   - 对 `openDwgFileDialog`、`selectDirectory` 以及 `getServerUrl` 增加完整 try/catch 保护，避免渲染层未捕获 Promise 异常；
   - 确保 `window.electronAPI.selectDirectory()` 稳定可用，供前端直接唤起 Windows 原生文件夹选择对话框配置自定义工作区。

## 验证结论
* `npx tsc --noEmit`: 0 错误；
* `npm test`: 19 项单元测试 100% 通过；
* `npm run build:server`: 成功编译；
* `npm run electron:build`: 成功构建。
