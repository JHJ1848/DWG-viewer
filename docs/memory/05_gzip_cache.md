# [Gzip缓存与管理] 双层流式缓存 & 零累积逐行解压

> **模块 Key**：`05_gzip_cache`
> **关联主记忆**：[docs/MEMORY.md](../MEMORY.md) | **全局配置**：[docs/CONFIG.md](../CONFIG.md)

---

## 一、专题职责边界（包含项 vs 排除项）

- **包含项（本专题唯一负责）**：
  1. **FNV-1a 64-bit 首中尾快速采样指纹 (`computeDwgFingerprint`)**：
     - 对任意大小的 DWG ArrayBuffer 采样首、中、尾各 `64KB` 数据块与文件总长度，在 `<1ms` 内生成唯一確定性指纹（如 `dwg_39d663ab_04f30e27_69414024`）；
  2. **128B `AC1027` 轻量级虚拟头（Stub Buffer）免原图直通拦截 (`CachedLibreDwgConverter`)**：
     - 当命中缓存或直接导入 `.dwg.cache.gz` 时，仅构造 128 字节虚拟 DWG 头传入 `openDocument`，由自定义 `CachedLibreDwgConverter.parse()` 直接截获并注入预解压的 `AcDbDatabase` 对象，完全跳过数十兆原图网络下载与 WASM C 语言解码；
  3. **NDJSON 分块 Gzip 压缩 (`compressRawDatabaseToGzip`)**：
     - 采用 `FAST_SKIP_KEYS` 白名单跳过无用字段，将 `BigInt` 与 `Uint8Array` 安全编码，按每行 `3500` 个图元分块输出 NDJSON 流并通过 `CompressionStream('gzip')` 压缩，体积缩减约 `75%~85%`；
  4. **字节级 `0x0A` 换行符零累积流式解压 (`decompressGzipStreamToRawDatabase` / `consumeUtf8LinesFromByteStream`)**：
     - 直接在 `DecompressionStream('gzip')` 输出的 `Uint8Array` 字节流上扫描 `0x0A` (`\n`)，按行解码 UTF-8 并原地 `JSON.parse` 追加至 `MODEL_SPACE.entities`，避免拼接数百兆完整 JSON 字符串导致的 V8 `RangeError: Invalid string length` 或移动端 OOM（峰值字符串内存 `< 4MB`）；
  5. **L1（浏览器 IndexedDB，15 条 LRU）+ L2（服务端 `.cache/dwg-gzip/`，30 条 LRU）双层协同与同名匹配优先法则**：
     - 只要文件名（忽略路径与后缀）或指纹匹配，无论是工作区、MinIO 还是本地上传图纸，一律免下载原图直连 Gzip 缓存秒开，并支持导出离线 `.dwg.cache.gz` 缓存包。
- **排除项（严禁混入本专题）**：
  - LibreDWG WASM 首次 C 语言二进制解码与 Z=0 几何拍平（归属 `02_dwg_parser`）；
  - WebGL 渲染批次与相机视口控制（归属 `01_dwg_render` 与 `06_hardware_acceleration`）。

---

## 二、核心代码切面与实现机制

| 源码路径 | 核心函数 / 切面 | 关键逻辑说明 |
| :--- | :--- | :--- |
| `src/utils/dwgGzipCache.ts` | `computeDwgFingerprint` / `compressRawDatabaseToGzip` / `decompressGzipStreamToRawDatabase` | FNV-1a 采样指纹、3500 图元/行 NDJSON Gzip 流式压缩、字节级 `0x0A` 零累积逐行流式解压 |
| `src/utils/dwgLocalCacheStore.ts` | `saveGzipCacheEntry` / `loadGzipCacheEntry` / `findGzipCacheByFileName` | 统一协调 L1 IndexedDB 与 L2 `/api/dwg-cache/*` 服务端共享磁盘缓存，维护 LRU 淘汰 |
| `src/core/dwgViewerEngine.ts` | `CachedLibreDwgConverter` / `loadFromCachedFingerprint` | 通过 `pendingPreparsedRawDb` 与 128B Stub Buffer 实现免原图、免 WASM 直通加载 |
| `server.ts` | `/api/dwg-cache` (`GET` / `POST` / `DELETE`) | 服务端 `.cache/dwg-gzip/` 目录读写、`index.json` 元数据维护与 30 条上限 LRU 清理 |

---

## 三、后续独立演进与优化方向

1. **增量预热与后台静默缓存**：支持服务端扫描新放入工作区的 `.dwg` 图纸后按需触发预热缓存；
2. **缓存版本平滑演进**：当 2D 归一化清洗规则升级时，通过缓存 Schema 版本号自动触发过期重算。

## 功能与场景索引

<!-- project-memory:features:start -->
<!-- project-memory:features:end -->

## 专题变更索引

<!-- project-memory:changes:start -->
- [L1+L2双层Gzip缓存、128B虚拟头直通与0x0A字节级零累积逐行解压](../change/05_gzip_cache/2026-10-26_双层流式缓存与零累积逐行解压.md) - 实现 FNV-1a 采样指纹、3500 图元/行 NDJSON Gzip 压缩、0x0A 换行符零累积流式解压及 L1 IndexedDB + L2 服务端磁盘双层共享秒开。
<!-- project-memory:changes:end -->
