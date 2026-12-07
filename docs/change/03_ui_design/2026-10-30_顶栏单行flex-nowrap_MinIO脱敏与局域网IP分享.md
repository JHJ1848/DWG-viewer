# 顶栏单行 flex-nowrap、MinIO 凭据纯本地脱敏与局域网真实 IP 分享

> 日期：2026-10-30  
> 责任专题：03_ui_design（页面UI设计）  
> 涉及模块：`src/App.tsx`  

---

## 1. 背景与核心问题

1. **顶栏排版严重错乱 (绝对禁止换行)**：原顶栏及内部配置组设置了 `flex-wrap`，在窗口缩放或拉窄时，右侧配置区按钮（工作区、内存优化、缓存、导出、核显/版本）被挤压掉落至第二行最左侧，严重破坏视觉对齐。用户明确要求整屏缩放下拉窄时按固定比例缩放，严禁折行；
2. **MinIO 凭据进入 Git 泄漏隐患**：MinIO 链路测试完成后，源码中残存默认 AccessKey 与 SecretKey 硬编码，必须彻底清空并在代码层面脱敏，完全交由客户端 `localStorage` 自主持久化记忆；
3. **分享链接跨机不可达**：原逻辑直接复制 `window.location.href`，在本地测试时输出 `localhost:3000` 或 Electron `file:///` 协议，跨机发给局域网其他设备时无法直接访问。

---

## 2. 核心架构与修改实现

1. **顶栏单行弹性缩放架构 (`flex-nowrap`)**：
   - 彻底删除 Header 容器及内部所有 `flex-wrap`，统一定义为 `flex-nowrap items-center justify-between overflow-x-auto no-scrollbar`；
   - **展示区 (Left)**：`shrink-0 max-w-[28%] min-w-0 flex-nowrap`，文件名长文本自动 `truncate` 截断省略；
   - **交互区 (Center)**：`shrink-0 flex items-center gap-1 sm:gap-1.5 flex-nowrap`，数据源按钮在窄屏下自适应隐藏文本仅保留图标；
   - **配置状态区 (Right)**：`shrink-0 flex items-center gap-1 sm:gap-1.5 flex-nowrap ml-auto`，**永远锁定在最右上角，无论怎么拉窄或缩放，绝对禁止下掉折行**。

2. **MinIO 默认凭据清空脱敏与 LocalStorage 纯本地存储**：
   - 将源码中硬编码常量置空：`DEFAULT_MINIO_ENDPOINT = ''`，`DEFAULT_MINIO_ACCESS_KEY = ''`，`DEFAULT_MINIO_SECRET_KEY = ''`；
   - 初始 state 优先从 `localStorage.getItem('dwg_minio_config')` 安全读取，保存时同步写入客户端 storage，完全脱离 Git 代码跟踪。

3. **局域网真实 IP 替换分享链接 (`/api/network-info`)**：
   - 在 `handleCopyShareUrl` 中集成对后端 `GET /api/network-info` 的异步探测；
   - 若当前处于 `localhost`、`127.0.0.1` 或 Electron 环境，自动将链接中的 Host 与 Port 替换为真实局域网 IP（`http://${info.ip}:${info.port}...`），实现发给同事即可一键跨机秒开。

---

## 3. 验证证据

1. **类型检查自测**：
   - 执行路径：`项目工作区`
   - 执行命令：`npx tsc --noEmit`
   - 结果：0 类型错误。
2. **单元测试自测**：
   - 执行路径：`项目工作区`
   - 执行命令：`npm test`
   - 结果：19/19 个测试套件全数通过（19 pass, 0 fail）。
3. **生产构建检查**：
   - 执行命令：`npm run build`
   - 结果：0 报错构建成功。
