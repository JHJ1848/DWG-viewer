# [变更记录] task_desktop_icon_and_cadlight_cleanup: 历史残留旧包清理、全局旧称收敛与最新应用图标注入

## 变更信息
* **任务标识**: `task_desktop_icon_and_cadlight_cleanup`
* **所属专题**: `07_desktop_release`
* **模式**: `[WORK]`
* **日期**: 2026-10-26

## 变更内容概述
1. **物理磁盘旧包清理 (`release/`)**:
   - 彻底删除 `release/` 下历史残留的旧安装程序：`CADLight DWG Viewer 0.0.0.exe`、`CADLight DWG Viewer Setup 0.0.0.exe` 与 `CADLight DWG Viewer Setup 0.0.0.exe.blockmap`（释放约 670MB 磁盘空间）。
2. **规范收敛与旧称消除 (`electron-builder.yml`)**:
   - `appId`: 从 `com.cadlight.dwgviewer` 规范修改为 `com.dwgviewer.app`；
   - `fileAssociations[1].name`: 从 `CADLight Cache File` 修改为 `DWG-viewer Cache File`；
   - `win.icon`: 显式配置 Windows 应用程序复合图标 `"build/icon.ico"`。
3. **主进程窗口图标适配 (`electron/main.cjs`)**:
   - 在 `createMainWindow()` 中为 `new BrowserWindow({ ... })` 配置应用图标 `icon: path.join(__dirname, '../public/icons/icon-256x256.png')`。
4. **重新打包发版**:
   - 执行 `npx electron-builder --win` 全量构建，成功输出注入最新品牌 Logo 图标的 Windows 发版产物：
     - `release/DWG-viewer Setup 0.0.0.exe` (NSIS 安装包)
     - `release/DWG-viewer 0.0.0.exe` (便携绿色版)

## 验证结论
* `release/` 历史 `CADLight*` 文件清零；
* `npm run build:server` 预编译成功；
* `electron-builder --win` 构建 Exit Code 0，产物规范生效。
