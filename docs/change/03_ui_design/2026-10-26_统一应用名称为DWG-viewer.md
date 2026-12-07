# 统一应用展示名称为 DWG-viewer 变更记录

## 一、变更背景与目标
- **任务编号**：`task_ui_rename_to_dwg_viewer` (Level 1)
- **背景**：此前项目中存在历史残留旧命名 `CADLight DWG`（包括浏览器标签页标题、OpenGraph meta 元信息以及工作台卡片主标题），与当前项目根名称 `DWG-viewer` 不一致。
- **目标**：
  1. 将应用静态与动态展示名称统一为项目名称 `DWG-viewer`；
  2. 浏览器标签页 `<title>` 与 `<meta property="og:title">` 改为 `DWG-viewer`；
  3. Web 首页工作台主卡片标题统一改为 `DWG-viewer 工程图纸工作台`；
  4. 建立图纸打开动态联动机制：在图纸加载时协同更新标签页为 `${fileName} - DWG-viewer`，在首页或未加载图纸时恢复为 `DWG-viewer`。

---

## 二、代码改动清单（严格遵循 Allowlist）

| 文件路径 | 改动类型 | 详细修改说明 |
| :--- | :--- | :--- |
| `index.html` | 规范化替换 | 将 `<title>` 与 `<meta property="og:title">` 中的 `CADLight DWG 轻量在线预览器` 统一变更为 `DWG-viewer`；精简并统一 og:description 描述 |
| `src/App.tsx` | 动态协同 + 标题更名 | 1. 约 1169 行新增 `useEffect` 动态监听 `viewMode` 与 `loadedMeta.fileName`，动态更新 `document.title`（查看图纸时显示 `${fileName} - DWG-viewer`，首页模式恢复 `DWG-viewer`）；<br>2. 约 2365 行将首页工作台卡片主标题 `CADLight DWG 工程图纸工作台` 替换为 `DWG-viewer 工程图纸工作台` |

---

## 三、门禁与自测证据

1. **类型检查**：
   - 命令：`npx tsc --noEmit`
   - 结果：通过（Exit Code 0，无类型报错）。
2. **单元测试**：
   - 命令：`npm test`
   - 结果：全部通过（19 pass, 0 fail, 0 cancelled）。
3. **打包构建**：
   - 命令：`npm run build`
   - 结果：构建成功，生成 `dist/index.html` 与 bundle 资源文件。
