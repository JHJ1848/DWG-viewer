# [硬件加速] WebGL渲染管线 & 协作式分批构建

> **模块 Key**：`06_hardware_acceleration`
> **关联主记忆**：[docs/MEMORY.md](../MEMORY.md) | **全局配置**：[docs/CONFIG.md](../CONFIG.md)

---

## 一、专题职责边界（包含项 vs 排除项）

- **包含项（本专题唯一负责）**：
  1. **GPU 硬件分级探测 (`src/utils/webglCompatibility.ts`)**：
     - 通过 `WEBGL_debug_renderer_info` 探测底层显卡渲染器与供应商，自动识别独立显卡（`dedicated`，如 NVIDIA RTX/GTX、AMD Radeon RX、Apple M 系列）、核心显卡（`integrated`，如 Intel Iris/UHD、Adreno、Mali）与软件光栅化（`software`，如 SwiftShader、Microsoft Basic Render），并读取 `MAX_TEXTURE_SIZE`；
  2. **WebGL 上下文丢失捕获与自动自愈 (`attachWebglContextRecovery`)**：
     - 监听 Canvas 的 `webglcontextlost`（调用 `event.preventDefault()` 阻止不可逆销毁）与 `webglcontextrestored` 事件，上下文恢复后自动触发 `AcApDocManager.instance.regen()` 重建帧缓冲与着色器状态；
  3. **协作式分片渐进构建 (`progressiveRendering` + `cooperativeYield` + `calculateAdaptiveChunkSize`)**：
     - 根据总图元数量、设备类型与防御模式，动态计算每批次转换图元数（`minimumChunkSize: 600 ~ 1500`），在批次间隙通过 `requestAnimationFrame` / `setTimeout` 让出主线程，既保持 UI 进度条 60fps 流畅动画，又允许浏览器执行增量 GC 回收临时几何对象；
  4. **Three.js 批次几何合并（Batching）与 8x 各向异性纹理过滤**：
     - 复用材质与合并同类线条/文字几何体以降低 DrawCall，并对内嵌光栅与 OLE 纹理开启 `anisotropy = Math.min(8, maxAnisotropy)`，消除斜视或缩放时的锯齿模糊。
- **排除项（严禁混入本专题）**：
  - 移动端 CSS 安全区与页面响应式 DOM 排版（归属 `04_mobile_adaptation`）；
  - DWG 二进制解析与 Gzip 压缩存储（归属 `02_dwg_parser` 与 `05_gzip_cache`）。

---

## 二、核心代码切面与实现机制

| 源码路径 | 核心函数 / 切面 | 关键逻辑说明 |
| :--- | :--- | :--- |
| `src/utils/webglCompatibility.ts` | `detectGpuHardware` / `attachWebglContextRecovery` | 探测 WebGL2/WebGL1 能力、GPU 分级（独显/核显/软光栅）并绑定上下文丢失自愈回调 |
| `src/core/dwgViewerEngine.ts` | `calculateAdaptiveChunkSize` / `openDocument` 参数 | 按图元规模与硬件等级动态调整分片大小（600~1500），启用 `progressiveRendering` 与 `cooperativeYield` |
| `scripts/patch-ole-rasterizer.cjs` | `texture.anisotropy = 8` | 为 Three.js 纹理采样注入 8x 各向异性过滤与 `LinearMipmapLinearFilter` |

---

## 三、后续独立演进与优化方向

1. **基于帧率反馈的自适应分片调速**：实时监测批次构建期间的帧间隔（Frame Time），若单帧超过 `24ms` 自动下调下一批 `chunkSize`，若低于 `8ms` 则上调以加速构建；
2. **WebGPU 实验性后端预研**：跟进 Three.js WebGPURenderer 在超大规模 2D 线段实例化绘制上的吞吐提升。

## 功能与场景索引

<!-- project-memory:features:start -->
<!-- project-memory:features:end -->

## 专题变更索引

<!-- project-memory:changes:start -->
- [GPU独显/核显分级探测、WebGL上下文自愈与协作式分片渐进构建](../change/06_hardware_acceleration/2026-10-26_WebGL渲染管线与协作式分批构建.md) - 支持 GPU 硬件等级识别、webglcontextlost 自动恢复重绘、8x 各向异性过滤以及 600~1500 动态分片协作式场景构建。
<!-- project-memory:changes:end -->
