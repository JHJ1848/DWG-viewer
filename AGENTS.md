# 项目智能体(Agent)规则

## 界面文案

遵循[共享 UI 规范](C:/Users/48631/.agents/AGENTS.md#56-ui-界面与交互文案面向最终用户与产品化交付)。页面和悬浮提示只描述用户需要了解的功能或指标，禁止照搬提示词、需求原文或内部实现参数。

## 工作流与技能调用

在没有用户明确指示的情况下，不要自主调用 `/using-superpowers`、`/to-spec` 等重型工作流或规范生成类技能，避免徒增流程复杂度；仅在用户明确点名或要求时再启用。

## 项目记忆


<!-- project-memory:index:start -->
memory_file: docs/MEMORY.md
memory_runtime: project-memory/
<!-- project-memory:index:end -->
