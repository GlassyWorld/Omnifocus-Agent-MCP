# OmniFocus-MCP v2 Project Control Status

## Current Phase

**Phase 0 — Project Entry Preflight Complete / Awaiting Next Scoped Instruction**

Product Requirements Baseline V1.0、Top-Level Architecture Baseline V1.0、Read Walking Skeleton Implementation Readiness Plan V1.0 与 V2 Project Roadmap V1.0 已冻结。用户已确认完成 Tag 精简和整体 OmniFocus 维护；维护后的 Priority facts 已通过真实只读查询核对，Persistent Priority Tag Contract V1.0 已冻结。Project Entry preflight 已完成，但代码实施仍未授权。

## Current Objective

维护已冻结基线、Persistent Priority Tag Contract 和项目管控证据，向用户汇报 preflight 结果，并等待下一项明确范围。若后续授权 Read 设计，则按 Read Walking Skeleton Readiness Plan 从 WP-01/WP-02 开始；本轮不自动推进。

## Baselines / Gates

| Item | Status | Evidence |
|---|---|---|
| Product Requirements Baseline V1.0 | Frozen / Versioned | [PRODUCT_REQUIREMENTS_BASELINE.md](../v2/PRODUCT_REQUIREMENTS_BASELINE.md) 第 10 节；Git `65e7bd6` |
| Top-Level Architecture Baseline V1.0 | Frozen / Versioned | [TOP_LEVEL_ARCHITECTURE.md](../v2/TOP_LEVEL_ARCHITECTURE.md) 第 11 节；Git `319c756` |
| System Architecture Source of Extraction V0.1 | Frozen / Versioned Reference | [SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md](../v2/SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md) 第 0 节；Git `29157b5` |
| Read Walking Skeleton Implementation Readiness Plan V1.0 | Frozen / Versioned | [READ_WALKING_SKELETON_IMPLEMENTATION_READINESS_PLAN.md](../v2/plans/READ_WALKING_SKELETON_IMPLEMENTATION_READINESS_PLAN.md) 第 11 节；baseline Git `af830af`，state sync Git `95c3437` |
| V2 Project Roadmap V1.0 | Frozen / Versioned | [V2_PROJECT_ROADMAP.md](../v2/plans/V2_PROJECT_ROADMAP.md) 第 7 节；baseline Git `ae9a56e`，state sync Git `95c3437` |
| Phase 0 Project Entry Criteria | Preflight Complete / Versioned | [PROJECT_ENTRY_CRITERIA.md](../v2/PROJECT_ENTRY_CRITERIA.md) 第 2、3、6、7 节；Git `95c3437` |
| Persistent Priority Tag Contract V1.0 | Frozen / Versioned | [PERSISTENT_PRIORITY_TAG_CONTRACT.md](../v2/contracts/PERSISTENT_PRIORITY_TAG_CONTRACT.md) 第 2～9 节；Git `95c3437` |
| v2 Implementation Authorization | Not Authorized | [PROJECT_ENTRY_CRITERIA.md](../v2/PROJECT_ENTRY_CRITERIA.md) 第 7 节仍要求 Readiness Review、实施计划评审和单独授权 |

## Current Scope

- 维护冻结的产品需求、顶层架构、Readiness Plan 和 Project Roadmap；
- 维护 Persistent Priority Tag Contract V1.0 及其 fresh-read evidence；
- 继续只读仓库审计和项目管控记录；
- 明确区分 v1 当前生产事实、v1 inherited contract 与 v2 target/evolution；
- 保持真实 OmniFocus、Tunnel、LaunchAgent、生产 gate 和当前代码不变。

## Explicitly Deferred / Out of Scope

- 未经下一项明确授权启动 Read WP-01～WP-05；
- v2 代码实施计划、代码、脚手架、目录搭建和 production migration；
- 把本次 canonical IDs 当作长期 mutation authorization，或在未来写入前跳过 fresh Tag revalidation；
- generic CRUD、generic mutation executor，以及 edit/move/reparent/complete/delete existing Task；
- MCP 自动创建、整理、移动或删除 Tag；
- 无 Mac headless、Omni Sync Server 直连、server-side LLM、HTTP MCP、多用户分发；
- 未经独立授权的真实 OmniFocus Canary、Tunnel/LaunchAgent 或 production flag 变更。

## Top Risks

### R-01 — Persistent Priority identity 在快照后发生漂移

- Risk: 用户未来重建、移动、重命名或停用 Priority Tag 后，冻结快照中的 canonical identity、路径或互斥关系可能失效。
- Evidence: [Persistent Priority Tag Contract V1.0](../v2/contracts/PERSISTENT_PRIORITY_TAG_CONTRACT.md) 第 2、7、8 节记录当前事实与失效条件。
- Current Control: 契约中的 IDs 不是长期授权；任何未来 mutation 必须 fresh read 并精确匹配 identity、path、status、parent 和 exclusivity，漂移时 fail-closed。
- Status: Controlled / Runtime Revalidation Required

### R-02 — v1 当前事实与 v2 目标基线被混读

- Risk: v2 已接受的多任务能力、无 Profile 目标模型或新依赖边界可能被误述为当前 production 已实现；反向也可能把 v1 历史模块边界带入 v2。
- Evidence: [SOURCE_MAP.md](../SOURCE_MAP.md) 明确区分 current production capability 与 v2 target architecture；[PRODUCT_REQUIREMENTS_BASELINE.md](../v2/PRODUCT_REQUIREMENTS_BASELINE.md) 第 8 节区分 inherited capability 与 accepted evolution。
- Current Control: 运行时事实继续以代码、注册测试和 Accepted ADR 为准；v2 设计判断以冻结需求与顶层架构为准。
- Status: Controlled

### R-03 — 信息全集中的候选细节被误当成冻结规范

- Risk: 信息全集同时保留 Invariant、Candidate、Deferred 和 Research Evidence，若脱离分类引用，可能过早固定 multi-item、Read 或 OPS 实现策略。
- Evidence: [SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md](../v2/SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md) 第 0 节；[TOP_LEVEL_ARCHITECTURE.md](../v2/TOP_LEVEL_ARCHITECTURE.md) 第 9、10 节。
- Current Control: 顶层规范只来自 Top-Level Architecture 第 1～8 节；专项内容必须提取到独立文档并重新评审。
- Status: Controlled

## Pending Decisions

- Read Specialty Contract 的最小事实、Use Case、Port、capability ID 与 Scoped Test Contract；
- 多任务创建的具体 public contract 和内部执行策略，须在 Mutation 专项中决定，不能从需求或信息全集候选内容直接推导。

## Pending Verification

- 未来实际 mutation 前的 fresh Tag identity revalidation 与 exact readback evidence；
- 未来实现对三层依赖方向、Raw Data 边界、共享 Canonical Fact Semantics 和 capability guard 的自动化架构验证；
- 大型库延迟、bridge call count、响应字节和上下文效率的实测证据；当前不因未测量性能问题提前增加基础设施。

## Next Control Point

向用户汇报 Priority preflight 和契约冻结结果，等待下一项明确指令。若用户授权 Read 设计，则从 WP-01/WP-02 开始；Project Entry 通过不等于 P2 实施授权，P2 仍要求 Readiness Review、逐文件实施计划评审和用户明确授权。

## Last Updated

2026-08-09
