# 任务变更记录: task_capacitor_mobile_release_setup

## 任务元数据
- **任务标识**: `task_capacitor_mobile_release_setup`
- **任务模式**: `[WORK]`
- **专题标识**: `08_mobile_release`
- **完成时间**: 2026-10-26
- **交付结论**: 成功接入 Capacitor 跨平台容器并导出原生 Android 工程骨架

---

## 1. 核心改动概览
1. **Capacitor 核心依赖与快捷脚本**:
   - `package.json` 引入 `@capacitor/core`、`@capacitor/android` 与 `@capacitor/cli`；
   - 增加快捷命令：`cap:sync` (`npx cap sync`)、`cap:android` (`npx cap open android`)、`cap:build` (`npm run build && npx cap sync`)；
2. **轻量化原生配置 (`capacitor.config.json`)**:
   - 采用纯 JSON 配置方案，消除动态加载 TypeScript 7.x 编译器的兼容性冲突；
   - 配置 `appId: "com.cadlight.dwgviewer"`、`appName: "CADLight DWG 预览器"`、`webDir: "dist"`、`server.androidScheme: "https"`；
3. **Android 原生工程导出**:
   - 执行 `npx cap add android` 生成完整 `android/` 原生工程；
   - 执行 `npm run build && npx cap sync` 成功将前端 Vite 产物注入 `android/app/src/main/assets/public`；
4. **仓库安全防护**:
   - `.gitignore` 补充 Android 构建临时目录忽略（`.gradle/`、`android/app/build/`、`android/local.properties` 等）。

---

## 2. 门禁验证证据
- **TypeScript 语法检查**: `npx tsc --noEmit` -> 0 错误
- **单元测试套件**: `npm test` -> 19 项单元测试 100% 全部通过 (pass 19, fail 0, duration: 1.34s)
- **Capacitor 同步验证**: `npx cap sync` -> 同步耗时 0.138s，Web 资产与插件配置同步成功
