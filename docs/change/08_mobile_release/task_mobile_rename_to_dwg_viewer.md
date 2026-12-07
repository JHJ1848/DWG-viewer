# 任务变更记录: task_mobile_rename_to_dwg_viewer

## 任务元数据
- **任务标识**: `task_mobile_rename_to_dwg_viewer`
- **任务模式**: `[WORK]`
- **专题标识**: `08_mobile_release`
- **完成时间**: 2026-10-26
- **交付结论**: 成功将移动端应用名称统一为 `DWG-viewer`

---

## 1. 核心改动概览
1. **统一 App 名称配置**:
   - `capacitor.config.json`: 将 `appName` 从 `"CADLight DWG 预览器"` 更新为 `"DWG-viewer"`；
2. **Android 原生字符资源同步**:
   - `android/app/src/main/res/values/strings.xml`: 将 `app_name` 与 `title_activity_main` 统一更新为 `"DWG-viewer"`；
3. **Capacitor 容器同步**:
   - 运行 `npm run cap:sync`，自动将新配置同步至 Android 原生 assets 目录；
4. **受控记忆更新**:
   - `docs/memory/08_mobile_release.md` 更新 App 名称规范为 `DWG-viewer`。

---

## 2. 门禁验证证据
- **TypeScript 语法检查**: `npx tsc --noEmit` -> 0 错误；
- **单元测试套件**: `npm test` -> 19 项单元测试 100% 全部通过 (pass 19, fail 0, duration: 1.54s)；
- **Capacitor 容器同步**: `npm run cap:sync` -> 0 报错，耗时 0.196s 同步完成。
