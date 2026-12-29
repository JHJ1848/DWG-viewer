# 在当前 DWG-viewer 窗口中使用外部 Agent

桌面应用提供本机 MCP stdio 适配器。Agent 可在你授权的窗口读取状态、定位、编辑、查看记录或请求保存副本。浏览器中的普通 Web 页面不开放这个桌面通道。Web 集成方可使用单独的[复核宿主示例](review-host.md)。

## 连接

1. 用 Node.js 24 或仓库支持的 Node 版本，在本机启动 Electron 版 DWG-viewer。保持窗口可见。需要处理现有图纸时，先打开它。
2. 在桌面应用选择「设置 → Agent → 复制 MCP 配置」，合并到外部宿主的 MCP 配置。每个宿主的配置文件位置不同。复制的内容只有启动命令和绝对路径，没有令牌。
3. 在 MCP 客户端连接后调用 `dwg_windows`，获取当前实例的 `windowId`。接着调用 `dwg_connect` 申请最小权限。申请显示在主窗口右上角，默认不会唤起窗口或夺取输入焦点。只确认自己发起的请求。拒绝或超时后，客户端不得自动反复请求。
4. 调用 `dwg_operations` 查看运行版本提供的操作和参数。调用 `dwg_execute`，传入 `{"operation":"session.state"}`，核对当前文件、文档 ID、版本、图层和选区。

开发目录示例。请使用你本机的绝对路径。不要把 npm 的启动横幅发送到 MCP 的标准输出。

```json
{
  "mcpServers": {
    "dwg-viewer": {
      "command": "node",
      "args": ["D:/projects/DWG-viewer/scripts/dwg-mcp.cjs"]
    }
  }
}
```

安装目录下对应的脚本为 `resources/dwg-mcp.cjs`。脚本需要本机可用的 Node.js，使用 Node 内置模块。开发时如需直接运行，可在仓库根目录执行 `node scripts/dwg-mcp.cjs`，或 `npm run --silent mcp`。它会等待读取逐行 JSON-RPC，终端保持空白是正常现象。

## 授权边界

| 申请的 scope | 能力 |
|---|---|
| `read` | 读取文件列表、当前文档状态、图元、复核问题和操作历史。截取已显示的画布或指定面板。 |
| `view` | 包含只读能力。可导航、选择图元、控制视图，并可在尚未打开图纸的窗口请求打开授权文件。 |
| `edit` | 包含视图能力。可修改图纸、提交复核或请求保存。需要人工确认的操作仍在应用中确认。 |

授权绑定本次客户端连接、主窗口和当前文档。若连接时在首页且还没有文档，则绑定之后打开的第一张。首次打开后应重新读取 `session.state`。切换到另一张图、重载、隐藏到托盘、退出应用或断开客户端都会结束授权。回到首页保留同一个文档时无需重新连接。客户端仅能看到当前用户配置下的窗口标识，不能凭此读取图纸。

已绑定文档时，如果 Agent 发起新建、重新加载或切图，应用只回复 `{"documentChanged":true,"reconnect":true}` 且立即撤权。这个回执不包含新文档的信息。必须经用户再次允许，才能读取新文档。应用外部手动切图也会撤销此前授权。

同一窗口同时只接受一个已授权会话。可以在图纸工具栏点 Agent 图标，或在「设置 → Agent → 会话授权」查看或断开，亦可直接选择「撤销授权」。权限升级需先断开再重新申请。客户端通过 `dwg_disconnect` 主动结束。审批卡中的客户端名称由对方自报，不能证明身份。普通 UI 不能通过网络请求或渲染进程脚本替用户批准连接。

### 在工作台内完成审批

连接申请、会话详情和敏感操作共用主窗口内的独立视图。审批期间可以继续看图。切换文档、撤权、点击拒绝、关闭申请、最小化时有待审批卡或等待超过 60 秒，都不会放行待处理请求。相同会话与请求 ID 的已处理申请在去重记录有效期间沿用原结果，包括拒绝。不同请求仍单独确认，权限不随次数累积。若审阅过程中图纸或修订已变化，旧请求失效。

在尚未连接时，可以先从工具栏进入「会话授权」并暂停接收十分钟。连接卡上的「暂停 10 分钟」会拒绝本次连接并临时静音。期间新申请直接返回 `PAUSED`，无需反复点击。可在「设置 → Agent → 会话授权」提前恢复。暂停只在本次应用进程内有效。文件选择、指定保存位置和打印仍由用户在同意后使用系统选择器完成。主动关闭未保存页面时的系统离开保护也会保留。

## 六个工具

| 工具 | 参数 | 返回或行为 |
|---|---|---|
| `dwg_windows` | `{}` | `{windows:[{windowId}]}`，只报告标识，未发现实例时返回空数组 |
| `dwg_connect` | `{windowId?,scope?}` | 向主窗口内的授权卡发出请求。默认只读，返回会话、窗口、权限和已打开的文档标识 |
| `dwg_operations` | `{}` | 调用 `operations.list`，获取操作目录、参数、作用域及人工确认要求 |
| `dwg_execute` | `{operation,args?,documentId?,expectedRevision?,requestId?}` | 调用一个已登记的应用操作 |
| `dwg_capture` | `{target?,rect?,documentId?,expectedRevision?,requestId?}` | 获取屏幕上实际可见目标的 PNG 临时路径、尺寸和版本 |
| `dwg_disconnect` | `{}` | 结束当前客户端的授权及临时图像会话 |

工具结果以 `{ok:true,data}` 或 `{ok:false,error:{code,message}}` 表示。MCP 2025-06-18 及更新受支持版本同时返回 `structuredContent` 与文本结果。失败时置 `isError`。不支持的 JSON-RPC 方法返回协议错误。

## 例子：绘制闭合矩形，交还用户检查

先在桌面端创建空白图，申请 `edit` 权限。以下内容是各次工具调用的 arguments。文档 ID 和版本号必须使用实际查询值。示例单位为当前模型的单位。

1. `dwg_execute` 读取 `{"operation":"session.state"}`。确认 `editable` 为真，位于二维模型空间，且目标图纸正确。
2. `dwg_execute` 提交一次绘制。下面的 `documentId` 和 `expectedRevision` 仅为示意。

```json
{
  "operation": "draw.create",
  "args": {
    "type": "polyline",
    "closed": true,
    "points": [
      {"x": 50, "y": 50},
      {"x": 200, "y": 50},
      {"x": 200, "y": 140},
      {"x": 50, "y": 140}
    ]
  },
  "documentId": "replace-with-live-document-id",
  "expectedRevision": 0,
  "requestId": "rectangle-001"
}
```

3. `dwg_execute` 调用 `{"operation":"entity.query","args":{"ids":["replace-with-created-id"]}}`。查看返回实体，也可用 `{"operation":"viewport.setBounds","args":{"bounds":[40,40,210,150]}}` 聚焦几何。
4. `dwg_capture` 调用 `{"target":"canvas"}`。用户可直接调整图元，或从操作历史查看最近更改。用 `dwg_execute` 调用 `{"operation":"history.list","args":{"source":"agent","limit":10}}` 查看记录。
5. 若需要撤销，先重读状态并确认最近的事务仍为预期操作，再以新的请求 ID 和最新版本调用 `history.undo`。多步操作按运行版本的 `transaction.apply` 契约提交。调用 `document.saveAs` 另存 DWG 或 DXF 时由用户决定是否保存和选择新路径。桌面 CAD 副本写入使用独占创建，存在同名文件时拒绝覆盖。

## 截图与取消

- `target` 可选 `canvas`、`toolbar`、`review`、`history`、`properties`。只截取当前窗口可见范围，包含该范围内显示的覆盖层。隐藏区域不能自动打开。请求面板截图前先通过 `panel.set` 打开面板。调用者无法指定任意 DOM 选择器或输出路径。
- 局部截图示例为 `{"target":"canvas","rect":{"x":20,"y":30,"width":320,"height":180}}`。矩形以目标可见区域左上角为原点，单位为 CSS 像素，必须完全落在目标内。返回宽高为 PNG 的实际像素，可能随 DPI 和缩放变化。
- 图片保存在当前用户的应用数据文件夹下的会话临时目录。最近 8 张保留至多 10 分钟，正常断开时清理。宿主须运行在可读取此路径的同一台机器。外部宿主自行保存的副本由其另行管理。
- 可发送 MCP 的 `notifications/cancelled`，其中 `requestId` 是对应 JSON-RPC 调用的 ID。也可执行应用的 `job.cancel`，其中 `args.requestId` 是执行时给出的业务请求 ID。取消只能中断支持取消的工作，已经提交的改动需要核实后再撤销。

## 冲突与恢复

已打开文档时，所有标记为 `edit` 的操作都需要同时传 `documentId` 和 `expectedRevision`。版本使用 `session.state.revision`，它与源文件内容标识 `version` 不同。修改和视图操作建议显式传入唯一 `requestId`。同一连接保留最近的非只读请求结果，最多 128 项且总计不超过 8 MiB。短时重试需保留相同 ID 和同一份参数。超时、断线、重连或缓存过期后先检查当前状态和操作日志，不能假定从未执行过。

| 返回码 | 处理 |
|---|---|
| `NOT_CONNECTED` / `WINDOW_CHANGED` | 确认应用仍在运行，重新发现窗口，请用户确认连接 |
| `BUSY` / `ALREADY_CONNECTED` | 等待正在执行的工作，或主动断开旧会话 |
| `PERMISSION_DENIED` / `PERMISSION_REQUIRED` | 停止该操作，由用户决定是否授权 |
| `WRONG_DOCUMENT` / `DOCUMENT_CHANGED` / `VERSION_CONFLICT` | 重新读取文档和版本，核对用户意图后决定下一步 |
| `PRECONDITION_REQUIRED` | 补齐文档标识与版本 |
| `REQUEST_CONFLICT` | 同一请求 ID 已有不同用途。核实历史后使用新的 ID |
| `NOT_VISIBLE` / `OUT_OF_BOUNDS` / `CAPTURE_CHANGED` | 核对目标、可见范围和文档是否变化 |

## 集成说明

stdio 按 [MCP 生命周期](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle) 初始化，按[标准传输](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)使用 UTF-8 逐行 JSON。应用侧使用随机本地命名管道及用户数据目录中的临时连接描述文件。不要复制或提交此文件。[审批卡](https://www.electronjs.org/docs/latest/api/web-contents-view)使用与画布隔离的 WebContentsView，嵌入主窗口。主进程按[Electron IPC 发送方校验](https://www.electronjs.org/docs/latest/tutorial/security)限制访问，只信任当前窗口本地来源的主框架。截图调用 [webContents.capturePage](https://www.electronjs.org/docs/latest/api/web-contents#contentscapturepagerect-opts)。

开发者可以用单独的本机配置目录隔离验证。此时仅在 MCP 适配器进程设置 `DWG_MCP_PROFILE` 指向该实例的 Electron userData 目录，仍然需要在对应窗口中手动批准。

## 2026-12-29 桌面联调记录

在 Windows 上用 Electron 34.5.8、正式构建的 `dist` 与 `electron/server.cjs`、官方 MCP SDK 1.24.3 和独立用户目录验证。使用仓库内的空白模板和公开 `canteen.dwg`。第一轮通过 stdio 调用，并在当时的独立授权窗口进行确认。该次注册表共 77 个操作 ID，每项至少一组代表输入通过。注册表可调用、界面与 Agent 结果等效、所有 CAD 特性保真，三者要分别衡量。

后续把审批改为主窗口内的隔离视图。新版使用本机打包服务和隔离 Electron 渲染器复测，未显示测试窗口。验证了 9 次卡片交互，系统审批对话框计数为 0。包括连接、保存选项拒绝、恢复、复核、过期请求、断开、暂停与恢复。用户先撤销再同意时返回 `VERSION_CONFLICT`，手动切图时连接和待处理申请均失效。详情见[验收清单](operations.md)。

| 验证内容 | 观察到的结果 |
|---|---|
| 连接与权限 | 授权前读取被拒。只读连接可截图，定位及组合写入均返回 `PERMISSION_REQUIRED`，版本保持不变。界面撤权后临时截图被删除。 |
| 窗口与布局 | 在首页授权后新建图纸，首份文档绑定成功。图纸从 Model 切至 Layout1 后，绘制返回 `MODEL_ONLY`，回到 Model 可继续编辑。已打开图纸后再新建、重载或切图只返回匿名回执，此后须重新授权。 |
| 人机接手 | Agent 绘制闭合矩形，周长 480、面积 13,500。平移后起点为 (60,62)，点击工具栏撤销后四点恢复。动效开关两种状态下坐标一致。使用旧版本提交返回 `VERSION_CONFLICT`，日志分别记录失败的 Agent 操作与用户撤销。 |
| UI 与 MCP 几何对照 | 比对 15 类 `draw.create` 和 21 个 `edit.*` 操作的代表输入及输出，36 组几何对照通过，涵盖 22 个不同操作 ID。三维拉伸输出为面集合。 |
| 事务与取消 | 组合第二步引用不存在的实体，版本保持 103，图元数保持 1。相同请求重试只新增一个实体，换参数复用 ID 返回 `REQUEST_CONFLICT`。取消 DWG 导出后原请求为 `CANCELLED`，版本不变且无新文件。 |
| 截图 | 验证画布、工具栏、复核、历史、属性五个目标。150% 显示缩放下，120 × 140 CSS 像素的裁剪得到 180 × 210 像素的 PNG。模态框遮挡或目标不可见时拒绝截图。 |
| 存储、提交与导出 | 示例可查询 25,122 个图元。复核问题可创建、定位、确认、导出并恢复。另存 DWG、DXF 副本均成功，并明确报告 `lossless:false`。不能凭一个示例推断任意 DWG 都可无损保存。 |

操作系统文件选择与保存目标在验证中被限制到示例和临时目录，剪贴板与打印使用隔离接收器。已检查打印前生成的画布和 SVG，未实际向打印机送纸。MinIO 使用仅监听本机的 S3 列表和文件流替身，后端真实请求了两次列表和一次图纸，未访问客户存储。验证结果不能替代生产环境的存储兼容、认证、打印机和重新分发测试。
