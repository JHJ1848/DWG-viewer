# [变更记录] task_desktop_configurable_logpath_and_name_cleanup: 彻底消除 react-example、可配置日志路径、ENOTDIR 崩溃根治与 loadFile 秒开无黑屏

## 变更信息
* **任务标识**: `task_desktop_configurable_logpath_and_name_cleanup`
* **所属专题**: `07_desktop_release`
* **模式**: `[WORK]`
* **日期**: 2026-10-26

## 变更内容概述
1. **彻底消除 `react-example` 默认路径**:
   - 将 `package.json` 中的 `name` 从 `"react-example"` 彻底修改为 `"dwg-viewer"`；
   - 在 `electron/main.cjs` 启动最前沿，显式设定 `app.name = 'DWG-viewer'` 以及 `app.setPath('userData', path.join(app.getPath('appData'), 'DWG-viewer'))`，从底层杜绝 Electron 回退到旧项目名目录。
2. **日志路径项目化与可配置化 (Configurable Log Path)**:
   - 支持环境变量指定日志输出文件或目录：`DWG_LOG_PATH`（直接指定文件路径）与 `DWG_LOG_DIR`（指定目录生成 `server.log`）；
   - 默认日志路径规范统一为用户家目录直观路径：`~/.dwgViewer/server.log`；
   - 主进程启动首行高亮输出当前日志绝对路径，托盘菜单“查看后台日志”精准调用系统默认程序打开。
3. **修复只读 asar 归档 ENOTDIR 崩溃与 Vite 原生绑定缺失**:
   - 在 `server.ts` 中，检测到生产或 Electron 环境时，将 `CACHE_DIR` 导向安全可写的用户目录：`path.join(os.homedir(), '.dwgViewer', 'cache', 'dwg-gzip')`，严禁在只读 `app.asar` 内部执行 `fs.mkdirSync`；
   - 将顶层静态引入的 `vite` 改为在 `NODE_ENV !== 'production'` 时动态 `import('vite')`，解耦生产后端与 Rolldown 原生依赖。
4. **前端本地直载 (loadFile 秒开无黑屏)**:
   - 生产环境中主窗口优先执行 `mainWindow.loadFile(distIndexPath)`，0 毫秒极速呈现 UI 界面，杜绝黑屏；
   - 在 `electron/main.cjs` 中注册 `session.defaultSession.webRequest.onBeforeRequest`，自动拦截 `file:///api/*` 与 `file:///samples/*` 请求并反代至内嵌 Express 端口；
   - 在 `electron/preload.cjs` 中暴露 `getServerUrl` 与命令行打开图纸事件监听。

## 验证结论
* `npx tsc --noEmit`: 0 错误；
* `npm test`: 19 项单元测试 100% 通过；
* `npm run build:server`: 成功编译脱离 vite 的轻量 `electron/server.cjs`；
* `electron:build`: 产物成功输出至 `release/`。
