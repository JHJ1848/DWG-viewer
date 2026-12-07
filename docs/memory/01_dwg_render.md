# [多格式预览与渲染] DWG渲染视角旋转 & 办公3D多窗口拓展

> **模块 Key**：`01_dwg_render`
> **绑定物理会话**：`7e297f20-4993-4952-870f-92aa83cdb70b`（侧边栏名称：`预览功能拓展`；原 `10_preview_extension` 已合并入本专题）
> **关联主记忆**：[docs/MEMORY.md](../MEMORY.md) | **全局配置**：[docs/CONFIG.md](../CONFIG.md)

---

## 一、专题职责边界（包含项 vs 排除项）

- **包含项（本专题唯一负责）**：
  1. `AcApDocManager` 2D 视口挂载与生命周期管理（单例复用、容器尺寸监听）；
  2. 模型空间（Model Space `*Model_Space`）自动检测与强制切换（`ensureModelSpaceActive`），解决部分图纸默认保存在空白图纸空间（Paper Space Layout）导致打开一片漆黑的问题；
  3. CGCS2000 / 高斯克吕格大坐标测绘图纸的离散飞点（Outliers）剔除与二维网格中位数聚簇居中算法（`applyClusterFraming`），解决因原点 `(0,0)` 图框残留或极远噪点导致相机缩放到宇宙尺度、主图消失的问题；
  4. CAD 矢量单线字体（`simplex.shx`、`hztxt.shx`）映射加载与 MText `\S` 上下标堆叠公差文字排版渲染；
  5. 内嵌 Excel / Word OLE2 对象（`OLE2FRAME`）的 `4x DPI` 超采样栅格化清晰度补丁（`scripts/patch-ole-rasterizer.cjs`）。
- **排除项（严禁混入本专题）**：
  - 原始 `.dwg` 二进制流的读取与 LibreDWG WASM 解码（归属 `02_dwg_parser`）；
  - Gzip 缓存压缩、指纹计算与 IndexedDB/磁盘落盘（归属 `05_gzip_cache`）；
  - 页面顶栏、首页三栏工作台与 URL 路由（归属 `03_ui_design`）。

---

## 二、核心代码切面与实现机制

| 源码路径 | 核心函数 / 切面 | 关键逻辑说明 |
| :--- | :--- | :--- |
| `src/core/dwgViewerEngine.ts` | `mount` / `ensureModelSpaceActive` | 初始化 `@mlightcad/cad-simple-viewer` 的 `AcApDocManager`，解析后校验当前激活块表记录，若非 `*Model_Space` 且模型空间图元更多则自动切换 |
| `src/core/dwgViewerEngine.ts` | `applyClusterFraming` / `fitToView` | 对模型空间内所有图元包围盒采样，按二维分位数与高密度网格过滤孤立飞点，计算核心聚簇包围盒并驱动正交相机精准对焦 |
| `public/fonts/fonts.json` | SHX 字库配置与映射 | 预置 `simplex.shx` 与 `hztxt.shx`，消除中文钢筋符号、工程标注乱码 |
| `scripts/patch-ole-rasterizer.cjs` | `patchOleRasterizer` | `postinstall` 阶段修补 `@mlightcad` 渲染器，将内嵌 OLE 表格离屏 Canvas 分辨率提升 4 倍并关闭有损降采样 |

---

## 三、后续独立演进与横向拓展职责（含合并自原 `10_preview_extension`）

### 3.1 原 DWG 渲染演进方向
1. **多布局切换支持**：在保持默认自动激活 `*Model_Space` 的基础上，支持用户手动切换含有效视口的 Paper Space 布局标签；
2. **聚簇对焦自适应裕度**：针对细长带状道路/河道测绘图纸，按长宽比动态微调相机正交视锥留白比例；
3. **复杂线型与填充图案保真度**：进一步扩充自定义 `.lin` 线型与 `.pat` 剖面图案的矢量回退渲染。

### 3.2 横向拓展职责（合并自原 `10_preview_extension`）
1. **多格式办公与 3D 预览/基础编辑插件矩阵**：
   - 基于 `FileFormatRegistry` + `DocumentAdapter` 懒加载契约（纯前端 MIT/Apache-2.0/BSD 依赖已预装于 `package.json`），支持 PDF（`pdfjs-dist` + `pdf-lib`）、Word（`docx-preview` + `mammoth`/`TipTap`/`docx`）、Excel/CSV（`exceljs` + 虚拟滚动可编辑表格）、TXT/代码/Markdown（CodeMirror 6 + `markdown-it` + `DOMPurify`）及 3D 模型（复用已有 `three@^0.186.1`，支持 GLB/GLTF/FBX/OBJ/STL 与 `TransformControls` 编辑及开放格式导出）。
2. **桌面端多窗口、窗内多标签与全格式拖拽预览**：
   - 桌面端 `windowManager.cjs` 多窗口管理（`Ctrl+N` / 标签拖出独立窗）及窗内 `workbenchStore` 二叉树分屏布局（最多 4 窗格、同窗最多 2 个 DWG 并发槽位 `mainView`/`splitView`）；全格式本地文件拖拽与边缘热区一键分屏预览（通过 Electron `webUtils.getPathForFile` 解析真实磁盘路径支持原子 `Ctrl+S` 保存）。
3. **DWG 2D 平面旋转与可选 3D 自由轨道视角**：
   - 保留真实 Z 轴高程与 `zStats`（缓存协议平滑升级 `v2` → `v3` 并向下兼容），通过独立 `DwgViewOrientationController` 与 `ViewCubeHud` 实现默认 2D 俯视 + 平面旋转，以及可选 3D CAD Z-up 转盘轨道、正交/透视无缝切换与动态安全裁剪面防 CGCS2000 裁切。
4. **方案 A 协同约束**：
   - 待 `11_agent_refactor` 完成 Phase 0 基线止血后启动实施；拆解 `src/App.tsx` 为多标签分屏工作台时须保持 `workbenchStore` 与适配器契约清晰解耦，为后续 `11_agent_refactor` 接入 `OperationRegistry`、`HostBridge`、DWG 安全隔离编辑与双模 AI Agent 预留标准挂接边界。

- **已落地 Stage 1（统一文件格式注册中心与多格式读写/安全回写底座）**：
  - `src/shared/fileFormats.ts`：零 DOM 共享注册表，统一管理 `cad / pdf / word / excel / markdown / text / model3d` 七大分类的扩展名白名单、魔数嗅探、MIME 类型及读写/导出能力矩阵（`.fbx` 显式禁止直接覆写，引导另存为开放格式）；
  - `server.ts`：工作区扫描与流式读写放行全格式并返回 `category`、`ext`、`mtimeMs` 与 `editable`；新增 `PUT /api/workspace/file` 支持 `.tmp` 原子替换与 `expectedMtimeMs` 乐观锁（409 Conflict）；MinIO 代理放宽至多格式列表与对应 MIME（严格保持只读）；
  - `src/utils/dwgValidation.ts` & `src/utils/dwgRouter.ts`：扩展全格式文件名/魔数校验、多格式 URL 解析与可选 `pane`/`window` 路由参数，100% 兼容旧 DWG 路由；
  - `electron/main.cjs` & `electron/preload.cjs` & `src/types/electron.d.ts`：新增多格式多选 `dialog:openFile`、`webUtils.getPathForFile` 拖拽真实路径解析、`file:saveDirect`（乐观锁+原子替换）与 `file:saveAsDialog`，同时完整保留 Phase 0 `pendingCliDwgPath` 队列、异步读盘与 5MB 日志轮转；
  - 单元测试补充：`src/utils/fileFormats.test.ts` 及 `dwgValidation.test.ts` / `dwgRouter.test.ts` 扩展用例。

- **已落地 Stage 2（DWG 2D 平面旋转、可选 3D CAD Z-up 视角与 ViewCube HUD）**：
  - `src/workers/libredwgParserWorker.ts`：停止无条件拍平有效 Z 高程（仅清洗 `NaN/Infinity` 及 `|Z|>1e9` 坏点），在单遍扫描中生成 `zStats`（`minZ / maxZ / medianZ / count / hasNonZeroZ`），完整保留 XData 剥离、`LWPOLYLINE`/`POLYLINE2D` 修复与文字排版规范。
  - `src/utils/dwgGzipCache.ts` & `src/utils/dwgLocalCacheStore.ts`：缓存协议从 `v2` 平滑升至 `v3` 以携带 `zStats` 与 `has3dElevation`，反序列化与流式解压保持对历史 `v2` 缓存 100% 向下兼容（标记 `has3dElevation: false`）。
  - `src/core/dwgViewOrientation.ts` & `src/utils/dwgViewOrientation.test.ts`：提供默认 2D 俯视 + `planarRollDeg` 平面旋转、可选 3D CAD Z-up 转盘轨道旋转、正交/透视双相机平滑切换及基于包围盒与 `zStats` 的动态安全裁剪面计算（防高 Z 测绘图及 CGCS2000 裁切）。
  - `src/components/ViewCubeHud.tsx`：轻量纯 SVG/CSS3D 视角导航控件（2D 指南针 ±90° 旋转/归零 + 3D ViewCube 六视图与投影切换）。
  - `src/core/dwgViewerEngine.ts`：接入 `DwgViewOrientationController`、动态裁剪面与 `main`/`split` 双槽位预留，完整保持 Phase 0 加载令牌防抢占与对当前 `src/App.tsx` 的零报错兼容。

## 功能与场景索引

<!-- project-memory:features:start -->
<!-- project-memory:features:end -->

## 专题变更索引

<!-- project-memory:changes:start -->
- [二维视口调度、CGCS2000飞点过滤聚簇居中与OLE超采样](../change/01_dwg_render/2026-10-26_二维视口调度与聚簇居中归档.md) - 建立 AcApDocManager 模型空间自动切换、CGCS2000 离散飞点剔除聚簇居中、SHX 矢量字库映射及 OLE 4x DPI 超采样清晰度补丁。
- [修复AcTrScene缺失布局致命异常与渲染降级](01_dwg_render.md) - 在 patch-ole-rasterizer.cjs 中注入 modelSpaceBtrId 自动补齐空布局补丁；在 dwgViewerEngine.ts 中增强 ensureModelSpaceActive 空白图纸空间防御与 openDocument 异常平滑降级。
- [底层彻底封杀AcApProgress动画与MLightCAD商业特征](01_dwg_render.md) - 在 patch-ole-rasterizer.cjs 中注入第 9 节私有化补丁：彻底静默 AcApProgress 遮罩动画、剥离 MLightCAD SVG 品牌云朵图标并默认禁用 showBrand，消除双重 Loading 视觉冲突。
- [专题整合与方案A落地顺序确认](01_dwg_render.md) - 合并原 `10_preview_extension`（物理会话 `7e297f20-4993-4952-870f-92aa83cdb70b`）至本专题，确定方案 A（Phase 0 止血后先行重拆工作台、拓展多格式与 2D/3D 视角，再接续 `11_agent_refactor` 编辑与 AI 能力）。
- [Stage 1：统一文件格式注册中心与多格式读写/安全回写底座](01_dwg_render.md) - 建立零 DOM 共享 `src/shared/fileFormats.ts`、服务端原子读写与 `PUT /api/workspace/file` 乐观锁、MinIO 多格式只读代理、多格式路由校验及 Electron 多格式打开/保存/`webUtils.getPathForFile` 原生 IPC。
- [Stage 2：DWG 2D 平面旋转、可选 3D CAD Z-up 视角与 ViewCube HUD](01_dwg_render.md) - 保留有限 Z 高程与 `zStats`、升级 `v3` Gzip 缓存兼容 `v2`、落地 `DwgViewOrientationController` 与 `ViewCubeHud` 及动态裁剪面防裁切。
<!-- project-memory:changes:end -->
