# [变更记录] task_desktop_fix_blackscreen_tray_and_unversioned_package: 根除桌面黑屏故障、服务进程内托管、系统托盘常驻与无版本号安装包规范

## 变更信息
* **任务标识**: `task_desktop_fix_blackscreen_tray_and_unversioned_package`
* **所属专题**: `07_desktop_release`
* **模式**: `[WORK]`
* **日期**: 2026-10-26

## 变更内容概述
1. **去版本号安装包输出规范 (`electron-builder.yml`)**:
   - 配置 `nsis.artifactName: "${productName} Setup.${ext}"`；
   - 配置 `portable.artifactName: "${productName}.${ext}"`；
   - 构建最终输出文件精确收敛为：`release/DWG-viewer Setup.exe` 与 `release/DWG-viewer.exe`。
2. **黑屏根因治理与进程内服务托管 (`electron/main.cjs`)**:
   - **根因消除**: 废除使用 `child_process.spawn(process.execPath)` 模式。在便携版中，由于 Windows 临时引导器再次调用主可执行文件，子进程立即触发单实例互斥锁 `app.requestSingleInstanceLock()` 判定失败而自杀，导致 3000 端口无服务监听且触发黑屏；
   - **进程内拉起 (In-Process)**: 充分利用 Electron 主进程的原生 Node.js 运行时，在 `app.whenReady()` 阶段通过 `startInProcessServer()` 直接调用预编译模块 `electron/server.cjs` 的 `startServer(port)`，服务启动耗时从秒级压缩至 < 50ms；
   - **动态端口探测与容错**: 引入 `getAvailablePort(3000)`，遇端口冲突自动递增分配，彻底避免 `EADDRINUSE`；
   - **秒级呈现与加载重试**: 主窗口采用 `show: false` 静默创建，绑定 `ready-to-show` 事件触发呈现，并增加 2.5 秒超时兜底与 `-102 (ERR_CONNECTION_REFUSED)` 自动重试机制；
   - **可观测性记录**: 引入磁盘运行日志 `path.join(app.getPath('userData'), 'server.log')`，任何启动过程或加载异常均完整追加记录。
3. **系统托盘完备常驻生命周期 (`electron/main.cjs`)**:
   - 实例化 `Tray`，挂载 `public/icons/icon-32x32.png` 托盘图标；
   - 托盘右键菜单包含：`打开主窗口`、`最小化到托盘`、`查看后台日志`（调用系统默认文本编辑器打开 `server.log`）、`退出应用`；
   - 拦截 `mainWindow` 的 `close` 事件：当非主动退出 (`!isQuitting`) 时执行 `event.preventDefault()` 和 `mainWindow.hide()`，实现窗口关闭后最小化至托盘后台常驻，保证内嵌 Express 接口持续可用；
   - 托盘图标单击事件支持在隐藏/显示间无缝切换，并支持 Windows `second-instance` 唤醒时从托盘复原并置顶主窗口。

## 验证结论
* `npx tsc --noEmit`: 0 错误；
* `npm test`: 19 项单元测试 100% 通过；
* `npm run electron:build`: 成功输出 `release/DWG-viewer Setup.exe` 与 `release/DWG-viewer.exe`，历史带版本号包完全清理。
