# OmniFocus-MCP v2 Project Control Status

## Current Phase

**Phase 0 — Maintenance Confirmed / Awaiting Explicit Start Instruction**

Product Requirements Baseline V1.0、Top-Level Architecture Baseline V1.0、Read Walking Skeleton Implementation Readiness Plan V1.0 与 V2 Project Roadmap V1.0 已冻结。用户已确认完成 Tag 精简、整体 OmniFocus 维护并创建 `P1`、`P2`、`P3`；项目当前等待用户明确开始指令。收到指令前，不正式启动专项 readiness 工作、代码实施计划、代码/脚手架、生产配置或真实 mutation。

## Current Objective

维护四项冻结基线及项目管控记录，等待用户明确开始指令。收到指令后，先只读核对维护后的 Tag facts、canonical identities 与 `P1`/`P2`/`P3` 互斥规则并冻结 Persistent Priority Tag contract，再按 Read Walking Skeleton Readiness Plan 推进 P1。

## Baselines / Gates

| Item | Status | Evidence |
|---|---|---|
| Product Requirements Baseline V1.0 | Frozen / Versioned | [PRODUCT_REQUIREMENTS_BASELINE.md](../v2/PRODUCT_REQUIREMENTS_BASELINE.md) 第 10 节；Git `65e7bd6` |
| Top-Level Architecture Baseline V1.0 | Frozen / Versioned | [TOP_LEVEL_ARCHITECTURE.md](../v2/TOP_LEVEL_ARCHITECTURE.md) 第 11 节；Git `319c756` |
| System Architecture Source of Extraction V0.1 | Frozen / Versioned Reference | [SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md](../v2/SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md) 第 0 节；Git `29157b5` |
| Read Walking Skeleton Implementation Readiness Plan V1.0 | Frozen / Versioned | [READ_WALKING_SKELETON_IMPLEMENTATION_READINESS_PLAN.md](../v2/plans/READ_WALKING_SKELETON_IMPLEMENTATION_READINESS_PLAN.md) 第 11 节；Git `af830af` |
| V2 Project Roadmap V1.0 | Frozen / Versioned | [V2_PROJECT_ROADMAP.md](../v2/plans/V2_PROJECT_ROADMAP.md) 第 7 节；Git `ae9a56e` |
| Phase 0 Project Entry Criteria | Maintenance Confirmed / Awaiting Explicit Start Instruction / Versioned | [PROJECT_ENTRY_CRITERIA.md](../v2/PROJECT_ENTRY_CRITERIA.md) 第 2、6、7 节；Git `8341125` |
| Persistent Priority Tag Contract | `P1`/`P2`/`P3` Declared；Canonical Verification Pending | [PRODUCT_REQUIREMENTS_BASELINE.md](../v2/PRODUCT_REQUIREMENTS_BASELINE.md) UR-07；[PROJECT_ENTRY_CRITERIA.md](../v2/PROJECT_ENTRY_CRITERIA.md) 第 2、3 节 |
| v2 Implementation Authorization | Not Authorized | 明确开始指令只允许启动 preflight；[PROJECT_ENTRY_CRITERIA.md](../v2/PROJECT_ENTRY_CRITERIA.md) 第 7 节仍要求 Readiness Review、实施计划评审和单独授权 |

## Current Scope

- 维护冻结的产品需求、顶层架构、Readiness Plan 和 Project Roadmap；
- 继续只读仓库审计和项目管控记录；
- 记录明确开始指令后的 Tag/Priority preflight 与 P1 工作顺序；
- 明确区分 v1 当前生产事实、v1 inherited contract 与 v2 target/evolution；
- 保持真实 OmniFocus、Tunnel、LaunchAgent、生产 gate 和当前代码不变。

## Explicitly Deferred / Out of Scope

- 在用户明确开始指令前正式启动 WP-01～WP-05；
- v2 代码实施计划、代码、脚手架、目录搭建和 production migration；
- 依赖未经 fresh read 核对的 Tag facts 的 public schema、Priority exact path/canonical ID 和 exclusivity contract；
- generic CRUD、generic mutation executor，以及 edit/move/reparent/complete/delete existing Task；
- MCP 自动创建、整理、移动或删除 Tag；
- 无 Mac headless、Omni Sync Server 直连、server-side LLM、HTTP MCP、多用户分发；
- 未经独立授权的真实 OmniFocus Canary、Tunnel/LaunchAgent 或 production flag 变更。

## Top Risks

### R-01 — Persistent Priority canonical facts 尚未核对

- Risk: 用户已创建 `P1`、`P2`、`P3`，但若在 fresh read 前冻结 schema 或 mutation identity，仍可能使用错误的 canonical identity、层级或互斥假设。
- Evidence: 用户已于 2026-08-09 确认完成维护并创建三项 Priority Tag；仓库尚无维护后 fresh Tag facts、canonical identities 或已接受 exclusivity contract。
- Current Control: 当前等待用户明确开始指令；指令到达后首先执行只读 preflight，完成前不得冻结依赖这些 identity 的合同或进入代码实施。
- Status: Controlled / Preflight Pending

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
- fresh read 后，Persistent Priority Tag 的 exact path、层级、等级定义、canonical identities 与互斥规则；
- 多任务创建的具体 public contract 和内部执行策略，须在 Mutation 专项中决定，不能从需求或信息全集候选内容直接推导。

## Pending Verification

- 维护后的 fresh Tag facts、canonical identities、有效状态及未知/歧义事实记录；
- 已接受的 Persistent Priority Tag contract；
- 未来实现对三层依赖方向、Raw Data 边界、共享 Canonical Fact Semantics 和 capability guard 的自动化架构验证；
- 大型库延迟、bridge call count、响应字节和上下文效率的实测证据；当前不因未测量性能问题提前增加基础设施。

## Next Control Point

等待用户明确发出开始指令。收到指令后，先完成维护后 Tag/Priority 的只读 preflight 和 contract 冻结，再按 Read Walking Skeleton Implementation Readiness Plan 启动 P1。Project Entry 通过只允许进入 Readiness Review；P2 仍要求逐文件实施计划评审和用户明确授权。

## Last Updated

2026-08-09
