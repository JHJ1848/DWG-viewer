---
name: dwg-viewer
description: 在用户授权的 DWG-viewer 桌面窗口查图、定位复核问题、测量图元、组合编辑、保存独立副本，或核对人工与 Agent 的操作历史。适合已配置此应用 MCP 工具的外部宿主。
---

# DWG-viewer 操作

你与用户共用一张活动图、一个选区及同一条撤销历史。读回当前状态后再操作。用户说“这张图”时优先接续当前窗口。

## 连接与核对

1. 发现 `dwg_windows`、`dwg_connect`、`dwg_operations`、`dwg_execute`、`dwg_capture`、`dwg_disconnect`。未配置时，说明桌面端「设置 → Agent → 复制 MCP 配置」入口。浏览器页面无桌面授权能力。
2. 在 `dwg_windows` 返回值中选择目标窗口。仅查看用 `read`，移动视口或选取对象用 `view`，绘制和更改用 `edit`。只申请所需权限。申请由用户在应用右上角处理，不能代点。拒绝、暂停或超时后停止重复申请。
3. `dwg_operations` 读取运行中应用的目录。每个常规操作通过 `dwg_execute` 传入 `operation`、`args`。先查 `session.state`，核对 `documentId`、`version`、`revision`、`editable`、`layout`、`units`、`selection`、`dirty` 和正在使用的工具。
4. `workspace.list` 返回可打开的 `ref`。仅用返回的引用或已知示例 `sample:canteen.dwg` 打开。返回首页后用 `navigation.resume` 继续原图。新建或切图会使已绑定文档的授权失效。收到 `reconnect` 时先交还用户，不能对新图延用旧请求。

## 常见任务

- 定位问题。用 `review.list` 取得同版问题，核对图纸和布局，用 `review.focus` 传问题 ID，读取 `session.state.viewport`。用户需要可视证据时，才对可见的 `canvas`、`review`、`properties`、`history` 或 `toolbar` 调用 `dwg_capture`。截图位于本机临时目录，断开时清理。避免向外发送业务图纸。
- 查图。用 `layer.list` 和 `entity.query` 按类型、图层、文字或范围分页查询。记录稳定 ID、单位与只读状态。用 `entity.measure` 获取长度和面积，区分不可测和数值为零。屏幕像素不可代替模型坐标。
- 编辑。使用 WCS 坐标。取明确的图元 ID，勿改锁定或只读对象。用 `transaction.apply` 的 `preview:true` 核对影响对象、范围及差异。用户授权并核对最新修订后，再提交相同步骤、去掉预览标记并换一个请求 ID。不要在预览和应用之间改变选区。下一步默认沿用上一步选区。
- 写操作的 `documentId`、`expectedRevision`、`requestId` 均放在 `args` 外层。每个意图使用独立的请求 ID。同一意图网络重试沿用原 ID 与完整参数。每次操作后重新读取状态。用户可能同时在操作，遇到版本冲突先比较选区与历史，不能静默重试。
- 交接。按 `history.list` 核对成功、预览、失败和取消。用 `history.focus` 只定位。同一批修改可一次 `history.undo`，撤销前核对栈顶，不能撤回用户后来完成的工作。
- 保存。`document.save` 保存本机草稿。`document.saveAs` 可请求 `project`、`review`、`log`、`dwg` 或 `dxf`。应用内核对报告，保存位置由用户决定。导出副本后保留原图，解释结果和已知差异，不声称无损。预览缓存不含可编辑原图。

## 组合编辑示例

在空白毫米图上先预览两个矩形。把以下文档 ID、修订号和请求 ID 换成当前会话的真实值。

```json
{
  "operation": "transaction.apply",
  "documentId": "<documentId>",
  "expectedRevision": 0,
  "requestId": "<unique-preview-id>",
  "args": {
    "preview": true,
    "steps": [
      {"operation":"layer.set","args":{"name":"Outline","active":true}},
      {"operation":"draw.create","args":{"type":"rectangle","points":[{"x":50,"y":50},{"x":200,"y":140}]}},
      {"operation":"edit.copy","args":{"dx":160,"dy":0}},
      {"operation":"edit.move","args":{"dx":0,"dy":25}}
    ]
  }
}
```

预期两组对角点分别为 (50,50) 至 (200,140) 和 (210,75) 至 (360,165)。用 `entity.query` 复核顶点。关闭任务时说明目标文档、实际修改与未验证事项，按用户意愿保持连接或断开。

## 异常

遇到 `PERMISSION_DENIED`、`CANCELLED`、`PAUSED`、`WRONG_DOCUMENT` 或 `VERSION_CONFLICT` 时停止当前写入。超时先查询状态和日志。只对可取消的作业使用 `job.cancel`。找不到所需命令、图层或实体时报告具体缺口，避免猜测位置、模拟用户确认或覆盖文件。
