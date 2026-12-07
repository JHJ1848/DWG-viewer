# [专题受控记忆] [Agent改造] CAD安全隔离编辑 & 同源双模AI Agent (11_agent_refactor)

本文档为 `11_agent_refactor` 专题的受控记忆文档，记录本专题的架构设计、物理白名单、核心逻辑与已证实事实。

---

## 一、专题架构与职责 (Architecture & Scope)

* **模块 Key**: `11_agent_refactor`
* **绑定物理会话 ID**: `ac4075ce-c888-414f-94d8-b0164af4f327`（侧边栏名称：`Agent改造`）
* **专题职责**:
  1. 先行重拆超大单文件 `src/App.tsx`，按「上（Agent）/ 中（MCP & API）/ 下（App）」三层解耦，保持核心领域层框架无关；
  2. 建立看图与编辑双通道物理隔离机制，原生 `.dwg` 写回优先采用 `DomCR/ACadSharp`（依托本机 `.NET SDK 10`）并配 `Ctrl+S` 覆盖确认/另存/取消门禁及有损告警拦截（同时预留 ODA 适配器与 `.dxf` 导出）；
  3. 搭建同源双模 AI Agent：对外经 MCP 协议服务外部宿主，对内复用同一套 `OperationRegistry + ApplicationService` 挂载内置轻量 Agent 侧边栏（首期支持 DeepSeek / OpenAI 与推理强度切换，主进程隔离凭据）。
* **物理白名单范围**:
  - `docs/memory/11_agent_refactor.md`
  - `docs/change/11_agent_refactor/**/*`
  - `docs/roadmap/**/*`
  - Phase 0 止血边界（已完成）：`electron/main.cjs`、`electron/preload.cjs`、`src/types/electron.d.ts`、`server.ts`、`src/utils/dwgRouter.ts`、`src/core/dwgViewerEngine.ts`、`index.html`、`src/workers/libredwgParserWorker.ts`、`src/utils/webglCompatibility.ts`、`src/utils/deviceProfile.ts`、`src/utils/deviceProfile.test.ts`、`tsconfig.json`

---

## 二、架构已知事实与决策 (Architectural Facts & Decisions)

* **已证实事实 1（专题纳管与五大底座瓶颈拍板）**: 专题已从现有架构评审与规划会话 `ac4075ce-c888-414f-94d8-b0164af4f327` 就地纳管；五大底座瓶颈决策（先彻底重拆 `App.tsx`、看图与编辑分双通道、`ACadSharp` 遇有损警告拦覆盖仅允另存、按「完整路径 + 文件大小 + 修改时间」校验缓存且保存后清旧缓存、开工前先清历史卫生债）已拍板。
* **已证实事实 2（全局协同与 Agent 渐进起步约束）**: 全局按方案 A 推进——`11_agent_refactor` 先行完成 Phase 0 基线止血，`01_dwg_render` 随后先行落地工作台分屏与多格式预览，再由 `11_agent_refactor` 接续 Phase 1~5；同时用户明确要求后续 Agent 集成须**一步步搭建、从最基础的纯问答对话起步**（Step A1 纯问答 → Step A2 只读上下文与截图 → Step A3 MCP 双模 → Step A4 隔离副本改图）。
* **已证实事实 3（Phase 0 基线止血落地与自测闭环）**:
  - **桌面双开修复与异步 I/O**：移除 `electron/main.cjs` 中未定义的 `loadDwgPathInWindow`，改为统一同源 `loadURL` + `pendingCliDwgPath` 队列于 `did-finish-load` 单次派发 `app:openDwgFile`；`dialog:openDwgFile` 改用 `fs.promises.readFile`；`logToFile` 增加 5MB `.log.1` 轮转；`electron/preload.cjs` `onOpenDwgFile` 返回清理函数并在 `src/types/electron.d.ts` 补齐类型。
  - **后端安全边界与原子写盘**：移除 `server.ts` `GET /api/workspace` 的 `mkdirSync` 写副作用并删除根目录测试残余；统一经 `cacheIndexWriteChain`（`enqueueServerCacheOp` / `enqueueServerCacheIndexUpdate`）与单调计数序号 `cacheTmpSeq` 临时文件原子替换串行保护 `POST`/`GET`/`DELETE /api/dwg-cache*` 对 `.gz` 与 `index.json` 的并发读写，其中 `GET /api/dwg-cache/:fingerprint` 先行返回 `X-Dwg-Cache-Meta` 响应头再异步串行刷新 `updatedAt`；为工作区/缓存下载流补充 `error` 监听与断开销毁；生产态静态资源映射补充 `decodeURIComponent` + `path.resolve` 根目录前缀穿越防护；`Access-Control-Expose-Headers` 补齐 `X-Dwg-Cache-Meta`；默认 `/samples/` 路径与 `src/utils/dwgRouter.ts` 对保留字符补齐编码（`dwgRouter.ts` 采用保留字符 `[%#?\s]` 精准转义以兼容未修改的 `dwgRouter.test.ts`）。
  - **渲染引擎与工具稳定性**：`src/core/dwgViewerEngine.ts` 新增 `activeLoadToken`、`refitIntervalId` 及事件清理句柄：`loadFromUrl` 在缓存查询前即分配 `urlLoadToken` 并穿透 `loadFromCachedFingerprint(..., inheritedLoadToken)`，`loadFromBuffer`/`loadFromGzipCacheBuffer`/`loadFromCachedFingerprint` 在场景释放、`openDocument`、写入 `currentFingerprint`、`fitToView` 及 `catch` 各异步断点核验令牌，`finally` 改为按 `sessionToken` 校验调用 `clearPendingContext`，`onStageUpdate`/`onCacheResolved`/`onCacheSaved` 校验 `!this.mounted` 与活动令牌，并在 `destroy()` 中清除定时器与解绑文档监听；`index.html` 改用 `/favicon.ico`、`/logo.png`、`/icons/icon-128x128.png` 绝对路径；`libredwgParserWorker.ts` WASM 初始化失败重置 Promise；`webglCompatibility.ts` 探测后主动释放上下文；`deviceProfile.ts` 修正中/大图分片倒挂（`1500/1200/800`）与非防御模式 DPR 上限（移动 `1.5`/桌面 `2.0`）；`tsconfig.json` 排除非项目构建/导出目录。
