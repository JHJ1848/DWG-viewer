# [iOS与Android适配] WebKit防闪退守卫 & 双端触控响应式

> **模块 Key**：`04_mobile_adaptation`
> **关联主记忆**：[docs/MEMORY.md](../MEMORY.md) | **全局配置**：[docs/CONFIG.md](../CONFIG.md)

---

## 一、专题职责边界（包含项 vs 排除项）

- **包含项（本专题唯一负责）**：
  1. **iOS / Android 设备与内核画像探测 (`src/utils/deviceProfile.ts`)**：
     - 精准识别 iPhone / iPad（含 iPadOS 13+ 桌面模式 `MacIntel + maxTouchPoints > 1`）、Android 移动端与 WebKit 内核特征；
  2. **iOS WebKit Jetsam `1.2GB` 防闪退白屏四道防线**：
     - **防线 1（显存削峰）**：iOS 端强制锁定 WebGL 渲染像素比上限 `maxSafePixelRatio = 1.25`（相比 `3.0` Retina DPR 降低约 `82%` 帧缓冲显存占用）；
     - **防线 2（切图清场与 GC 让步）**：打开新图纸前调用 `releasePreviousSceneBeforeLoad` 清空上一张图纸的 Three.js 几何体与纹理并主动让出事件循环 `60ms` 触发垃圾回收；
     - **防线 3（L2 服务端流式直通）**：移动端优先直接通过 `fetch.body -> DecompressionStream('gzip')` 流式边拉边解压服务端 `.gz` 缓存，跳过整包 `Uint8Array` 内存常驻；
     - **防线 4（超大缓存豁免本地 IDB）**：移动端当单份 `.gz` 缓存超过 `10MB`（`maxSafeIdbCacheBytes`）时豁免写入本地 IndexedDB，彻底规避 iOS WebKit IndexedDB 结构化克隆引发的瞬时内存翻倍崩溃；
  3. **PC 端与移动端（iOS / Android）双端响应式与触控交互体验**：
     - `100dvh` 动态视口高度（`h-dvh-safe`）与刘海屏/灵动岛/底部手势条安全区适配（`pt-safe`、`pb-safe`、`px-safe`）；
     - 画布 `touch-action: none` 阻止移动端双指缩放触发系统级页面缩放或下拉刷新；
     - 移动端紧凑双行顶栏、最小 `34px~36px` 触控热区、抽屉面板最大高度 `max-h-[75dvh]` 与 PC 端三栏等高工作台的自适应切换。
- **排除项（严禁混入本专题）**：
  - 桌面端 GPU 独显/核显分级与 WebGL 批次合并算法（归属 `06_hardware_acceleration`）；
  - 常规 URL 路由解析与桌面端 Electron 打包（归属 `03_ui_design`）。

---

## 二、核心代码切面与实现机制

| 源码路径 | 核心函数 / 切面 | 关键逻辑说明 |
| :--- | :--- | :--- |
| `src/utils/deviceProfile.ts` | `getDeviceMemoryProfile` / `detectDeviceProfile` | 输出 `isIOS`、`isAndroid`、`isMobile`、`maxSafePixelRatio`、`maxSafeIdbCacheBytes`、`preferServerStreamOverIdb` 等防线策略 |
| `src/core/dwgViewerEngine.ts` | `setDefenseMode` / `applyPixelRatioToView` / `releasePreviousSceneBeforeLoad` | 动态锁止 Three.js WebGLRenderer 像素比，切图前主动清理旧文档场景并让步 GC |
| `src/index.css` | `.h-dvh-safe` / `.pt-safe` / `.pb-safe` / `canvas { touch-action: none }` | 解决 iOS Safari / Android Chrome 地址栏伸缩裁切与触控手势冲突 |
| `src/App.tsx` | 双端响应式顶栏与首页卡片网格 | 小屏紧凑双行控制栏 + 触控友好按钮尺寸，大屏单行舒展工具栏 + 三栏等高卡片 |

---

## 三、后续独立演进与优化方向

1. **移动端内存水位动态降级**：结合渲染帧耗时与图元数量，在超大图纸（`>25万`图元）加载时自动略过极小文字的几何细化以进一步降低移动端内存占用；
2. **移动端手势交互增强**：优化双指旋转阻尼与双击全图居中手势反馈。

## 功能与场景索引

<!-- project-memory:features:start -->
<!-- project-memory:features:end -->

## 专题变更索引

<!-- project-memory:changes:start -->
- [移动端顶栏防遮挡与全宽分层布局重构](../change/04_mobile_adaptation/2026-10-26_移动端顶栏防遮挡与全宽分层布局重构.md) - 第一行右上角操作区紧凑化（极简文本与 shrink-0 绝对防挤出）、第二行 Tab 与模式控制栏全宽自适应分层，彻底消除 320px~412px 小屏遮挡与换行越界。
- [iOS WebKit防Jetsam闪退四道防线与PC/移动端双端响应式优化](../change/04_mobile_adaptation/2026-10-26_WebKit防闪退守卫与双端触控响应式.md) - 建立 iOS 1.25 DPR 显存锁、切图清场 GC、L2 流式直通、>10MB 豁免本地 IDB 四道防线，并完善 100dvh、safe-area 与双端响应式排版。
<!-- project-memory:changes:end -->
