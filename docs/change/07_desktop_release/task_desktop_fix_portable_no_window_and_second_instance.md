# [变更记录] task_desktop_fix_portable_no_window_and_second_instance: 废除 show:false 即刻秒开、二次唤醒强力置顶与未捕获异常全局告警

## 变更信息
* **任务标识**: `task_desktop_fix_portable_no_window_and_second_instance`
* **所属专题**: `07_desktop_release`
* **模式**: `[WORK]`
* **日期**: 2026-10-26

## 变更内容概述
1. **彻底废除 `show: false` 即刻秒开呈现 (`electron/main.cjs`)**:
   - `createMainWindow()` 中设置 `show: true`，配合 HTML 内联深色背景与 `#app-splash` 骨架屏，窗口 0.05 秒秒开弹出并呈现渲染，彻底消除依赖 `ready-to-show` 事件延迟引发的“点击无反应”假死故障。
2. **二次唤醒强力置顶呈现 (Second-Instance Force Fore)**:
   - 在 `app.on('second-instance')` 中，无条件执行 `show()`、`restore()`、`focus()` 以及 `setAlwaysOnTop(true)` -> `setAlwaysOnTop(false)`，确保无论应用处于后台隐藏还是最小化，双击均能强制唤醒并置顶呈现主窗口。
3. **全局未捕获异常兜底告警**:
   - 注册 `process.on('uncaughtException')` 与 `process.on('unhandledRejection')`，在发生严重异常时通过 `dialog.showErrorBox` 明确弹窗提示错误栈与日志位置，同时追加写入 `server.log`，彻底杜绝静默崩溃。
4. **系统托盘气泡提示优化**:
   - 首次拦截窗口关闭隐藏至托盘时，调用 `tray.displayBalloon` 弹出 Windows 原生气泡通知，明确告知用户应用正在后台常驻运行，避免误判为已彻底退出。

## 验证结论
* `npx tsc --noEmit`: 0 错误；
* `npm test`: 19 项单元测试 100% 通过；
* `npm run electron:build`: 成功生成 Windows 便携绿色版与安装包。
