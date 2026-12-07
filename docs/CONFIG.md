# CADLight DWG Viewer 全局配置与工程目录规范 (docs/CONFIG.md)

> **定位**：本文档统一收录项目目录结构、环境变量、用户级轻量工作区配置（`~/.dwgViewer/config.json`）、L1/L2 双层 Gzip 缓存配置、SHX 字体与 OLE 超采样构建补丁以及 Electron 桌面端配置契约。

---

## 一、工程关联文档索引

| 文档路径 | 核心内容与职责 |
| :--- | :--- |
| [README.md](../README.md) | 项目快速启动、命令速查与整体功能概览 |
| [ARCHITECTURE_AND_HANDOVER.md](../ARCHITECTURE_AND_HANDOVER.md) | 架构交接、核心模块调用链与技术栈深度说明 |
| [DWG_CACHE_OPTIMIZATION_PLAN.md](../DWG_CACHE_OPTIMIZATION_PLAN.md) | 双层 Gzip 流式缓存、NDJSON 分块序列化与零累积逐行解压设计方案 |
| [MINIO_INTEGRATION_GUIDE.md](../MINIO_INTEGRATION_GUIDE.md) | MinIO S3 V4 原生签名直连、自定义 Endpoint Header 协议与流式代理规范 |
| [VUE_SPRING_MIGRATION_PLAN.md](../VUE_SPRING_MIGRATION_PLAN.md) | 面向 Vue 3 + Spring Boot 企业级架构演进与微前端/iframe 集成指南 |
| [docs/MEMORY.md](./MEMORY.md) | 项目受控记忆主枢纽与 6 大核心专题导航索引 |

---

## 二、完整工程目录结构

```text
DWG-viewer/
├── .agents/                          # Agent 治理与运行态目录
│   ├── project-memory/               # 受控记忆运行态策略与任务临时证据草稿
│   └── task-loop/                    # task-loop 状态机 (sessions.json / topics.json / policy.json)
├── .cache/
│   └── dwg-gzip/                     # L2 服务端共享 Gzip 缓存落盘目录 (.gz + index.json, LRU 30)
├── docs/                             # 三层受控项目记忆体系
│   ├── MEMORY.md                     # 全局受控记忆主枢纽
│   ├── CONFIG.md                     # 全局配置与工程目录规范（本文档）
│   ├── memory/                       # 8 大核心专题受控记忆文档 (01~08_*.md)
│   └── change/                       # 按专题归档的四段式正式变更记录
├── electron/                         # 07_desktop_release: Windows 桌面端壳层
│   ├── main.cjs                      # Electron 主进程（内嵌 Express 服务 + 原生文件/目录对话框）
│   └── preload.cjs                   # 预加载安全桥接脚本 (window.electronAPI)
├── android/                          # 08_mobile_release: Android 原生工程目录 (Capacitor 导出)
├── ios/                              # 08_mobile_release: iOS 原生工程目录 (Capacitor 导出)
├── release/                          # 桌面端与移动端发版输出隔离目录 (.exe / .apk，禁止入 Git)
├── public/                           # 静态工程资产（生产构建同步至 dist/）
│   ├── fonts/                        # CAD 矢量 SHX 单线字体 (simplex.shx, hztxt.shx, fonts.json)
│   ├── samples/                      # 默认内置示例图纸库 (canteen.dwg)
│   ├── templates/                    # CAD 空模板与度量标准
│   ├── wasm/                         # LibreDWG WebAssembly 核心二进制 (libredwg-web.wasm)
│   └── workers/                      # Web Worker 后台解码与渲染脚本 (libredwgParserWorker.js)
├── scripts/
│   └── patch-ole-rasterizer.cjs      # postinstall 构建补丁：修复内嵌 OLE 表格 4x DPI 超采样与各向异性过滤
├── src/
│   ├── App.tsx                       # 顶层单页应用壳层（首页三栏工作台 + 预览顶栏 + 缓存与配置抽屉）
│   ├── index.css                     # Tailwind v4 样式、100dvh 动态视口与移动端 safe-area 工具类
│   ├── main.tsx                      # React 19 挂载入口
│   ├── core/
│   │   ├── dwgViewerEngine.ts        # DWG 预览核心引擎（CachedLibreDwgConverter + 聚簇居中 + 协作分片）
│   │   └── __tests__/                # 引擎核心单元测试
│   └── utils/
│       ├── deviceProfile.ts          # 移动端 iOS/Android 内核与内存防线探测
│       ├── dwgGzipCache.ts           # FNV-1a 指纹、NDJSON 分块 Gzip 压缩與 0x0A 字节级零累积流式解压
│       ├── dwgLocalCacheStore.ts     # L1 (IndexedDB) + L2 (Server Disk) 双层缓存协同与 LRU 淘汰
│       ├── dwgRouter.ts              # 三模式 URL 路由解析与构造 (/builtin, /minio, /local)
│       ├── dwgValidation.ts          # AC1012~AC1032 DWG 版本魔数校验与字节格式化
│       ├── webglCompatibility.ts     # GPU 独显/核显/软光栅分级探测与 WebGL 上下文恢复
│       └── __tests__/                # 工具层全量单元测试
├── server.ts                         # Express 后端服务（工作区扫描、MinIO S3 V4 流式代理、L2 缓存 API）
├── vite.config.ts                    # Vite 构建与插件配置
└── package.json                      # 依赖声明、构建脚本与 Electron 打包配置
```

---

## 三、用户级轻量工作区配置 (`~/.dwgViewer/config.json`)

为支持用户切换本机任意 DWG 文件夹作为默认工作区，同时**严防 C 盘空间膨胀**，系统在系统用户主目录下维护轻量级 JSON 配置文件：

- **物理路径**：`C:\Users\<用户名>\.dwgViewer\config.json`（跨平台等价于 `os.homedir() + '/.dwgViewer/config.json'`）
- **核心容量守卫（防 C 盘爆炸规范）**：
  1. 仅允许存储当前激活目录字符串 `activeWorkspaceDir` 与最近 15 条历史目录路径 `historyDirs`；
  2. 严禁在该目录下写入任何 `.dwg` 原图、`.gz` 缓存包、临时解压文件或日志；
  3. 写入前强制校验序列化字节数 `Buffer.byteLength(payload, 'utf8') <= 65536`（64 KB 上限），超限直接拒绝写入。
- **数据结构示例**：
  ```json
  {
    "version": 1,
    "activeWorkspaceDir": "D:\\CAD图纸\\2026项目",
    "historyDirs": [
      "D:\\CAD图纸\\2026项目",
      "public/samples"
    ],
    "updatedAt": "2026-10-26T02:00:00.000Z"
  }
  ```

---

## 四、环境变量与 MinIO S3 直连配置 (`.env`)

服务端 `server.ts` 支持通过环境变量或前端请求头动态覆盖 MinIO S3 连接参数（所有敏感凭证在实际归档文档中均须脱敏）：

| 变量名 / 请求头映射 | 默认值 / 示例 | 说明 |
| :--- | :--- | :--- |
| `PORT` | `3000` | Express 与 Vite 统一服务端口 |
| `MINIO_ENDPOINT` / `x-minio-endpoint` | 空 | MinIO S3 API 节点地址（自动将 `:9090` 控制台端口纠正为 `:9000` API 端口） |
| `MINIO_ACCESS_KEY` / `x-minio-access-key` | 空 | S3 访问公钥（支持前端连接配置面板动态覆盖并存入 `localStorage`） |
| `MINIO_SECRET_KEY` / `x-minio-secret-key` | 空 | S3 私有密钥（仅用于 AWS Signature V4 签名，严禁明文写入受控记忆归档） |
| `MINIO_BUCKET` / `x-minio-bucket` | 空 | 默认扫描与直连读取的存储桶名称 |

---

## 五、双层 Gzip 缓存与防闪退阈值配置

| 配置项 | 所在文件 | 设定值 | 作用说明 |
| :--- | :--- | :--- | :--- |
| `DB_NAME` | `src/utils/dwgLocalCacheStore.ts` | `cadlight_dwg_gzip_cache_v3` | L1 浏览器 IndexedDB 数据库名称 |
| `MAX_CACHE_ENTRIES` | `src/utils/dwgLocalCacheStore.ts` | `15` | L1 浏览器端最大缓存图纸数（超出按 `lastAccessedAt` LRU 自动淘汰） |
| `MAX_SERVER_CACHE_ENTRIES` | `server.ts` | `30` | L2 服务端 `.cache/dwg-gzip/` 最大缓存图纸数（跨浏览器/跨设备共享秒开） |
| `ENTITIES_PER_GZIP_CHUNK` | `src/utils/dwgGzipCache.ts` | `3500` | NDJSON 分块序列化每行最大图元数，确保单行字符串 `< 4MB` |
| `maxSafeIdbCacheBytes` (Mobile) | `src/utils/deviceProfile.ts` | `10 * 1024 * 1024` (10 MB) | 移动端单份 `.gz` 超过 10MB 时豁免写入本地 IndexedDB，直接走 L2 服务端流式解压，防止 iOS WebKit IDB 克隆内存峰值崩溃 |
| `maxSafePixelRatio` (iOS) | `src/utils/deviceProfile.ts` | `1.25` | iOS / iPadOS 强制锁定 WebGL 像素比上限为 `1.25`，降低约 82% 帧缓冲显存占用 |

---

## 六、SHX 字体、OLE 超采样补丁与 Electron 桌面端配置

1. **SHX 矢量字库配置 (`public/fonts/fonts.json`)**：
   - 内置 `simplex.shx`（西文/数字单线体）与 `hztxt.shx`（中文工程单线大字体），在缺失外部字库时自动回退映射，消除文字乱码与问号。
2. **OLE 表格超采样补丁 (`scripts/patch-ole-rasterizer.cjs`)**：
   - 通过 `npm postinstall` 自动修补 `@mlightcad/data-model` 与 `@mlightcad/three-renderer`，将内嵌 Excel/Word OLE 图元栅格化分辨率提升至 `4x DPI`，并开启 `anisotropy = 8` 各向异性过滤。
3. **Electron 桌面端 (`electron/main.cjs` & `package.json#build`)**：
   - AppID：`com.cadlight.dwgviewer`，构建目标支持 Windows `nsis` 安装包与 `portable` 免安装单文件版；桌面端自动拉起内置 Express 服务并通过 `ipcMain` 提供原生文件与目录选择器。
