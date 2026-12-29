# 原生操作与验收清单

2026-12-29 · 工作台预览构建。命令定义见 [OperationRegistry](../src/editor/OperationRegistry.ts)，运行时以 `dwg_operations` 为准。接入参见[操作指南](agent-bridge.md)与 [Skill](../skills/dwg-viewer/SKILL.md)。

## 三个口径

| 问题 | 已有证据 | 尚未证明 |
|---|---|---|
| 注册表中的操作能否从 MCP 调用 | 77/77 个 ID 已用至少一组代表输入调用。目录包含 13 个读取、24 个视图和 40 个编辑操作 | 这是分阶段联调的累计结果。旧版授权界面完成全目录调用后，针对新审批卡、权限、敏感动作和 29 个对照项做了复验，未重跑全部 77 个组合 |
| 界面与 MCP 结果是否一致 | 51/77 个不同 ID 有代表性界面对照。15 种绘制共用一个 `draw.create`，21 种修改各有独立 ID，另有 29 个工作台操作。共 65 个对照样例 | 表中 26 项还没有同口径对照。表格覆盖命令目录，不能代表全部 UI 动作等效 |
| 是否能替代专业 CAD | 样图的源对象分类见[读取矩阵](cad-source-matrix.md)，独立重开结果见[副本验证](cad-io.md) | 私有实体、关联约束、三维实体造型和跨软件保真仍有缺口 |

**对照依据**　几何操作比较同输入产生的图元、属性、坐标和撤销结果。另 29 项在隔离桌面窗口和实际 stdio 客户端之间核对，同一张空白毫米图使用界面按钮、坐标框和面板。比较读取结果时取界面能看到的字段，例如直线的顶点与长度、图层名、操作名和问题标题。比较写入时核对有效状态，例如批量编辑后的两组顶点、当前布局和复核状态。仅比较列出的代表性结果，未覆盖每种参数、快捷键或失败条件。

**授权依据**　所有调用都需要连接授权。「单次」表示还会在应用右上角核对一次意图。修改是否保存至工作区会额外确认。操作系统文件选择、权限授予、凭据输入和最终打印由人完成。宿主导入问题的 `review.import` 限于授权嵌入场景，未列为外部 Agent 命令。审批、截图和控制台的内部事件不对外开放。

**测试隔离**　文件选择与另存限定到项目样图和临时目录，剪贴板与打印使用隔离接收器。存储联调用本机 S3 示例。未使用客户图纸、真实云存储或打印机。连接卡验证运行于隐藏窗口，验证夹具模拟“窗口可见”前置条件，点击只投递给该进程内的独立审批视图。已验证拒绝后同 ID 重试、设置原子性、人工撤销后的修订冲突、切图撤权、静音与恢复。人工对话与背景任务的权限范围保持一致。

## 操作索引

「待对照」的操作已有 MCP 代表调用，尚未完成同条件的人工结果比对。一部分读取接口只面向宿主。页面元素展开收起、输入框打字、焦点变化和系统菜单项不独立计入分母。

| ID | 人工入口或用途 | 范围 | 额外审核 | UI 对照 | 参数 |
|---|---|---|---|---|---|
| `operations.list` | 客户端发现命令 | 应用 · read | — | 待对照 | — |
| `session.state` | 文件名、版本、选区与布局 | 应用 · read | — | 已对照 | — |
| `workspace.list` | 工作区、MinIO 或缓存列表 | 应用 · read | — | 待对照 | `source?:workspace\|minio\|cache, offset?, limit?` |
| `document.open` | 点选列表图纸或内置示例 | 应用 · view | — | 待对照 | `ref` |
| `document.new` | 工作台新建图纸 | 应用 · view | — | 待对照 | — |
| `document.choose` | 打开文件、拖入图纸 | 应用 · view | 单次 | 待对照 | — |
| `navigation.home` | 左上角应用图标 | 应用 · view | — | 已对照 | — |
| `navigation.resume` | 继续工作、当前图纸 | 应用 · view | — | 已对照 | — |
| `settings.read` | 设置与状态栏 | 应用 · read | — | 已对照 | — |
| `settings.update` | 语言、内存、捕捉、网格、动效 | 应用 · edit | 保存选项 | 已对照 | `language?:zh\|en, defense?:boolean, saveToWorkspace?:boolean, motion?:boolean, snap?:boolean, ortho?:boolean, polar?:boolean, grid?:boolean` |
| `workspace.history` | 工作区历史、最近访问 | 应用 · read | — | 待对照 | `source:workspace\|minio` |
| `workspace.switch` | 切换目录、选择文件夹 | 应用 · edit | 单次 | 待对照 | `ref?:default\|folder reference` |
| `minio.open` | 打开已授权对象 | 应用 · view | — | 待对照 | `ref` |
| `minio.history.remove` | 清理最近访问 | 应用 · edit | 单次 | 待对照 | `ref or all:true` |
| `minio.connection` | 测试或重置存储连接 | 应用 · edit | 单次 | 待对照 | `action:test\|reset` |
| `ui.show` | 缓存、图形设备、文件来源、关于 | 应用 · view | — | 已对照 | `target:cache\|gpu\|about\|workspace\|local\|minio\|none` |
| `workspace.refresh` | 刷新图纸列表 | 应用 · view | — | 待对照 | `source?:workspace\|minio` |
| `workspace.configure` | 打开目录设置或连接设置 | 应用 · edit | 单次 | 待对照 | `source:workspace\|minio` |
| `cache.list` | 缓存列表 | 应用 · read | — | 待对照 | — |
| `cache.export` | 下载预览包 | 应用 · edit | 单次 | 待对照 | `fingerprint` |
| `cache.remove` | 删除预览或清空 | 应用 · edit | 单次 | 待对照 | `fingerprint or all:true` |
| `system.metrics` | 资源监控与图形硬件状态 | 应用 · read | — | 待对照 | — |
| `history.list` | 搜索与筛选活动日志 | 应用 · read | — | 已对照 | `operation?,actor?,source?,documentId?,result?,after?,before?,offset?,limit?` |
| `ui.capture` | 客户端请求当前可见区域的截图 | 应用 · read | — | 待对照 | `target?:canvas\|toolbar\|review\|history\|properties, rect?:{x,y,width,height}` |
| `job.cancel` | 取消运行中的任务 | 应用 · view | — | 待对照 | `requestId?` |
| `document.share` | 复制原图链接 | 图纸 · view | 单次 | 待对照 | — |
| `document.reload` | 重新解析原图 | 图纸 · view | 单次 | 待对照 | — |
| `document.save` | 保存本机草稿 | 图纸 · edit | — | 已对照 | — |
| `document.saveAs` | 另存 DWG、DXF、工程、复核与日志 | 图纸 · edit | 单次 | 待对照 | `format:dwg\|dxf\|project\|review\|log` |
| `document.restore` | 文件菜单中的草稿列表 | 图纸 · edit | 单次 | 已对照 | `id? (defaults to most recent)` |
| `document.import` | 导入工程或问题 | 图纸 · edit | 单次 | 待对照 | — |
| `document.print` | 打印当前视图 | 图纸 · view | 单次 | 待对照 | — |
| `viewport.fit` | 显示全图 | 图纸 · view | — | 已对照 | — |
| `viewport.setBounds` | 框选缩放 | 图纸 · view | — | 待对照 | `bounds:[xmin,ymin,xmax,ymax], margin?` |
| `viewport.navigate` | 平移与滚轮缩放 | 图纸 · view | — | 待对照 | `dx?,dy? (model units), factor?` |
| `viewport.orientation` | 二维、三维、视角和投影 | 图纸 · view | — | 已对照 | `mode?:2d\|3d, preset?:top\|bottom\|left\|right\|front\|back\|iso-ne\|iso-nw\|iso-se\|iso-sw, projection?:orthographic\|perspective, roll?` |
| `layout.set` | 模型与布局切换 | 图纸 · view | — | 已对照 | `name` |
| `panel.set` | 右栏、专注、台账、状态筛选与面板宽度 | 图纸 · view | — | 已对照 | `panel?:review\|layers\|properties\|history\|commands\|batch\|none, variant?:A\|B\|C, width?, reviewFilter?:pending\|rejected\|confirmed`，空串取消筛选 |
| `tool.set` | 工具栏及绘制工具 | 图纸 · view | — | 已对照 | `tool, props?, points?`，绘制、move、copy 与预选修改工具需 edit 权限 |
| `tool.point` | 落点、输入坐标 | 图纸 · view | — | 已对照 | `point:{x,y,z?} or relative expression` |
| `tool.cancel` | 退出工具 | 图纸 · view | — | 已对照 | — |
| `tool.finish` | 完成绘制或按基点和目标点移动、复制 | 图纸 · edit | — | 已对照 | — |
| `selection.set` | 单选、清空、框选与加选 | 图纸 · view | — | 已对照 | `ids? or bounds?, mode?:replace\|add\|toggle, crossing?` |
| `entity.query` | 属性面板中的图元坐标 | 图纸 · read | — | 已对照 | `ids?,layer?,type?,text?,bounds?,offset?,limit?` |
| `entity.measure` | 属性面板中的长度和面积 | 图纸 · read | — | 已对照 | `ids?` |
| `layer.list` | 图层列表 | 图纸 · read | — | 已对照 | — |
| `layer.set` | 图层创建、切换与属性 | 图纸 · edit | — | 已对照 | `name, active?, visible?, locked?, frozen?, color?, lineType?, lineWeight?` |
| `draw.create` | 绘制菜单与命令行 | 图纸 · edit | — | 已对照 | `type:point\|line\|polyline\|rectangle\|circle\|arc\|ellipse\|spline\|hatch\|text\|leader\|dimension\|insert\|solid\|face,points:[{x,y,z?}],layer?,closed?,radius?,color?,text?,height?,block?,attributes?,rotation?,scale?,pattern?` |
| `edit.move` | 移动 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), dx, dy, dz? (relative WCS displacement)` |
| `edit.copy` | 复制 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), dx, dy, dz? (relative WCS displacement)` |
| `edit.rotate` | 旋转 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), angle (degrees), base?:Point, axis?:x\|y\|z\|Point (direction, default z)` |
| `edit.scale` | 缩放 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), factor>0, base?:Point (uniform XYZ)` |
| `edit.mirror` | 镜像 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), a:Point, b:Point (axis), copy?:boolean (default false)` |
| `edit.array` | 矩形阵列 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), rows, cols, dx, dy, levels?, dz? (counts include the original)` |
| `edit.polarArray` | 环形阵列 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), center:Point, count, angle? (degrees, default 360), rotate?:boolean (default true)` |
| `edit.offset` | 偏移 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), distance (positive left of path or outward on conics). Ellipse/spline require segments>=8 for a polyline approximation` |
| `edit.grip` | 夹点 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), index (zero-based vertex, then segment midpoints; circle 0 center, 1-4 radius; arc 3 center; ellipse 0 center, 1-4 axes), point:Point (absolute WCS)` |
| `edit.properties` | 修改图元属性 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), layer?, color?, lineType?, lineWeight?, text?, height?, radius?, rotation?, scale?, pattern?, attributes?` |
| `edit.trim` | 修剪 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), line/polyline/arc/circle then boundary, end?:0\|1 (default 1) or point?:Point on the part to discard (required for closed shapes)` |
| `edit.extend` | 延伸 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), open line/polyline/arc then boundary, end?:0\|1 (default 1) or point?:Point near the end to extend` |
| `edit.break` | 打断 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), line/polyline/arc/circle, point:Point, point2?:Point (required for closed shapes, remove the forward interval)` |
| `edit.join` | 合并 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), connected lines or open polylines, no parameters` |
| `edit.fillet` | 圆角 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), two coplanar lines, radius (zero joins the corner)` |
| `edit.chamfer` | 倒角 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), two coplanar lines, distance, distance2?` |
| `edit.explode` | 分解 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), polylines to individual lines` |
| `edit.reverse` | 反转 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), line, polyline, arc or spline` |
| `edit.close` | 闭合 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), open polyline with at least three vertices` |
| `edit.extrude` | 拉伸生成面 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), closed planar polyline, height (signed Z), keep?:boolean (default true). Returns 3D faces, not a solid` |
| `edit.delete` | 删除 | 图纸 · edit | — | 已对照 | `ids? (defaults to selection), no parameters` |
| `transaction.apply` | 批量编辑的预览和应用 | 图纸 · edit | — | 已对照 | `steps:[{operation,args}], preview?:boolean` |
| `history.undo` | 撤销 | 图纸 · edit | — | 已对照 | — |
| `history.redo` | 重做 | 图纸 · edit | — | 已对照 | — |
| `history.focus` | 从操作记录定位 | 图纸 · view | — | 已对照 | `id` |
| `review.list` | 问题列表 | 图纸 · read | — | 已对照 | `id?,status?,layout?,offset?,limit?` |
| `review.create` | 框选提报 | 图纸 · edit | — | 待对照 | `title,note?,bounds` |
| `review.focus` | 定位问题 | 图纸 · view | — | 已对照 | `id` |
| `review.update` | 确认、退回与重新提交 | 图纸 · edit | 单次 | 已对照 | `id,status:pending\|confirmed\|rejected,comment?` |

## 扩展与复核

每次增加业务操作，先给出可见入口、授权范围、输入、前置条件、实际结果、副作用和失败行为。沿用同一应用服务，保留只读与写入的边界。验收时至少包含一组人工与 MCP 的同条件输入、失败不改状态、需要时的撤销或补偿。新增操作从待对照开始，不能单靠注册名计入通过项。

后续先补齐原图切换、工作区与存储、复核提报、图形视口和输出链路的对照，再覆盖不同客户端和实际企业部署。只有形成独立的业务动作清单，并对每条可授权动作验证相同输入、输出、错误和权限，才能评价整个产品的原生操控覆盖率。
