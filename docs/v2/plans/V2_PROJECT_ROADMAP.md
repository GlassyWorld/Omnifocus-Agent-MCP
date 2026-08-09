# OmniFocus-MCP v2 Project Roadmap

| 项目 | 内容 |
|---|---|
| 版本 | V1.0 |
| 首次起草 | 2026-08-08 |
| 冻结日期 | 2026-08-09 |
| 状态 | Frozen Roadmap Baseline（已冻结路线图基线） |
| 性质 | 从设计到项目完成的简明路线图 |

## 1. 路线图目标

本路线图说明 OmniFocus-MCP v2 从当前设计阶段走向最终完成的大致阶段、主要交付和门禁。它不替代专项设计、实施计划或验收合同，也不授权代码、部署或真实 mutation。

项目总体方向保持：

- 架构归零、契约继承；
- TypeScript 单进程模块化单体；
- Domain / Application / Adapter 三层；
- Read 与 Controlled Mutation 分离，共享 Canonical Fact Semantics；
- 个人 Mac、OmniFocus 和 OpenAI Tunnel 可用；
- 不建立 generic CRUD、无 Mac headless 或 server-side LLM。

## 2. 总体路径

```mermaid
flowchart LR
    P0["P0 基线冻结<br/>已完成"] --> P1["P1 Read 设计<br/>与骨架准备"]
    M["用户已完成 Tag 精简、<br/>OmniFocus 维护与 P1/P2/P3 创建"] --> G["Project Entry<br/>Preflight 已完成"]
    P1 --> RR["Implementation<br/>Readiness Review"]
    G --> RR
    RR --> AUTH["实施计划评审<br/>+ 用户明确授权"]
    AUTH --> P2["P2 Read Walking<br/>Skeleton"]
    P2 --> P3["P3 Read 能力完善"]
    P3 --> P4["P4 Controlled Mutation 专项设计<br/>与安全核心契约冻结"]
    P4 --> TSF["Tool Surface<br/>Final Freeze"]
    TSF --> P5["P5 受控任务创建<br/>单项与多项"]
    P5 --> P6["P6 OPS / Integration<br/>与发布验收"]
    P6 --> P7["P7 Cutover<br/>与项目收尾"]
```

用户已经确认完成 Tag/OmniFocus 维护并创建 `P1`、`P2`、`P3`；维护后事实的只读 preflight 已通过，[Persistent Priority Tag Contract V1.0](../contracts/PERSISTENT_PRIORITY_TAG_CONTRACT.md) 已冻结。Project Entry 只提供 Readiness Review 的输入，**Project Entry 通过不等于 P2 实施授权**。P2 仍必须经过 Readiness Review、逐文件实施计划评审和用户明确授权。

Tool Surface 采用三阶段收敛：P1 明确 `Surface Direction`，P3/P4 形成 `Surface Candidate`，在 P5 正式 MCP Inbound 与 registration 实现前完成 `Final Tool Surface Freeze`。

## 3. 阶段规划

### P0：需求、架构与治理基线

状态：**Completed**

已经完成：

- As-Is 架构审计；
- 绿地重建方向；
- Product Requirements Baseline V1.0；
- Project Entry Criteria；
- System Architecture Source of Extraction V0.1；
- Top-Level Architecture Baseline V1.0；
- Project Control Log / Status；
- 可追踪的分阶段 Git commit 历史。

### P1：Read 设计与 Walking Skeleton 准备

状态：**Ready for Scoped Read Design / Awaiting Next Instruction**

主要交付：

- Read 专项最小合同闭包；
- Canonical Task Fact 与 exact identity 语义；
- Read Task Use Case、Canonical Read Port 和稳定 outcome；
- 首个 Read capability ID、test-only Inbound Harness 与 Fake Adapter 边界；
- Tool Surface Direction，包括 Read/Mutation 分离、capability ID 规则、Tool 分组判定原则和 budget 测量方法；
- v1/v2 工程运行与共存基线；
- Read Walking Skeleton 验收矩阵；
- Implementation Readiness Review。

退出条件：P1 的设计准备证据齐全；只有与 Project Entry Criteria Evidence 合并并通过 Implementation Readiness Review 后，Read Walking Skeleton 才能达到 `Implementation Ready`，且仍需单独实施授权。

### Project Entry：用户维护与事实重取

状态：**Completed**

主要交付：

- 用户已确认完成 Tag 大幅精简和整体 OmniFocus 维护；
- 用户已确认创建 `P1`、`P2`、`P3`；
- 已重新只读获取维护后的 Tag facts 和 canonical identities；
- 已冻结 [Persistent Priority Tag Contract V1.0](../contracts/PERSISTENT_PRIORITY_TAG_CONTRACT.md)，包括名称、层级、等级、canonical identities 和互斥规则；
- Project Entry Gate Review 已通过。

用户声明与 fresh-read runtime evidence 已分别记录。该阶段是所有 v2 代码实施的硬前置条件；通过后只允许继续 readiness 工作，**不自动授权 P2 或任何代码实施**。

### P2：Read Walking Skeleton 实现

状态：**Future / Not Authorized**

目标：实现一个隔离、可构建、可测试、使用 Fake Adapter 的完整只读纵向切片，证明三层边界、Composition Root、Canonical Fact 和 Inbound/Application 流转可以工作。

明确不包含真实 OmniFocus、mutation、production registration、Tunnel 或部署变更。

该阶段使用 test-only transport contract。其 Tool 名称、discriminator 和 advertised schema 不构成最终 public Tool contract。

退出条件：实施计划中的 build、contract、architecture 和 production-non-regression 验收全部通过，并形成可审计的 Implementation Acceptance Evidence。

### P3：Read 能力完善

状态：**Future**

按用户价值和依赖顺序扩展：

1. 单个 Task / Project；
2. Inbox、Today、Forecast、Flagged 与自定义 Perspective；
3. Completed history 与 Tag discovery；
4. Snapshot；
5. Projection、Note、Cursor、limit 和大型库上下文效率；
6. 真实 OmniFocus Read Adapter 与受控集成验证。

退出条件：UR-01～UR-03 的读取与理解基础通过专项验收，事实语义可供 mutation readback 复用，并形成首版 Read capability inventory 与稳定 Application contracts。

### P4：Controlled Mutation 专项设计与安全核心契约冻结

状态：**Future Design Required**

先设计、后计划、再实施：

- operation-specific mutation contract；
- capability guard 与授权边界；
- Domain OperationLedger 状态与转换；
- Application OperationStore Port；
- lock、idempotency、intent binding 和 replay；
- exact readback verifier；
- `mayHaveWritten`、`retrySafe` 与 Unknown Outcome；
- multi-item operation/item outcome；
- privacy-safe evidence。

同时必须明确：

- Controlled Mutation 第一版 capability inventory；
- 单任务与多任务创建的正式 Application contracts；
- Project Skeleton 在首版中是 include 还是 defer；
- 各 capability 的权限、授权与稳定 outcome 语义。

退出条件：Mutation 专项基线、验收矩阵和安全 failure-injection 计划获批准，并具备形成 Tool Surface Candidate 的完整输入。

### Tool Surface Final Freeze：正式 MCP 包装门禁

状态：**Future Design Gate**

该门禁位于 P4 与 P5 之间，只冻结 MCP transport packaging，不改变 Application capability 的领域职责。

冻结输入：

- 首版 Read 与 Controlled Mutation capability inventories；
- 单任务、多任务和其他首版能力的正式 Application contracts；
- Project Skeleton include/defer 决定；
- Read/Mutation 权限边界与 capability IDs；
- 每类输入、输出和错误的稳定语义；
- 独立注册与共享 discriminator Tool 的候选分组；
- Tool description、advertised schema 和总体 context budget 的原型测量。

冻结输出：

- exact Tool names 与数量；
- capability → Tool/discriminator 映射；
- exact descriptions、input/output schemas 与 annotations；
- registration contract 与精确 `tools/list` 期望；
- 明确证明不存在 mega-tool、generic CRUD 或权限边界混合。

该门禁通过后，才允许在后续实施计划中编写正式 MCP Inbound 和 registration；Walking Skeleton 的 test-only 名称不能自动升级为 production Tool 名称。

### P5：受控任务创建

状态：**Future / Not Authorized**

按最小风险顺序交付：

1. 单个 Task 创建；
2. 既有 Tag 与 Persistent Priority 映射；
3. 一个会话确认并持久化多个 Task；
4. 已接受的 Project Skeleton 等次要能力，仅在独立需求证据成立时进入。

不扩展为 edit、move、reparent、complete、delete、Tag maintenance 或 generic CRUD。

所有正式 MCP capability 暴露必须使用已冻结的 Tool Surface；不得在实现阶段自行调整名称、数量、discriminator 或权限分组。

退出条件：授权、幂等、Ledger、锁、逐项结果、Unknown Outcome 和 exact readback 全部通过自动化与受控验收。

### P6：OPS、Integration 与发布验收

状态：**Future**

主要交付：

- 脱敏诊断与 correlation；
- architecture、contract、failure-injection 和 integration tests；
- 大型库 p50/p95、bridge call count、响应字节和上下文测量；
- clean build、dependency reproducibility 和 package-content gate；
- 隔离测试数据库安全保护；
- Tunnel、LaunchAgent、feature gates 和 production Canary 方案；
- 回滚与 unknown-outcome recovery runbook。

所有真实 OmniFocus、Tunnel 和生产操作仍需逐项明确授权。

### P7：Cutover 与项目收尾

状态：**Future**

主要交付：

- v1/v2 differential 和 compatibility review；
- production capability manifest 与实际 runtime 对账；
- 受控 Canary、观察期和回滚验证；
- 客户端 Refresh 与端到端用户验收；
- v1 production 路径的保留、隔离或退役决定；
- 最终文档、项目管控状态和维护指南；
- 项目完成记录。

## 4. Evidence Gate

### Readiness Evidence

在代码实施前产生，证明 Scope、Read Specialty Contract、Engineering Baseline、Acceptance Matrix、Project Entry Criteria 与 Readiness Review 已经完成。它只允许项目进入代码实施计划评审，不证明任何实现存在或通过测试。

### Implementation Acceptance Evidence

在未来代码实施后产生，证明 clean build、unit/contract/architecture tests、Scoped Test Contract mapping、dependency graph、Fake Adapter replacement、production surface non-regression、package content 和 v2 Read composition 的 mutation-unreachability 均符合已冻结合同。

全项目始终遵守：

```text
Acceptance test 已被定义
≠ Acceptance test 已经通过
```

P2 及后续每个实施阶段必须以前一阶段冻结的 Acceptance Matrix 为输入，以本阶段新产生的 Implementation Acceptance Evidence 为退出证据。

## 5. 项目完成定义

项目只有同时满足以下条件才可标记完成：

- 冻结需求中的核心用户闭环已验收；
- Read facts、AI inference、authorization 和 mutation outcome 保持分离；
- Read 与 mutation readback 使用同一 Canonical Fact Semantics；
- 单个与多个 Task 创建满足授权、幂等、验证和诚实结果要求；
- 大型库延迟与上下文效率达到经过实测接受的标准；
- production surface、runtime gates、Tunnel 和部署状态可验证；
- 未引入明确 Non-goals；
- 真实 failure、rollback 和 unknown outcome 恢复流程经过验收；
- 当前文档、测试、运行事实和项目管控记录一致；
- 用户明确接受最终结果。

## 6. 当前下一控制点

当前规划基线和 Project Entry evidence 已冻结，下一控制点是：

> 等待用户明确授权 Read 设计范围；获得授权后，从 WP-01/WP-02 开始形成 `READ_SPECIALTY_BASELINE.md`。

首个设计控制点是评审 `READ_SPECIALTY_BASELINE.md` 应冻结的事实、用例、Port、首个 capability ID、test-only transport contract 和验收问题。在 Readiness Review、实施计划评审和用户明确授权全部完成前，不进入 P2；最终 Tool 名称、数量与完整 schema 继续保持候选状态。

## 7. V1.0 冻结记录

用户于 2026-08-09 接受并冻结本路线图为 `OmniFocus-MCP v2 Project Roadmap V1.0`。

本次冻结同时确认：

- Project Entry 是 readiness 输入，不是代码实施授权；
- P2 之前必须显式经过 Implementation Readiness Review、实施计划评审和用户明确授权；
- P4 的正式含义是 Controlled Mutation 专项设计与安全核心契约冻结，不表示安全核心已经实现；
- Tool Surface 继续按 `Surface Direction → Surface Candidate → Final Tool Surface Freeze` 渐进收敛。

本路线图是阶段与门禁基线，不替代专项合同、逐文件实施计划或 Implementation Acceptance Evidence。后续实质性修改须记录原因、影响范围并更新基线版本。

2026-08-09 状态同步记录：Project Entry preflight 和 Persistent Priority Tag Contract V1.0 已完成，路线图当前控制点前移到 scoped Read design。此次只同步阶段状态，不修改 V1.0 的阶段结构、P2 授权链或 Tool Surface Progressive Freeze。
