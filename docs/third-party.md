# DWG-viewer 第三方组件

下表列出桌面版和 Web 查看器的主要组件。各组件保留自己的版权与许可。仓库尚未声明项目整体的许可证。

| 组件 | 用途 | 许可与来源 |
| --- | --- | --- |
| @mlightcad/libredwg-web 0.8.1 | DWG 解码与 WebAssembly 绑定 | GPL-3.0 · [项目源码](https://github.com/mlightcad/libredwg-web) · [发行包](https://www.npmjs.com/package/@mlightcad/libredwg-web/v/0.8.1) |
| @mlightcad/libredwg-converter 3.15.13 | DWG 模型转换 | GPL-3.0 · [项目源码](https://github.com/mlightcad/realdwg-web) · [发行包](https://www.npmjs.com/package/@mlightcad/libredwg-converter/v/3.15.13) |
| MLightCAD | 数据模型、视口、文字与绘制 | MIT · [cad-viewer](https://github.com/mlightcad/cad-viewer) · [mtext-renderer](https://github.com/mlightcad/mtext-renderer) |
| ACadSharp 3.8.67 | 读取源图纸和生成 DWG、DXF 副本 | MIT · [源码](https://github.com/DomCR/ACadSharp) · [许可](https://github.com/JHJ1848/DWG-viewer/blob/v0.0.2/tools/cad-io/ACadSharp.LICENSE.txt) |
| .NET 10 | 本机副本写入工具运行时 | [dotnet/runtime](https://github.com/dotnet/runtime) |
| Electron、Chromium | Windows 窗口与浏览器内核 | [electron/electron](https://github.com/electron/electron) · [Chromium](https://www.chromium.org/) |
| React、Three.js、Lucide | 界面、图形渲染与图标 | [React](https://github.com/facebook/react) · [Three.js](https://github.com/mrdoob/three.js) · [Lucide](https://github.com/lucide-icons/lucide) |

Windows 安装目录内的 `resources/licenses/GPL-3.0.txt` 提供 GPL 第三版文本。`resources/cad-io` 中附有 ACadSharp 和 .NET 的许可与第三方告知。Electron、Chromium 的声明见安装目录中的 `LICENSE.electron.txt` 和 `LICENSES.chromium.html`。

[本版本源代码、补丁和构建说明](https://github.com/JHJ1848/DWG-viewer/tree/v0.0.2)包含前端与后端代码、桌面入口、写入工具、依赖锁文件以及构建脚本。JavaScript 依赖版本以 `package-lock.json` 为准，写入器依赖见 `tools/cad-io/packages.lock.json`。
