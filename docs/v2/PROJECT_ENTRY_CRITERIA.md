# OmniFocus-MCP v2 项目启动门禁

| 项目 | 内容 |
|---|---|
| 阶段 | Phase 0 — Project Readiness |
| 日期 | 2026-08-07 |
| 状态 | 生效中的实施硬门禁 |
| 性质 | 当前 v2 重构的项目治理，不是长期产品需求 |

## 1. 文档目的

本文回答：

> 当前是否已经具备开始 OmniFocus-MCP v2 重构实施的条件？

它不回答产品最终必须提供什么。长期产品需求见 [PRODUCT_REQUIREMENTS_BASELINE.md](./PRODUCT_REQUIREMENTS_BASELINE.md)。

本门禁本身不授权：

- 编写 v2 实施计划；
- 开始代码重构或新建实现；
- 修改当前生产 Tool surface、Profile、Tunnel 或运行时配置；
- 对真实 OmniFocus 执行 mutation。

## 2. 启动门禁

进入 v2 实施规划和代码重构前，必须依次满足：

1. 用户对当前 OmniFocus Tag 进行一次大幅度精简；
2. 用户完成整体 OmniFocus 维护，使项目、任务和分类状态足以作为新架构的稳定事实基础；
3. 用户明确确认“Tag 精简和 OmniFocus 维护已完成”；
4. 在上述确认之后，重新只读获取维护后的 Tag 事实和 canonical identities；
5. 用户与项目共同冻结 Persistent Priority 所使用 Tag 的名称、层级、等级定义和互斥规则。

五项全部满足前，本门禁保持关闭。

## 3. Tag 维护责任与边界

Tag 维护由用户在 OmniFocus 中完成，不属于 MCP mutation 范围。

MCP 不得代替用户：

- 创建 Priority Tag；
- 合并、移动或重命名现有 Tag；
- 删除、停用或恢复 Tag；
- 批量修改已有 Task 的 Tag；
- 根据 AI 建议自动重构 Tag 体系。

用户可借助只读事实和 AI 建议进行人工整理，但建议不构成任何写入授权。

## 4. 门禁关闭期间允许的工作

在用户明确确认维护完成前，可以继续：

- 生态与技术研究；
- 用户需求澄清和基线评审；
- Product Principles 与 Quality Requirements 评审；
- 架构方向、依赖规则和契约设计；
- 只读仓库审计与文档工作；
- 识别需要在维护完成后重新读取或冻结的事实。

## 5. 门禁关闭期间禁止的工作

在用户明确确认维护完成前，不开始：

- v2 代码、脚手架或目录结构实现；
- 以现有未整理 Tag 集合为基础冻结 public Schema；
- 冻结 Priority Tag 的 exact path、canonical ID 或 exclusivity contract；
- 修改生产 Tool registration 或 capability gates；
- 真实 OmniFocus canary、生产 flag、LaunchAgent、Tunnel 或部署变更；
- 自动执行任何 Tag 清理或已有任务重构；
- 把当前偶然实现行为固化为 v2 契约。

## 6. 门禁完成证据

门禁可以开启时，应同时具备以下证据：

- 用户在当前或可追溯的项目记录中明确确认维护完成；
- 维护完成后重新读取的 Tag 事实，而不是维护前的缓存、旧对话或旧 canonical IDs；
- 已接受的 Priority Tag contract，包括名称、层级、等级含义和互斥规则；
- 对任何仍未知、歧义或不稳定 Tag 事实的明确记录；
- 确认未通过 MCP 自动执行 Tag 创建、清理或迁移。

若任一证据缺失，应保持 fail-closed：继续研究和设计，但不进入实现。

## 7. 门禁开启后的下一步

门禁开启不等于自动开始实施。开启后仍需按顺序：

1. 重新核对并冻结相关事实与契约；
2. 以已冻结的 Product Requirements Baseline V1.0 作为正式输入；
3. 以已冻结的 [Top-Level Architecture Baseline V1.0](./TOP_LEVEL_ARCHITECTURE.md) 作为架构边界，补齐或更新依赖维护后事实的专项设计；
4. 单独评审 v2 实施计划、迁移策略与验收边界；
5. 获得明确实施授权后，才开始代码工作。

## 8. 长期产品需求与当前项目门禁的判断规则

- 如果一条要求在三年后重写 MCP 时仍然成立，它大概率属于 Product Requirements；
- 如果一条要求只是为了当前重构能够在稳定事实基础上开始，它属于 Project Entry Criteria。

例如：

- “AI recommendation 不得自动成为 mutation”是长期产品原则；
- “当前 OmniFocus Tag 必须先整理完成”是本轮项目启动门禁。

因此：

> Product Requirements 描述最终必须做成什么；Project Entry Criteria 描述当前什么时候有资格开始做。
