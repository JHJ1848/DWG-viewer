# [专题受控记忆] [移动端发版] Capacitor 跨平台容器与 Android/iOS 构建 (08_mobile_release)

本文档为 `08_mobile_release` 专题的受控记忆文档，记录 Capacitor 跨平台容器集成、Android/iOS 原生工程导出、移动端脱离后端的离线/在线双模式与安装包发版规范。

---

## 一、专题架构与职责 (Architecture & Scope)

* **模块 Key**: `08_mobile_release`
* **专题职责**: 
  1. 负责基于 Capacitor 体系将 Vite 生产构建产物（`dist/`）包装为 Android（`.apk`）与 iOS（`.ipa`）原生移动端工程；
  2. 解决移动端无法常驻 Node.js Express 后端的架构断点：实现“在线集中服务”与“离线单机文件选择”双模运行；
  3. 配置 Android Gradle 打包脚本，在 Windows 开发机上实现一键编译 Release `.apk`；
  4. 维护 iOS Xcode 工程结构与移动端权限清单（存储访问、相机/文件读取等）；
  5. 协同 `04_mobile_adaptation` 专题保障 WebKit 内存防线与触摸缩放手势交互。
* **物理白名单范围 (Allowlist)**:
  - `capacitor.config.ts` / `capacitor.config.json`
  - `android/**/*`
  - `ios/**/*`
  - `package.json`
  - `docs/memory/08_mobile_release.md`
  - `docs/change/08_mobile_release/**/*`

---

## 二、架构已知事实与决策 (Architectural Facts & Decisions)

* **已证实事实 1（Capacitor 零侵入复用）**:
  - 核心业务代码、Three.js WebGL 视口与 LibreDWG WASM 核心 100% 复用现有 Web 资产，无需重写；
  - 移动端 App 本质上运行在系统的原生 WebView 容器（iOS 为 WKWebView，Android 为 Android System WebView）中。
* **已证实事实 2（后端双模设计）**:
  - **在线模式**：App 内的请求基址（`API_BASE_URL`）可配置为云端/企业内网服务器地址，通过远程 Express 服务获取工作区图纸与 MinIO 代理；
  - **离线模式**：借助 Capacitor 原生文件选择插件（如 `@capawesome/capacitor-file-picker`），用户直接选取手机本地 `.dwg` 文件，客户端纯内存 WASM 解码，无需后端中转。
* **已证实事实 3（系统环境分级发版）**:
  - Android 端在 Windows 宿主机上配合 Android Studio 与 JDK 即可独立全流程闭环打出 `.apk`；
  - iOS 端需要将导出的 `ios/` 工程移交至 macOS 机器使用 Xcode 进行证书签名与导出 `.ipa`。
* **已证实事实 4（原生配置零依赖转译）**:
  - 采用 `capacitor.config.json` 原生纯 JSON 架构配置，规避了 Capacitor CLI 动态调用 `typescript` 编译器 API（TypeScript 7+ 模块拆分）带来的额外运行开销与模块解析断点；
  - 配置中强制 `server.androidScheme: "https"`，保证 Android 原生 WebView 安全沙箱内支持现代 Web API（Web Crypto, Web Workers, Blob 等）。
* **已证实事实 5（Android 原生工程自动化同步）**:
  - `android/` 原生工程已就绪，通过 `npx cap sync` 自动将前端生产包（`dist/`）打入 `android/app/src/main/assets/public`；
  - 仓库 `.gitignore` 已全面纳管 Android 构建缓存隔离（`.gradle/`、`android/app/build/`、`android/local.properties`）。

---

## 三、发版配置标准与规范 (Release Standards)

* **App 标识符 (AppId)**: `com.dwgviewer.app`
* **App 名称 (AppName)**: `DWG-viewer`
* **构建指令**:
  - 同步 Web 资源至原生工程: `npx cap sync`
  - 启动 Android Studio 编译: `npx cap open android`
  - 命令行生成 Android APK: `cd android && ./gradlew assembleRelease`
