# OmniFocus-MCP v2 项目启动门禁

| 项目 | 内容 |
|---|---|
| 阶段 | Phase 0 — Project Readiness |
| 首次建立 | 2026-08-07 |
| 最后更新 | 2026-08-09 |
| 状态 | Preflight Complete；Persistent Priority Contract Frozen；Implementation Not Authorized |
| 性质 | 当前 v2 重构的项目治理，不是长期产品需求 |

## 1. 文档目的

本文回答：

> 当前是否已经具备开始 OmniFocus-MCP v2 重构准备工作的条件，以及什么事件允许项目从等待状态继续推进？

它不回答产品最终必须提供什么。长期产品需求见 [PRODUCT_REQUIREMENTS_BASELINE.md](./PRODUCT_REQUIREMENTS_BASELINE.md)。

本门禁状态本身不授权：

- 开始代码重构、创建脚手架或新建实现；
- 修改当前生产 Tool surface、Profile、Tunnel 或运行时配置；
- 对真实 OmniFocus 执行 mutation；
- 跳过 Read Specialty Contract、Engineering Baseline、Acceptance Matrix、Readiness Review 或代码实施计划评审。

## 2. 当前门禁状态

用户已于 2026-08-09 明确确认：

1. 当前 OmniFocus Tag 已完成大幅度精简；
2. 整体 OmniFocus 维护已经完成；
3. 已建立 Persistent Priority 候选 Tag：`P1`、`P2`、`P3`。

因此，原“等待用户完成维护”的硬门禁已经满足。用户随后于 2026-08-09 明确授权执行本门禁的只读 preflight 和 Persistent Priority Tag Contract 冻结。

当前状态为：

> **Project Entry preflight 已完成；Persistent Priority Tag Contract V1.0 已冻结；代码实施仍未授权。**

维护后的 fresh read 已取得 `Priority`、`P1`、`P2`、`P3` 的 exact canonical identities、完整层级、Active 状态和原生互斥事实。正式绑定与语义见 [Persistent Priority Tag Contract V1.0](./contracts/PERSISTENT_PRIORITY_TAG_CONTRACT.md)。

## 3. 已完成的只读 preflight

本轮已完成：

1. 重新只读获取维护后的 Tag facts 和 canonical identities；
2. 核对 `P1`、`P2`、`P3` 的 exact path、层级、有效状态和预期互斥关系；
3. 记录任何仍未知、歧义或不稳定的事实；
4. 冻结 Persistent Priority Tag contract，包括名称、层级、等级定义、canonical identities 和互斥规则；
5. 确认这些 Tag 由用户在 OmniFocus 中维护，MCP 未执行自动创建、清理或迁移。

结果证实 `Priority` 是 Active root Tag，其直接子项恰好为 Active 的 `P1`、`P2`、`P3`，且 `childrenAreMutuallyExclusive=true`；三个子项均属于同一个互斥组。完整证据和 drift 规则已冻结在独立契约中。

preflight 通过只证明相关事实足以进入后续 readiness 工作，不等于 Read Walking Skeleton 已经 `Implementation Ready`，也不等于代码实施获得授权。

## 4. Tag 维护责任与边界

Tag 维护由用户在 OmniFocus 中完成，不属于 MCP mutation 范围。

MCP 不得代替用户：

- 创建 Priority Tag；
- 合并、移动或重命名现有 Tag；
- 删除、停用或恢复 Tag；
- 批量修改已有 Task 的 Tag；
- 根据 AI 建议自动重构 Tag 体系。

用户可借助只读事实和 AI 建议进行人工整理，但建议不构成任何写入授权。

## 5. preflight 完成后的当前边界

当前可以继续：

- 维护已经冻结的需求、架构与规划文档；
- 只读仓库审计和项目管控；
- 维护 Persistent Priority Tag Contract 及项目管控记录；
- 修正文档导航、状态和非实现性说明。

在用户给出下一项明确范围前，不得自动开始：

- Read Specialty Contract、Engineering Baseline 或 Acceptance Matrix 的正式实施准备工作；
- v2 代码、测试、脚手架、package、tsconfig 或目录结构实现；
- 以未经 fresh read 的 Tag facts 冻结 exact canonical identity 或 exclusivity contract；
- 修改生产 Tool registration、capability gates、Tunnel、LaunchAgent 或部署配置；
- 真实 OmniFocus Canary、任何 mutation 或自动 Tag 维护；
- 把当前偶然实现行为固化为 v2 契约。

## 6. 状态与证据语义

当前已具备：

- 用户对 Tag 大幅精简和整体 OmniFocus 维护的明确完成确认；
- 用户对已创建 `P1`、`P2`、`P3` 的明确声明；
- 维护完成后重新读取的 Tag facts 和 canonical identities；
- 已接受的 Persistent Priority Tag contract；
- 对查询范围、唯一命中、层级、状态、互斥事实和无截断结果的证据记录。

当前仍未具备：

- Read Specialty Contract、Engineering Baseline 或 Acceptance Matrix；
- `Implementation Readiness Review = Ready` 结论；
- 逐文件代码实施计划及其明确授权；
- 任何 v2 Implementation Acceptance Evidence。

必须保持：

```text
Maintenance Confirmed
→ Canonical Facts Verified
→ Persistent Priority Contract Frozen
≠ Implementation Ready
≠ Implementation Authorized
```

## 7. 后续控制顺序

Project Entry preflight 已完成。后续仍需按顺序：

1. 由用户明确授权下一项设计范围；
2. 以已冻结的 Product Requirements Baseline V1.0、[Top-Level Architecture Baseline V1.0](./TOP_LEVEL_ARCHITECTURE.md) 和 Persistent Priority Tag Contract V1.0 为正式输入；
3. 完成并冻结 Read Specialty Contract、Engineering Baseline 和 Acceptance Matrix；
4. 完成 Implementation Readiness Review；
5. 仅在结论为 `Ready` 后，编写并单独评审逐文件、逐测试、逐 commit 的代码实施计划；
6. 获得用户对该实施计划的明确授权后，才开始代码工作。

因此：

> Project Entry preflight 已通过，但这不等于 P2 实施授权；Readiness `Ready` 也不等于代码已获授权。

## 8. 长期产品需求与当前项目门禁的判断规则

- 如果一条要求在三年后重写 MCP 时仍然成立，它大概率属于 Product Requirements；
- 如果一条要求只是为了当前重构能够在稳定事实基础上开始，它属于 Project Entry Criteria。

例如：

- “AI recommendation 不得自动成为 mutation”是长期产品原则；
- “当前 OmniFocus Tag 必须先整理完成”是本轮项目启动门禁的历史准备条件；
- “Project Entry preflight 已完成，但下一项设计范围仍需用户明确授权”是当前项目的继续推进控制。

因此：

> Product Requirements 描述最终必须做成什么；Project Entry Criteria 描述当前什么时候有资格开始推进，以及什么事件允许项目离开等待状态。
