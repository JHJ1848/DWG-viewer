# 任务变更记录: task_mobile_id_and_cadlight_cleanup

## 任务元数据
- **任务标识**: `task_mobile_id_and_cadlight_cleanup`
- **任务模式**: `[WORK]`
- **专题标识**: `08_mobile_release`
- **完成时间**: 2026-10-26
- **交付结论**: 彻底消除移动端容器与 Android 工程中的历史旧称 `cadlight`，统一包名标识为 `com.dwgviewer.app`

---

## 1. 核心改动概览
1. **统一 AppId 规范**:
   - `capacitor.config.json`: 将 `appId` 从 `"com.cadlight.dwgviewer"` 更新为标准标识 `"com.dwgviewer.app"`；
2. **Android Gradle 构建配置同步**:
   - `android/app/build.gradle`: 将 `namespace` 与 `defaultConfig.applicationId` 同步更新为 `"com.dwgviewer.app"`；
3. **Android 字符资源与 Scheme 更新**:
   - `android/app/src/main/res/values/strings.xml`: 将 `package_name` 与 `custom_url_scheme` 统一更新为 `"com.dwgviewer.app"`；
4. **MainActivity 包路径重构**:
   - 新建 `android/app/src/main/java/com/dwgviewer/app/MainActivity.java` 并声明 `package com.dwgviewer.app;`；
   - 物理清理旧包名目录 `android/app/src/main/java/com/cadlight`；
5. **Capacitor 容器同步**:
   - 执行 `npm run cap:sync` 将配置全量同步至 `android/app/src/main/assets/capacitor.config.json`；
6. **受控记忆更新**:
   - 同步更新 `docs/memory/08_mobile_release.md` 中的 App 标识符与配置标准。

---

## 2. 门禁验证证据
- **TypeScript 语法检查**: `npx tsc --noEmit` -> 0 错误；
- **单元测试套件**: `npm test` -> 19 项单元测试 100% 全部通过 (pass 19, fail 0, duration: 1.61s)；
- **容器与原生同步**: `npm run cap:sync` -> 0 报错，耗时 0.166s 同步完成；
- **原生项目残留检查**: 经正则检索，`android/` 原生工程源码中已 0 处残留 `cadlight`。
