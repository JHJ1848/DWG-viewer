# [页面UI设计] 三模式路由直达 & 简约圆角工作台

> **模块 Key**：`03_ui_design`
> **关联主记忆**：[docs/MEMORY.md](../MEMORY.md) | **全局配置**：[docs/CONFIG.md](../CONFIG.md)

---

## 一、专题职责边界（包含项 vs 排除项）

- **包含项（本专题唯一负责）**：
  1. **三模式语义化 URL 路由体系 (`src/utils/dwgRouter.ts`)**：
     - 根路径 `/` 兜底展示「应用首页工作台 (Home Hub)」，直观呈现三组可读取图纸卡片；
     - 方式 1 路由：`/builtin/:fileName(?dir=...)`；
     - 方式 2 路由：`/minio/:bucket/...objectKey(?endpoint=...)`；
     - 方式 3 路由：`/local/:fileName(?fp=...)`；
     - 支持 `popstate` 浏览器前进/后退同步，以及顶栏一键「分享链接」复制完整 URL 直达当前图纸；
  2. **去光污染深色石板工程美学**：
     - 采用 `#0F1117` / `#161922` / `#1C202B` 多级深色石板表面与 `border-white/[0.08]` 细边框，彻底移除刺眼霓虹发光阴影；
     - 定制克制线性矢量 SVG 图标（`CadBrandLogoSvg`、`WorkspaceFolderSvg`、`MinioStorageSvg`、`LocalCadFileSvg`）；
  3. **五步阻尼进度面板 (`ProgressTracker`)**：
     - 展示「文件读取与校验 → 图纸解码/缓存读取 → CAD 图元模型构建 → 矢量字体与排版 → WebGL 视口呈现」五阶段实时百分比与耗时；
  4. **工作区历史下拉切换与 MinIO 配置抽屉**：
     - 支持下拉秒切 `~/.dwgViewer/config.json` 历史工作区目录，支持在线配置 MinIO Endpoint URL、AccessKey、SecretKey 与 Bucket；
  5. **Electron Windows 桌面端壳层 (`electron/main.cjs`, `electron/preload.cjs`)**：
     - 内嵌本地 Express 服务，提供原生文件与文件夹选择对话框桥接。
- **排除项（严禁混入本专题）**：
  - 移动端 WebKit 显存与内存防崩策略及响应式断点细节（归属 `04_mobile_adaptation`）；
  - 底层 WASM 解析与 Gzip 缓存算法（归属 `02_dwg_parser` 与 `05_gzip_cache`）。

---

## 二、核心代码切面与实现机制

| 源码路径 | 核心函数 / 切面 | 关键逻辑说明 |
| :--- | :--- | :--- |
| `src/utils/dwgRouter.ts` | `parseDwgRouteFromLocation` / `buildDwgRouteUrl` | 解析与生成 `/builtin/...`、`/minio/...`、`/local/...` 路由，保留自定义工作区 `dir`、MinIO `endpoint` 与缓存指纹 `fp` 参数 |
| `src/App.tsx` | `Home Hub` & `Header` & `executeRouteState` | 维护 `viewMode` (`home` / `viewer`) 与 `sourceMode` (`builtin` / `minio` / `local`)，底层 WebGL 画布常驻挂载不断连 |
| `electron/main.cjs` | `createWindow` & `ipcMain` | 桌面端窗口生命周期管理与原生系统对话框 IPC 通信 |

---

## 三、后续独立演进与优化方向

1. **图层控制与测量工具栏扩展**：在预览顶栏或侧边悬浮栏增加轻量级图层显隐开关与距离/面积快捷测量入口；
2. **跨宿主 postMessage 协议增强**：支持父级业务系统通过 `window.postMessage` 控制图层高亮与图元定位。

## 功能与场景索引

<!-- project-memory:features:start -->
<!-- project-memory:features:end -->

## 专题变更索引

<!-- project-memory:changes:start -->
- [顶栏单行 flex-nowrap、MinIO 凭据纯本地脱敏与局域网真实 IP 分享](../change/03_ui_design/2026-10-30_顶栏单行flex-nowrap_MinIO脱敏与局域网IP分享.md) - 顶栏彻底消除 flex-wrap 换行，锁定单行 flex-nowrap 与右侧配置区 ml-auto 紧贴右上角，避免缩放拉窄时折行掉落；清空源码硬编码 MinIO 凭据改为纯 LocalStorage 客户端存储；分享链接集成 /api/network-info 探测真实局域网 IP+Port。
- [Logo 零破损、取消通栏横条与术语专业精炼化](../change/03_ui_design/2026-10-30_Logo零破损_取消通栏横条与术语精炼.md) - 全工程移除外部图片依赖，统一为内置纯矢量 CadBrandLogoSvg 组件；废除工作区与 MinIO 配置的全宽横条 Banner，重构为居中精致微型模态弹窗并内嵌文件夹选择器；核显与版本状态整合为一体化微型胶囊；全面精炼营销口号为严谨专业 CAD 术语。
- [数据源向下独立浮层、去第三方加载动画与底栏三工具](../change/03_ui_design/2026-10-30_数据源向下独立浮层_去第三方加载动画与底栏三工具.md) - 三大数据源（工作区/MinIO/本地）改为独立向下展开下拉浮层，根除横向平铺膨胀与顶栏穿透重叠；注入 .ml-ccl-overlay 规则彻底屏蔽第三方 ML 黑底全屏加载动画；视口底部新增自适应悬浮工具栏（拖动查看、框选、预留编辑），区分 APP 端 44px 触控热区与桌面端快捷键提示。
- [顶栏按钮分门别类重构与自适应换行消除堆叠](../change/03_ui_design/2026-10-30_顶栏按钮分门别类重构与自适应换行.md) - 将顶栏重构成展示、交互、配置三大独立胶囊区域；消除组件硬性隐藏并引入流式换行（flex-wrap）与响应式文字折叠退避机制，彻底根除天蓝色上传按钮与内存优化按钮穿透重叠及右侧按钮粗暴消失问题。
- [README快速上手与环境初始化指南](../change/03_ui_design/2026-10-27_README快速上手与环境初始化指南.md) - 在README.md开篇显著增加《快速上手与开发指南》章节：涵盖环境准备（Node.js/npm/操作系统条件）、初始化安装步骤（npm install/build:server/build）以及常用运行发版命令（Web开发/单元测试/桌面端调试打包）。
- [项目跨盘迁移绝对路径清理与通用路径断言](../change/03_ui_design/2026-10-26_项目跨盘迁移绝对路径清理与通用路径断言.md) - 清理前端UI中硬编码的C盘桌面个人路径placeholder（替换为通用示例例如 D:\CAD图纸 或 ./drawings）；泛化路由测试用例断言为跨盘符与跨系统通用路径，确保项目平滑搬迁至D盘后单元测试与交互完全正常。
- [便携版工作区友好引导与深层路由绝对基准修复](../change/03_ui_design/2026-10-26_便携版工作区友好引导与深层路由绝对基准修复.md) - 在首页工作台卡片1中增加便携版工作区引导提示与【选择本地工作区】一键原生目录选择器；在vite.config.ts中恢复base: '/'绝对基准，解决深层子路由下相对路径导致的MIME 404白屏问题；将Failed to fetch错误转化为友好中文排障引导。
- [相对路径基准与启动骨架屏超时兜底修复](../change/03_ui_design/2026-10-26_相对路径基准与启动骨架屏超时兜底修复.md) - 在vite.config.ts配置base: './'相对路径基准，解决桌面端Electron在file:///协议下加载资源404导致的Logo裂图与启动骨架屏死卡88%问题；将index.html与App.tsx中的图片路径转为相对路径并加onerror回退；在启动骨架屏脚本中增加2.5秒超时兜底平滑淡出机制。
- [三端首屏渐进式启动骨架屏](../change/03_ui_design/2026-10-26_三端首屏渐进式启动骨架屏.md) - 在index.html纯内联注入#app-splash暗黑工业风（#0F1117）0延迟首屏骨架屏，居中呈现抗锯齿圆边Logo（带呼吸微光）与渐进式启动进度条（15%~88%动态步进），React首帧挂载就绪后通过window.__finishSplash驱动至100%并350ms平滑淡出，三端同步消除冷启动黑屏/白屏跳跃感。
- [抗锯齿圆角Logo与版本信息查看交互](../change/03_ui_design/2026-10-26_抗锯齿圆角Logo与版本信息查看交互.md) - 对Logo进行4x超采样抗锯齿平滑圆角裁切（22.5%圆角率），四角完全透明（Alpha=0），彻底消除直角矩形白边并导出全套透明PNG与复合ico；在App.tsx中Header与工作台大卡片主标题区展示圆角Logo并新增醒目版本查看入口（v1.0.0）与关于模态弹窗，展示发版状态、运行环境感知（Desktop/Web）与核心架构。
- [最新Logo多尺寸导入与全工程旧称清理](../change/03_ui_design/2026-10-26_最新Logo多尺寸导入与全工程旧称清理.md) - 导入项目最新Logo并生成7档分辨率PNG及Web端/桌面端复合ico（favicon.ico与build/icon.ico）；在index.html引入图标标签；在App.tsx的Header与工作台大卡片展示新Logo；彻底清理metadata.json中的旧称。
- [统一应用展示名称为 DWG-viewer](../change/03_ui_design/2026-10-26_统一应用名称为DWG-viewer.md) - 将应用展示名称由 CADLight 统一变更为 DWG-viewer：规范化 index.html title/meta 属性；首页工作台主卡片更名为 DWG-viewer 工程图纸工作台；并在 App.tsx 中建立标签页标题与当前图纸名称动态协同同步机制。
- [下拉层叠遮挡修复与高对比渐出动画](../change/03_ui_design/2026-10-26_下拉层叠遮挡修复与高对比渐出动画.md) - 修复移动端工作区下拉被主卡片遮挡（提升 Header 为 relative z-40，Main 为 z-10）；引入高对比背景阶梯（#1E2330）与丝滑硬件加速渐出动画（animate-dropdown-fade / animate-panel-slide）；支持 MinIO 浏览器本地历史记忆下拉选择与清空；默认工作区文案精简；支持本地上传勾选持久化保存至工作区目录。
- [移动端顶栏防溢出重构与右上角控宽自适应](../change/03_ui_design/2026-10-26_移动端顶栏防溢出重构与右上角控宽自适应.md) - 解决移动端（320px~412px）顶栏右上角换行、遮挡与截断问题：第一行右上角锁定 ≤120px 预算，文件名弹性让位；第二行 Tab 平铺与专属操作栏垂直分层展开。
- [三模式语义化URL路由直达、分享链接复制与首页三组文件工作台](../change/03_ui_design/2026-10-26_三模式路由直达与简约圆角工作台.md) - 实现 / 首页三栏工作台及 /builtin、/minio、/local 语义化路由直达，支持一键复制分享链接与五步阻尼进度反馈。
- [工作台与关于弹窗简化](../change/03_ui_design/2026-11-20_工作台与关于弹窗简化.md) - 工作台改用黑灰面板、图标操作与可选中标签。
<!-- project-memory:changes:end -->
