# OmniFocus-MCP v2 Project Control Status

## Current Phase

**Phase 0 — Project Readiness / Implementation Hold**

Product Requirements Baseline V1.0 与 Top-Level Architecture Baseline V1.0 已冻结。当前允许继续专项设计、契约评审、只读审计和文档治理，但项目启动硬门禁尚未满足，不能进入 v2 实施计划、代码/脚手架、生产配置或真实 mutation。

## Current Objective

在不打开实施门禁的前提下，维护冻结需求与顶层架构的可追溯性，并以它们为边界逐项形成 Mutation、Read、OPS 专项设计；所有依赖当前 Tag 状态的事实和契约继续等待用户完成 OmniFocus 维护后重新核对。

## Baselines / Gates

| Item | Status | Evidence |
|---|---|---|
| Product Requirements Baseline V1.0 | Frozen / Versioned | [PRODUCT_REQUIREMENTS_BASELINE.md](../v2/PRODUCT_REQUIREMENTS_BASELINE.md) 第 10 节；Git `65e7bd6` |
| Top-Level Architecture Baseline V1.0 | Frozen / Versioned | [TOP_LEVEL_ARCHITECTURE.md](../v2/TOP_LEVEL_ARCHITECTURE.md) 第 11 节；Git `319c756` |
| System Architecture Source of Extraction V0.1 | Frozen / Versioned Reference | [SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md](../v2/SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md) 第 0 节；Git `29157b5` |
| Phase 0 Project Entry Criteria | Hold / Closed | [PROJECT_ENTRY_CRITERIA.md](../v2/PROJECT_ENTRY_CRITERIA.md) 第 2、6 节；当前无门禁完成证据 |
| Persistent Priority Tag Contract | Hold | [PRODUCT_REQUIREMENTS_BASELINE.md](../v2/PRODUCT_REQUIREMENTS_BASELINE.md) UR-07；[PROJECT_ENTRY_CRITERIA.md](../v2/PROJECT_ENTRY_CRITERIA.md) 第 2 节 |
| v2 Implementation Authorization | Not Started | [PROJECT_ENTRY_CRITERIA.md](../v2/PROJECT_ENTRY_CRITERIA.md) 第 7 节要求门禁开启后仍需单独评审与授权 |

## Current Scope

- 维护冻结的产品需求和顶层架构边界；
- 从信息全集提取、评审 Mutation、Read、OPS 专项设计；
- 继续只读事实核对、架构审计、契约设计和项目管控记录；
- 明确区分 v1 当前生产事实、v1 inherited contract 与 v2 target/evolution；
- 保持真实 OmniFocus、Tunnel、LaunchAgent、生产 gate 和当前代码不变。

## Explicitly Deferred / Out of Scope

- v2 实施计划、代码、脚手架、目录搭建和 production migration；
- 依赖维护前 Tag 集合的 public schema、Priority exact path/canonical ID 和 exclusivity contract；
- generic CRUD、generic mutation executor，以及 edit/move/reparent/complete/delete existing Task；
- MCP 自动创建、整理、移动或删除 Tag；
- 无 Mac headless、Omni Sync Server 直连、server-side LLM、HTTP MCP、多用户分发；
- 未经独立授权的真实 OmniFocus Canary、Tunnel/LaunchAgent 或 production flag 变更。

## Top Risks

### R-01 — Tag 与 Persistent Priority 事实尚未稳定

- Risk: 若提前设计或实现依赖 Tag identity 的 schema/mutation，可能固化重复、过细或即将变化的分类。
- Evidence: [PROJECT_ENTRY_CRITERIA.md](../v2/PROJECT_ENTRY_CRITERIA.md) 要求先完成 Tag 大幅精简、整体维护、fresh read 和 Priority contract 冻结；当前没有完成证据。
- Current Control: Phase 0 实施硬门禁保持 Hold；禁止依赖维护前事实的实现和契约冻结。
- Status: Controlled / Hold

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

- Mutation、Read、OPS 三类专项文档的形成顺序、各自最小范围与冻结条件；
- 用户完成维护后，Persistent Priority Tag 的名称、层级、等级定义、exact canonical identity 与互斥规则；
- 多任务创建的具体 public contract 和内部执行策略，须在 Mutation 专项中决定，不能从需求或信息全集候选内容直接推导。

## Pending Verification

- 用户对 Tag 大幅精简和整体 OmniFocus 维护的明确完成确认；
- 维护后的 fresh Tag facts、canonical identities、未知/歧义事实记录；
- 已接受的 Persistent Priority Tag contract；
- 未来实现对三层依赖方向、Raw Data 边界、共享 Canonical Fact Semantics 和 capability guard 的自动化架构验证；
- 大型库延迟、bridge call count、响应字节和上下文效率的实测证据；当前不因未测量性能问题提前增加基础设施。

## Next Control Point

在冻结第一份 Mutation、Read 或 OPS 专项基线前，确认其最小范围、内容性质和验收方式，并证明其不修改 Product Requirements V1.0 或 Top-Level Architecture V1.0。若用户先完成 OmniFocus 维护，则下一控制点改为 Project Entry Criteria 证据审查；通过门禁仍不自动授权实施。

## Last Updated

2026-08-08
