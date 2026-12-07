# [专题受控记忆] [桌面端发版] Electron Windows 安装包与单机离线构建 (07_desktop_release)

本文档为 `07_desktop_release` 专题的受控记忆文档，记录 Electron Windows 桌面端壳层改造、离线单机运行、后端服务生命周期托管与安装包发版规范。

---

## 一、专题架构与职责 (Architecture & Scope)

* **模块 Key**: `07_desktop_release`
* **专题职责**: 
  1. 负责 Windows 桌面端（PC 端）Electron 运行环境的维护与离线单机化改造；
  2. 托管 Express 后端（`server.ts` 经 `electron/build-server.cjs` 编译为 `electron/server.cjs`）在 Electron 主进程内的静默拉起 (`spawn`) 与安全销毁 (`will-quit` / `window-all-closed`) 生命周期；
  3. 配置 `electron-builder` 打包工具链，输出独立离线的 Windows 安装包（`.exe` / NSIS）与绿色便携包（`portable`）；
  4. 支持 Windows 原生文件关联（双击 `.dwg` / `.dwg.cache.gz` 直接通过桌面端打开）与原生对话框桥接。
* **物理白名单范围 (Allowlist)**:
  - `electron/**/*`
  - `package.json`
  - `electron-builder.yml`
  - `.gitignore`
  - `docs/memory/07_desktop_release.md`
  - `docs/change/07_desktop_release/**/*`

---

## 二、架构已知事实与决策 (Architectural Facts & Decisions)

* **已证实事实 1（同构共存与包名规范原则）**:
  - 维持当前主分支一套代码同构（Isomorphic），不额外切分分支；
  - `package.json` 中的 `name` 统一为 `"dwg-viewer"`；在 `electron/main.cjs` 启动首行锁定 `app.name = 'DWG-viewer'` 与 `app.setPath('userData', ...)`，彻底消除 `react-example` 遗留路径；
  - 前端 `src/App.tsx` 通过 `window.electronAPI` 自动识别运行环境，Web 与桌面端共用一套图纸渲染与 Gzip 缓存管线。
* **已证实事实 2（Release 目录物理隔离）**:
  - 打包产物严格输出至项目根目录下的 `release/` 目录，绝对不与 Vite 的 `dist/` 静态目录混淆；
  - `release/` 与 `dist-electron/` 必须在 `.gitignore` 中声明，严禁将动辄 80MB+ 的 `.exe` 安装程序提交至 Git 仓库。
* **已证实事实 3（进程内服务托管、ENOTDIR 崩溃根除与动态解耦）**:
  - 弃用易被便携版临时引导器干扰的 `child_process.spawn(process.execPath)` 模式，改为在 Electron 主进程内通过 `require('./server.cjs').startServer(port)` 直接托管 Express 服务；
  - 彻底规避单实例互斥锁 `app.requestSingleInstanceLock()` 误杀子进程导致的端口未就绪与黑屏；
  - 将 Gzip 缓存目录 `CACHE_DIR` 导向安全可写的 `~/.dwgViewer/cache/dwg-gzip`，彻底消除在只读 `app.asar` 内部执行 `fs.mkdirSync` 触发的 `Error: ENOTDIR` 致命崩溃；
  - 解除生产后端对 Vite/Rolldown 的静态依赖，仅在开发调试态按需动态引入 `vite`；
  - 运行时异常与启动流程追加记录至可配置日志路径（支持 `DWG_LOG_PATH` / `DWG_LOG_DIR`，默认 `~/.dwgViewer/server.log`）。
* **已证实事实 4（构建流水线标准）**:
  - `build:server`: `node electron/build-server.cjs`，利用 esbuild 将 `server.ts` 编译为 CommonJS 格式的 `electron/server.cjs`；
  - `electron:build`: 执行 `npm run build && npm run build:server && electron-builder --win`；
  - `electron:dev`: `electron electron/main.cjs`。
* **已证实事实 5（产品命名统一与图标注入）**:
  - 桌面客户端窗口标题与安装包产品名称统一更名为 `DWG-viewer`（去除旧有 CADLight 前缀）；
  - `electron-builder.yml` 中包名规范收敛为 `appId: com.dwgviewer.app`，Windows 图标注入 `build/icon.ico`；
  - `electron/main.cjs` 桌面窗口适配注入 `public/icons/icon-256x256.png` 作为原生窗口图标；
  - `release/` 目录历史残留的 `CADLight*` 及带版本号旧包已全量物理清除。
* **已证实事实 6（系统托盘后台常驻生命周期）**:
  - 初始化系统托盘 `Tray`，挂载 `public/icons/icon-32x32.png` 托盘图标；
  - 拦截窗口 `close` 事件：默认最小化并隐藏至系统托盘，维持内嵌后台 Express 服务持续运行；
  - 托盘右键菜单提供：`打开主窗口`、`最小化到托盘`、`查看后台日志`（调用默认编辑器打开 `server.log`）与 `退出应用`（显式销毁退出）。
* **已证实事实 7（主窗口 loadURL 同源直载与 Failed to fetch 彻底根治）**:
  - 进程内 Express 服务秒级就绪后，主窗口优先采用 `mainWindow.loadURL(activeServerUrl)`（如 `http://127.0.0.1:3000`）同源直载；
  - 前端运行在纯粹的 HTTP 同源环境下，所有的 `/api` 与 `/samples` 请求皆为标准同源请求，彻底根除在 Windows `file:///` 协议下因盘符解析与 Chromium 跨协议限制导致的 `Failed to fetch` 故障；
  - 仅在本地服务不可达或超时（`-102 ERR_CONNECTION_REFUSED`）时降级使用 `loadFile(dist/index.html)` 兜底，并配合 `onBeforeRequest` 正则拦截 Windows 盘符形式请求；
  - `electron/preload.cjs` 强化封装 `selectDirectory` 与 `openDwgFileDialog` 的异常捕获，确保原生目录选择框稳定呼出。
* **已证实事实 8（废除 show:false 即刻秒开与二次唤醒强力置顶）**:
  - `createMainWindow` 彻底废除 `show: false`，设置为 `show: true`，配合 HTML 内嵌 `#app-splash` 骨架屏即刻呈现，根除因 `ready-to-show` 事件延迟造成的无窗口“假死”感知；
  - `app.on('second-instance')` 中无条件执行 `show()`、`restore()`、`focus()` 与窗口强力置顶恢复，解决后台托盘常驻下双击便携版毫无反应的死锁；
  - 注册 `process.on('uncaughtException')` 与 `dialog.showErrorBox`，阻断未捕获异常的静默崩溃。
* **已证实事实 9（相对路径 base 与骨架屏自动淡出兜底）**:
  - `vite.config.ts` 配置 `base: './'`，确保本地 `file:///` 环境静态资源均以相对路径加载；
  - `index.html` 内嵌深色骨架屏具备 2.5 秒超时自动消隐兜底，杜绝离线环境下因任何资源阻塞卡死在 88%。

---

## 三、发版配置标准与规范 (Release Standards)

* **产品名称 (Product Name)**: `DWG-viewer`（窗口默认标题同为 `DWG-viewer`，包名 `com.dwgviewer.app`）；
* **发版产物命名规范 (Unversioned Artifacts)**:
  - 安装向导包: `release/DWG-viewer Setup.exe` (`nsis.artifactName: "${productName} Setup.${ext}"`)；
  - 便携绿色版: `release/DWG-viewer.exe` (`portable.artifactName: "${productName}.${ext}"`)；
* **应用图标 (Application Icon)**:
  - Windows 打包复合图标: `build/icon.ico`；
  - 运行时窗口原生图标: `public/icons/icon-256x256.png`；
  - 系统托盘原生图标: `public/icons/icon-32x32.png`；
* **安装包格式**: Windows NSIS (`.exe` 安装向导) + Portable (`portable` 绿色免安装)；
* **文件关联 (File Associations)**:
  - 扩展名: `.dwg`（AutoCAD DWG File）与 `.gz`（DWG-viewer Cache File）；
  - 图标与描述: 注册为 DWG-viewer 默认打开程序；
* **构建指令**:
  - 开发调试: `npm run electron:dev`
  - 生产打包: `npm run electron:build`（前置触发 `npm run build` 与 `npm run build:server`，输出至 `release/`）。
