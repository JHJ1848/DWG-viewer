# [DWG读取解析] 三源流式接入 & WASM二维归一化

> **模块 Key**：`02_dwg_parser`
> **关联主记忆**：[docs/MEMORY.md](../MEMORY.md) | **全局配置**：[docs/CONFIG.md](../CONFIG.md)

---

## 一、专题职责边界（包含项 vs 排除项）

- **包含项（本专题唯一负责）**：
  1. 三种 DWG 图纸读取源的统一流式接入：
     - **方式 1（内置与自定义工作区）**：通过 `GET /api/workspace` 扫描目录、持久化轻量路径记忆至 `~/.dwgViewer/config.json`（严格限制 `< 64KB` 防 C 盘膨胀），通过 `/api/workspace/file` 流式读取，并通过 `POST /api/workspace/upload` 支持前端将本地图纸二进制持久化写入工作区目录；
     - **方式 2（MinIO S3 云端直连）**：服务端基于 Node.js `crypto` 原生实现 AWS Signature V4 签名（零外部 SDK 依赖），支持 `/api/minio/status` 桶列表探测与 `/api/minio/stream` 流式直通代理，以及动态请求头（`x-minio-endpoint` 等）覆盖；
     - **方式 3（本机文件上传）**：支持浏览器拖拽/选择或 Electron 原生对话框读取 `.dwg` 与 `.dwg.cache.gz` ArrayBuffer；
  2. DWG 文件头版本魔数校验（`AC1012` R13 至 `AC1032` AutoCAD 2018+）与异常文件拦截（`src/utils/dwgValidation.ts`）；
  3. 后台 Web Worker（`public/workers/libredwgParserWorker.js` + `libredwg-web.wasm`）多线程隔离解码；
  4. **纯 2D 预览数据清洗与内存减半归一化**：
     - 清空顶层重复的 `rawDb.entities = []`（消除与 `MODEL_SPACE.entities` 雙份引用导致的内存翻倍）；
     - 剥离无视觉意义的扩展字典 `xdata`；
     - 将三维地形/测绘图元高程拍平至 `Z = 0` 并强制法向量 `extrusionDirection = (0, 0, 1)`，修复三维倾斜圆弧与椭圆变换矩阵奇异导致的丢失；
     - 修复南方 CASS 地形图中 `SPLINE` 等高线因 `numberOfControlPoints=0` 仅存 `fitPoints` 导致的断线缺失；
     - 修正图层 `flags & 64` 误判导致的 `plotFlag = 0` 图层隐藏问题。
- **排除项（严禁混入本专题）**：
  - 视口相机聚簇居中与字体/OLE 渲染（归属 `01_dwg_render`）；
  - Gzip 压缩、NDJSON 分块与双层缓存淘汰（归属 `05_gzip_cache`）；
  - 页面 UI 布局与路由跳转（归属 `03_ui_design`）。

---

## 二、核心代码切面与实现机制

| 源码路径 | 核心函数 / 切面 | 关键逻辑说明 |
| :--- | :--- | :--- |
| `public/workers/libredwgParserWorker.js` | `normalizeDatabaseFor2DPreview` / `flattenEntityZ` | 在 Worker 线程内完成 WASM 解码后的原地 2D 清洗：清空 `db.entities`、剥离 `xdata`、拍平 `Z=0`、补齐 CASS 样条控制点 |
| `src/utils/dwgValidation.ts` | `validateDwgBufferHeader` / `validateDwgOrCacheFileName` | 校验前 6 字节 `AC10xx` 版本头或 Gzip `0x1F 0x8B` 魔数，识别过旧版本或损坏文件 |
| `server.ts` | `/api/workspace*` & `/api/minio/*` & `/api/network-info` | 读写 `~/.dwgViewer/config.json`（`<64KB` 守卫）、原生 S3 V4 签名流式转发 MinIO 对象、CORS 放行与深层静态资源拦截（防 SPA 白屏）、跨目录跨盘迁移默认工作区自适应自愈修复、历史工作区目录失效探查自动清理与严格去重、局域网真实IP嗅探（防 localhost 分享失效） |
| `src/core/dwgViewerEngine.ts` | `loadFromUrl` / `loadFromBuffer` | 统一调度三源字节流进入缓存命中检测或 Worker WASM 冷启动解码管线 |

---

## 三、后续独立演进与优化方向

1. **超大文件分块流式读取**：针对 `>100MB` 的远程 DWG 图纸，支持 HTTP Range 分段进度反馈与取消中断；
2. **自定义实体代理图形（Proxy Entity）解析**：增强对天正建筑（TArch）等专业插件自定义代理图元边界与几何块的提取能力。

## 功能与场景索引

<!-- project-memory:features:start -->
<!-- project-memory:features:end -->

## 专题变更索引

<!-- project-memory:changes:start -->
- [三源流式接入、轻量工作区防C盘膨胀与WASM二维归一化清洗](../change/02_dwg_parser/2026-10-26_三源流式接入与WASM二维归一化.md) - 支持工作区目录、MinIO S3 V4 原生签名流与本地文件三源读取，并在 Worker 内执行 2D 内存减半清洗与 Z=0 高程拍平。
<!-- project-memory:changes:end -->
