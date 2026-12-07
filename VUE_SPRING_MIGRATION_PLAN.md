# CADLight DWG 轻量在线预览器 — 迁移至 Vue 3 + Spring Boot 蓝图计划与 TODO 清单

> **参考目标工程**：
> - **前端工程**：`D:\adas\项目\land-quality-sys-web`（Vue `3.5.24` + Vite `7.2.4` + TypeScript `5.9.3` + Ant Design Vue `4.2.6` + Pinia + TailwindCSS `4.2.2`）
> - **后端工程**：`D:\adas\项目\farmland-engineer-quality-inspect`（Spring Boot `2.6.7` + JDK `11` + MyBatis-Plus + 达梦 DM8 + Flyway + MinIO + Sa-Token）
> - **关联受控记忆**：后端仓库 `docs/memory/12_dwg_preview.md`

---

## 一、目标工程架构对齐结论

### 1. 前端（`land-quality-sys-web`）架构现状与落点
| 维度 | 目标项目现状 | 迁移适配方案 |
| :--- | :--- | :--- |
| **构建与语言** | Vue 3 (`<script setup lang="ts">`) + Vite 7 + Node `22.14.0` | 与当前 Demo 的 Vite + TS 生态同源，引擎与 Worker 代码可直接平移，无需降级或走 iframe |
| **HTTP 与鉴权** | `src/service/index.ts`（Axios，`baseURL: import.meta.env.VITE_BASE_URL`），从 `localStorage.getItem("token")` 读取并注入 Header **`satoken`** | DWG 流式拉取与 Gzip 缓存接口统一复用 `satoken` 请求头及 `VITE_BASE_URL` |
| **MinIO 预览工具** | 已有 `src/utils/file-preview.ts`（含 `getMinioCleanPath`、`resolveImageUrl` -> `/minio/get_file?path=...`） | 在 `src/utils/dwg-preview/dwgUrlResolver.ts` 中复用现有路径清洗逻辑，统一指向 `/api/minio/get_file` |
| **业务触发入口** | `src/views/project-management/ProjectDocs.vue` 的 `openAttachment`（展示规划图、单体设计图、竣工图等 `.dwg` 资料） | 识别 `.dwg` / `.dwg.cache.gz` 后缀，拦截原 `window.open`，直接调用命令式 `previewDwg(doc.fileUrl, { title: doc.fileName })` |

### 2. 后端（`farmland-engineer-quality-inspect`）架构现状与落点
| 维度 | 目标项目现状 | 迁移适配方案 |
| :--- | :--- | :--- |
| **工程与模块** | Maven 单模块，Context-Path `/api`，端口 `9008`，统一返回 `com.adas.support.BusinessResponse<T>` | 基础设施放 `com.adas.feqi.*`，业务资料复用 `com.adas.web.project.*`（`RW_PROJECT_DOC` 表） |
| **Sa-Token 拦截** | `CustomInterceptorWithLogin` 拦截 `/**`，已显式放行 `/minio/get_file`、`/file/get_file` | 若新增 `/dwg-cache/**` 接口，按需在拦截器配置鉴权或同源放行 |
| **MinIO 代理瓶颈** | `MinioController.java#L153` 的 `GET /api/minio/get_file` 当前使用 `IoUtil.readBytes(bufferedInputStream, false)` **全量读入 JVM 内存**返回 `ResponseEntity<byte[]>` | **必须改造为流式直通输出**（`StreamingResponseBody` + `statObject` 注入 `Content-Length`），防止 50MB+ DWG 并发撑爆后端 JVM 堆内存，并支撑前端进度条计算 |
| **数据库与迁移** | 主库**达梦 DM8**（兼容 PG 语法，禁带模式名前缀），使用 **Flyway**（`src/main/resources/flyway/master/V1.8.x__*.sql`） | 如需持久化 Gzip 缓存索引表，新增 `V1.8.2__create_dwg_gzip_cache.sql`（遵循规则：不擅自加外键/索引/约束），二进制 `.dwg.cache.gz` 存 MinIO 桶 `<cache-bucket>/dwg-cache/` |

---

## 二、目标目录映射结构

### 1. 前端 `land-quality-sys-web` 新增/修改清单
```text
land-quality-sys-web/
├── public/
│   ├── wasm/libredwg-web.wasm                 # [新增] LibreDWG WASM 二进制核心
│   ├── workers/mtext-renderer-worker.js       # [新增] MText 富文本排版 Worker
│   ├── fonts/                                 # [新增] SHX 矢量字体与中文字体库
│   └── templates/acadiso.dxf                  # [新增] 默认空模板
├── scripts/
│   └── patch-ole-rasterizer.cjs               # [新增] OLE 光栅化补丁脚本 (挂入 package.json postinstall)
├── src/
│   ├── workers/
│   │   └── libredwgParserWorker.ts            # [新增] DWG 解析 Web Worker (含 Z 轴拍平与 plotFlag 修复)
│   ├── utils/
│   │   └── dwg-preview/
│   │       ├── index.ts                       # [新增] 命令式入口 previewDwg(url, options)
│   │       ├── dwgViewerEngine.ts             # [新增] 框架无关 CAD 渲染与视口引擎 (必须使用 markRaw/shallowRef 隔离响应式)
│   │       ├── dwgGzipCache.ts                # [新增] Gzip 流式压缩/逐行流式解压工具
│   │       ├── dwgLocalCacheStore.ts          # [新增] IndexedDB L1 + 后端 L2 缓存仓
│   │       ├── deviceProfile.ts               # [新增] 移动端/iOS DPR 与内存画像守卫
│   │       ├── dwgUrlResolver.ts              # [新增] MinIO URL 清洗与 /api/minio/get_file 转换
│   │       ├── dwgValidation.ts               # [新增] AC10xx 签名与文件头校验
│   │       └── webglCompatibility.ts          # [新增] WebGL 硬件检测与 Context Lost 防护
│   ├── service/
│   │   └── web/
│   │       └── dwg-cache.ts                   # [新增] 对接后端 Gzip 缓存元数据与流接口
│   ├── components/
│   │   └── DwgPreviewModal/
│   │       └── index.vue                      # [新增] Vue 3 全屏预览弹窗组件 (工具栏/五步进度条/图层面板/防闪退开关)
│   └── views/
│       └── project-management/
│           └── ProjectDocs.vue                # [修改] openAttachment 拦截 .dwg 后缀调用 previewDwg()
```

### 2. 后端 `farmland-engineer-quality-inspect` 新增/修改清单
```text
farmland-engineer-quality-inspect/
├── src/main/java/com/adas/
│   └── feqi/
│       ├── controller/
│       │   ├── MinioController.java           # [修改] /minio/get_file 针对大文件/dwg 改为 StreamingResponseBody 流式直通并带 Content-Length
│       │   └── DwgGzipCacheController.java    # [新增/可选] /dwg-cache 共享 Gzip 缓存查询/上传/清理接口
│       └── service/
│           ├── MinioService.java              # [修改] 补充 statObject 获取元数据与流式写出能力
│           └── impl/MinioServiceImpl.java     # [修改] 实现流式代理与 dwg-cache 对象存取
└── src/main/resources/
    └── flyway/master/
        └── V1.8.2__create_dwg_gzip_cache.sql  # [可选] 若启用服务端持久缓存索引表（DM8/PG 通用语法，无外键/索引）
```

---

## 三、关键架构红线（迁移时严禁触碰）

1. **严禁对引擎与图元对象使用 Vue 深度响应式代理**：
   - `DwgViewerEngine` 实例、`AcApDocManager`、Three.js `Scene/Camera/WebGLRenderer` 以及解析出的 4 万+ CAD 图元对象，在 Vue 3 组件中**必须使用 `shallowRef` 或 `markRaw()`**！
   - 若放入普通 `ref()` 或 `reactive()`，Vue 3 Proxy 会递归劫持数十万个顶点与图元属性，导致耗时翻倍且内存瞬间暴涨触发移动端闪退。
2. **严禁使用 `new Response(stream).text()` 一次性加载巨型 Gzip 解压流**：
   - 50MB+ DWG 解压后 JSON 高达 150MB~316MB，在 iOS WebKit (JavaScriptCore) 中含中文字符的巨型字符串会按 UTF-16 双字节分配 **600MB+ 连续内存**，叠加 C++ 缓冲区直接突破 iOS Jetsam 1.2GB 进程红线导致瞬间白屏闪退。
   - 必须使用 `ReadableStreamDefaultReader` 按字节扫描换行符 `\n` (`0x0A`) **逐行流式解码反序列化**，解析完一行立即释放一行。
3. **后端大文件与 `.gz` 缓存严禁全量 `readBytes` 进 JVM 堆**：
   - `MinioController.download` 及缓存上传接口必须全程采用 `InputStream` -> `OutputStream` / `StreamingResponseBody` 管道流式传输。
4. **网关与跨域 Header 暴露**：
   - 跨域响应必须包含 `Access-Control-Expose-Headers: Content-Length, X-Dwg-Cache-Meta`，且 Nginx 不得对 `.dwg.cache.gz` 开启二次 gzip 压缩。

---

## 四、分阶段实施 TODO 清单

### Phase 0：当前原型仓 iOS 瞬间白屏闪退根因修复（前置已完成）
- [x] **TODO-0.1**：重构 [`src/utils/dwgGzipCache.ts`](src/utils/dwgGzipCache.ts) 的 `decompressGzipToEnvelope`，废除 `await new Response(decompressedStream).text()` + `text.split('\n')` 的一次性 316MB/600MB 巨型字符串分配，改为基于 `DecompressionStream` + `reader.read()` 的 `Uint8Array` 换行符（`0x0A`）切块逐行流式解码器（峰值字符串内存从 900MB+ 降至单行 ~2MB）。
- [x] **TODO-0.2**：修复 [`src/utils/dwgLocalCacheStore.ts`](src/utils/dwgLocalCacheStore.ts)：
  - `persistRecordToIdb` 中移动端禁止向 `memoryStore` 写入 `gzBytes`；移动端/防御模式下对超过 10MB 的 `.gz` 跳过浏览器 IndexedDB 落盘（直接走服务端 L2 `res.body` 缓存流），避免 iOS WebKit Structured Clone IPC 内存翻倍；
  - `listGzipCacheEntries` 改为 `openCursor()` 游标扫描并立即置空 `rec.gzBytes`，`findGzipCacheByFileName` 优先匹配服务端轻量元数据列表。
- [x] **TODO-0.3**：在切换加载新图纸前，通过 `releasePreviousSceneBeforeLoad()` 主动清理上一张图纸的 WebGL 与场景资源，并将 `deviceProfile.ts` 的 `streamYieldMs` 调优至 `8ms`（配合 45ms 时间片让出）。

### Phase 1：前端静态资源与基础设施搬迁（`land-quality-sys-web`）
- [ ] **TODO-1.1**：在 `land-quality-sys-web` 安装 CAD 渲染依赖（`@mlightcad/cad-simple-viewer`、`@mlightcad/data-model`、`@mlightcad/libredwg-converter`、`@mlightcad/libredwg-web`、`@mlightcad/mtext-parser`、`@mlightcad/mtext-renderer`、`@mlightcad/three-renderer`、`three`、`panzoom`），并将 `scripts/patch-ole-rasterizer.cjs` 接入 `postinstall`。
- [ ] **TODO-1.2**：拷贝 `public/wasm`、`public/workers`、`public/fonts`、`public/templates` 至 `land-quality-sys-web/public/`。
- [ ] **TODO-1.3**：迁移 `src/workers/libredwgParserWorker.ts` 与 `src/utils/dwg-preview/*` 核心模块，将 API 前缀与 `satoken` 对接至 `src/service/index.ts` 配置。

### Phase 2：后端流式代理与缓存接口改造（`farmland-engineer-quality-inspect`）
- [ ] **TODO-2.1**：改造 `com.adas.feqi.controller.MinioController#download`（`GET /api/minio/get_file`），对 `.dwg` / `.gz` 等大文件使用 `statObject` 写入 `Content-Length`，并通过 `StreamingResponseBody` 流式输出，替换 `IoUtil.readBytes`。
- [ ] **TODO-2.2**：（可选增强）新增 `DwgGzipCacheController` 与 MinIO `dwg-cache/` 前缀存储，提供团队共享的 `.dwg.cache.gz` 秒开通道；如需数据库表则新增 `V1.8.2__create_dwg_gzip_cache.sql`（达梦 DM8 兼容语法）。

### Phase 3：Vue 3 预览组件与业务页面联调
- [ ] **TODO-3.1**：编写 `src/components/DwgPreviewModal/index.vue`（使用 `shallowRef<DwgViewerEngine | null>(null)` 持有引擎，`onBeforeUnmount` 调 `engine.destroy()` 释放 WebGL 上下文与 Worker）及命令式 `previewDwg()` 封装。
- [ ] **TODO-3.2**：在 `src/views/project-management/ProjectDocs.vue` 的 `openAttachment` 中接入 `.dwg` 预览分支，携带 `localStorage.getItem('token')` 完成端到端联调。
- [ ] **TODO-3.3**：使用 66MB `large-drawing-a.dwg` 与 50MB `large-drawing-b.dwg` 验收：首屏智能聚簇居中、Gzip 缓存命中、桌面端与 iOS 移动端防闪退稳定性。
