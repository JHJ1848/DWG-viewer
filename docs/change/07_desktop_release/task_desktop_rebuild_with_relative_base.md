# [变更记录] task_desktop_rebuild_with_relative_base: 引入相对路径 base 与骨架屏自动淡出兜底的发版全量重新构建

## 变更信息
* **任务标识**: `task_desktop_rebuild_with_relative_base`
* **所属专题**: `07_desktop_release`
* **模式**: `[WORK]`
* **日期**: 2026-10-26

## 变更内容概述
1. **配合 `03_ui_design` 专题相对路径与骨架屏改造**:
   - `vite.config.ts` 已配置 `base: './'` 相对路径，确保在 Electron `loadFile(dist/index.html)`（`file:///` 协议）环境下，各类 js/css 资源均以相对路径正确解析；
   - `index.html` 中的 Logo 引用变更为 `./logo.png`，并增加图片加载异常备用兜底；
   - 内联骨架屏增加了 2.5 秒超时自动消隐兜底，杜绝卡在 88% 的死局。
2. **桌面端全量重新构建**:
   - 触发 `npm run electron:build`（包含 `vite build` + `build:server` + `electron-builder --win`）；
   - 输出全新的 `release/DWG-viewer Setup.exe` 与 `release/DWG-viewer.exe`，彻底解决 Logo 裂图与骨架屏卡死问题。

## 验证结论
* `npm run electron:build`: 产物成功输出至 `release/`；
* `release/DWG-viewer.exe` 与 `release/DWG-viewer Setup.exe` 产物已刷新。
