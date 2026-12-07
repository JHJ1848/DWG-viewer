# [变更记录] task_desktop_rename_to_dwg_viewer: 统一桌面客户端窗口标题与安装包产品名称为 DWG-viewer

## 变更信息
* **任务标识**: `task_desktop_rename_to_dwg_viewer`
* **所属专题**: `07_desktop_release`
* **模式**: `[WORK]`
* **日期**: 2026-10-26

## 变更内容概述
1. **统一窗口标题 (`electron/main.cjs`)**:
   - 将 `BrowserWindow` 窗口默认标题从旧前缀 `CADLight DWG 轻量预览器` 统一更名为 `DWG-viewer`；
2. **统一安装包产品名称 (`electron-builder.yml`)**:
   - 将 `productName` 从 `CADLight DWG Viewer` 统一更名为 `DWG-viewer`，使安装包输出规范为 `release/DWG-viewer Setup 0.0.0.exe`；
3. **架构事实同步 (`docs/memory/07_desktop_release.md`)**:
   - 记录最新窗口标题与打包产物命名标准。

## 验证结论
* `npx tsc --noEmit`: 0 错误；
* `npm test`: 19 项单元测试 100% 通过；
* `npm run build:server`: 编译构建成功。
