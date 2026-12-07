# [变更记录] task_electron_windows_release_setup: Windows 桌面端 Electron 安装包打包与单机离线运行改造

## 变更信息
* **任务标识**: `task_electron_windows_release_setup`
* **所属专题**: `07_desktop_release`
* **模式**: `[WORK]`
* **日期**: 2026-10-26

## 变更内容概述
1. **依赖与脚本完善 (`package.json`)**:
   - 在 `devDependencies` 引入 `electron` (^34.0.0) 与 `electron-builder` (^25.1.8)；
   - 增加应用入口定义 `"main": "electron/main.cjs"`；
   - 新增 `"build:server": "node electron/build-server.cjs"`，将 `server.ts` 通过 `esbuild` 预编译为脱离 `tsx` 的轻量 CommonJS 模块 (`electron/server.cjs`)；
   - 更新 `"electron:build": "npm run build && npm run build:server && electron-builder --win"`，前置完成 Web 静态资源与后端独立模块编译。
2. **构建与发版规范 (`electron-builder.yml`)**:
   - 配置 `appId: com.cadlight.dwgviewer` 与 `productName: CADLight DWG Viewer`；
   - 声明输出目录为 `directories.output: release`，严格物理隔离生产安装包与 Web 静态目录 `dist/`；
   - 配置双目标 `win.target: [nsis, portable]`；
   - 配置 `.dwg` 与 `.gz` 原生文件关联（AutoCAD DWG File 与 CADLight Cache File，Viewer 角色）；
   - 配置 NSIS 交互式向导（支持用户自定义安装目录、桌面与开始菜单快捷方式）。
3. **主进程生产单机后端生命周期托管 (`electron/main.cjs`)**:
   - 区分开发态 (`!app.isPackaged && NODE_ENV !== 'production'`) 与生产离线态；
   - 生产态在 `app.whenReady()` 静默 `fork` 启动 `electron/server.cjs`，配置 `ELECTRON_RUN_AS_NODE: '1'`，并带有 5s 健康探针轮询；
   - 在 `before-quit`、`will-quit` 与 `window-all-closed` 钩子中，安全发送 `SIGTERM` 并在超时后强制清理后端子进程；
   - 引入 Windows 单实例锁 `app.requestSingleInstanceLock()` 与 `second-instance` 唤醒聚焦；
   - 完善 CLI 命令行与双击图纸关联路径的安全解析（容错带空格、引号及中文字符的长路径，并规范化为 `/builtin/:fileName?dir=:dir` 载入）。
4. **仓库文件防护 (`.gitignore`)**:
   - 明确忽略 `/release/` 与 `/dist-electron/`，杜绝二进制安装包与构建中间产物污染 Git 历史。

## 验证结论
* `npx tsc --noEmit`: 0 错误通过；
* `npm test`: 19 项单元测试 100% 通过；
* `npm run build:server`: 成功生成 `electron/server.cjs` 并通过 Node HTTP 探针验证。
