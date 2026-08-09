# Read Walking Skeleton Implementation Readiness Plan

| 项目 | 内容 |
|---|---|
| 版本 | V1.0 |
| 首次起草 | 2026-08-08 |
| 冻结日期 | 2026-08-09 |
| 状态 | Frozen Planning Baseline（已冻结规划基线） |
| 性质 | 设计与实施准备计划，不是代码实施计划 |
| 目标 | 使首个 Read Walking Skeleton 达到 `Implementation Ready` |

## 0. 文档定位

本文从已经接受的目标倒推实施前必须完成的设计、契约、工程基线和验收工作。

目标工程骨架采用方案 B：

> 一个使用 Fake Adapter、不访问真实 OmniFocus、不改变当前 production surface 的完整只读纵向切片。

本文不授权：

- 创建或修改 v2 代码、脚手架和目录结构；
- 修改当前 `src/`、Tool registration、Profile、Tunnel 或运行时配置；
- 安装或升级依赖；
- 访问真实 OmniFocus 数据；
- 执行任何 mutation；
- 编写可直接执行的代码实施步骤。

当前 [Project Entry Criteria](../PROJECT_ENTRY_CRITERIA.md) 已完成维护后 Priority facts 的只读 preflight，[Persistent Priority Tag Contract V1.0](../contracts/PERSISTENT_PRIORITY_TAG_CONTRACT.md) 已冻结。项目当前等待下一项明确范围；若用户授权 Read 设计，可直接从 WP-01/WP-02 开始。任何代码实施仍需单独的 Readiness Review、实施计划评审与明确授权。

## 1. 正式输入

- [Product Requirements Baseline V1.0](../PRODUCT_REQUIREMENTS_BASELINE.md)；
- [Top-Level Architecture Baseline V1.0](../TOP_LEVEL_ARCHITECTURE.md)；
- [System Architecture Source of Extraction V0.1](../SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md)；
- [Project Entry Criteria](../PROJECT_ENTRY_CRITERIA.md)；
- [Project Control Status](../../project-control/PROJECT_CONTROL_STATUS.md)；
- 当前代码、注册测试与 Accepted ADR，仅作为 v1 事实和继承契约证据。

## 2. 目标工程骨架的验收定义

未来的 Read Walking Skeleton 必须形成一条可以自动测试的最小路径：

```text
Test-only v2 Inbound Harness
→ Read Task Use Case
→ Canonical Read Port
→ Fake Read Adapter
→ Canonical Task Fact
→ Stable Read Outcome
```

其中：

- Inbound Harness 只存在于隔离的 v2 test composition，不进入当前 production registration；
- Harness 使用已经接受的 capability ID 和 test-only transport contract，但其 Tool 名称、discriminator 包装和 advertised schema 不构成最终 public Tool contract；
- Stable Application capability ID 与 test-only Tool / transport identifier 是两个概念，前者不依赖后者的命名或包装；
- Use Case 只读取一个由 canonical identity 指定的 Task；
- Fake Adapter 只实现接受后的 `CanonicalReadPort`，不调用 JXA、`osascript` 或 filesystem；
- Domain 只包含该切片所需的 Canonical Task Fact 与纯规则；
- Composition Root 选择 Fake Adapter 并完成 wiring；
- contract tests 证明输入、事实、错误和输出语义；
- architecture tests 证明依赖只向内；
- 首个 v2 Read Walking Skeleton 的 source slice、test composition 与 dependency closure 中不存在 Strict Mutation Port、Mutation Use Case、OperationLedger、OperationStore、Mutation Lock、真实 OmniFocus Adapter 或任何可达写入路径；
- 当前 repository 可以继续保留 v1 mutation 代码，但这些代码不得被 v2 Read composition 引用或到达。

该骨架的价值是证明架构能够运行，而不是提前交付用户功能或 production capability。

## 3. 反向依赖链

```text
完成 Read Walking Skeleton
↑
实施计划已评审并取得明确授权
↑
Implementation Readiness Review 通过
↑
Project Entry preflight 已完成（已完成）
↑
Read 最小合同闭包 + 工程基线 + 验收矩阵已冻结
↑
产品需求与顶层架构已冻结（已完成）
```

Capability 与 Tool packaging 必须解耦：

```text
Stable Application Capability
→ MCP packaging candidate
→ Final Tool Surface
```

Walking Skeleton 只要求首个 Read capability ID、Application contract 和 test-only transport contract 稳定，不要求提前冻结最终 Tool 名称、数量或完整 advertised schema。

## 4. 准备工作包

### WP-01：冻结 Read Walking Skeleton 的最小范围

目标：确保首轮只证明一个 Read 纵向切片，不扩展成完整 Read 系统。

必须明确：

- 唯一用例是按 canonical Task identity 读取单个 Task；
- 首轮需要表达的最小 Task Fact；
- 首个 Read capability ID 与 test-only Inbound Harness 的职责；
- test-only Tool 名称、discriminator 或 schema 不具有 public contract 效力；
- 当前 production registration 不发生变化；
- Today、Forecast、Inbox、Flagged、Perspective、Snapshot、Completed、Tag discovery 和列表分页不进入首轮骨架；
- 真实 OmniFocus Adapter 和任何 mutation 不进入首轮骨架。

退出条件：范围、排除项和验收目标经用户接受，并能够映射到 UR-02、PP-02、PP-05、QR-03。

### WP-02：形成 Read 专项最小合同闭包

建议交付：`docs/v2/read/READ_SPECIALTY_BASELINE.md`。

文档必须在一个范围内定义：

- `CanonicalTaskIdentity` 的语义和无效输入行为；
- 首轮 `CanonicalTaskFact` 的最小字段及证据来源；
- direct / effective / source、Task kind、hierarchy 和 unknown/missing 的统一解释；
- Read Task Use Case 的请求、成功、not-found、invalid-fact 和 adapter-unavailable outcome；
- `CanonicalReadPort` 的职责及其与 Use Case 的方向关系；
- Application projection 与 Domain Fact 的边界；
- 首个 Read capability ID，以及 capability 与 Tool packaging 的语义边界；
- `Read Walking Skeleton Scoped Test Contract`，包括测试 capability 的 exact request shape、response shape、error mapping、read-only boundary 和 Application contract mapping；
- Tool 名称、最终 discriminator 结构和完整 advertised schema 在本阶段保持 `Candidate`，不构成 Final Tool Surface Freeze；
- Scoped Test Contract 不冻结 production Tool name、Tool count、最终 discriminator structure、多 capability 的 Tool packing 或 `ProductionCapabilityManifest` public binding，也不要求 production Tool surface 与测试 capability 一一对应；
- read-only 权限边界、字段最小化和禁止 arbitrary raw query；
- 哪些内容属于 `Invariant`、`Candidate` 或 `Deferred`。

退出条件：同一事实可以同时供普通读取和未来 mutation readback 使用；Read 契约没有依赖具体 Adapter、SDK object 或当前模块结构。

### WP-03：冻结 v2 工程运行与共存基线

建议交付：`docs/v2/architecture/V2_ENGINEERING_BASELINE.md`。

文档必须确定：

- v2 与当前 v1 源码、入口、构建和测试如何隔离；
- 首轮代码在仓库中的明确位置；
- 当前 production Composition Root 不导入未完成 v2；
- Node.js、TypeScript、官方 MCP SDK 和 schema validator 的确切版本选择流程；
- build、unit test、contract test 和 architecture dependency test 的标准命令；
- Domain、Application、Adapter、Composition Root 的静态依赖检查方法；
- clean build、package content 和禁止意外发布 v2 的控制；
- 实施使用独立分支或 worktree，且不直接在 production 路径试验。

版本选择必须在形成该基线时依据当时的官方资料与仓库依赖实况核对，不能把当前方向文档中的推荐直接当作已冻结版本。

退出条件：一个不了解历史代码的实现者能够明确知道代码放在哪里、怎样验证、怎样保证 v1 production 不受影响。

### WP-04：建立首轮验收矩阵

建议交付：`docs/v2/acceptance/READ_WALKING_SKELETON_ACCEPTANCE.md`。

验收矩阵至少覆盖：

- build 和 test 命令可重复执行；
- test-only transport contract 与 Read Use Case contract 一致；
- 测试明确证明 capability ID 不依赖最终 Tool 名称或 discriminator 包装；
- Fake Adapter 可以在 Composition Root 中被替换；
- Domain/Application 不 import MCP SDK、filesystem、process bridge 或 concrete adapter；
- Raw/SDK 类型不进入 Domain 或 Application public contracts；
- exact identity、事实字段、unknown 和错误 fixture 可重复验证；
- production Tool/Resource surface 与实施前完全一致；
- v2 Read Walking Skeleton runtime/test composition 不实例化或调用真实 OmniFocus、Tunnel、network client 或 persistent state adapter；正常 build/test 工具访问工作区文件不属于该限制；
- 首个 v2 Read Walking Skeleton 的 source slice、test composition 与 dependency closure 中不存在 Strict Mutation Port、Mutation Use Case、OperationLedger、OperationStore 或 Mutation Lock；
- 从该 Composition Root 不存在可到达的写入路径或隐式 mutation capability；
- 当前 v1 production surface 与既有 mutation 能力不因 Walking Skeleton 发生变化；
- diff、依赖边界和 package content 检查通过。

退出条件：每项验收都具有明确证据来源、验证方式和阻断条件，不能只以“目录已经建立”判定骨架完成。

### WP-05：完成 Implementation Readiness Review

评审输入：

- 接受后的 Read 专项最小合同；
- 接受后的工程运行与共存基线；
- 接受后的首轮验收矩阵；
- Project Entry Criteria 的完整证据；
- 当前项目管控状态与未关闭风险。

评审结论只允许：

- `Ready`：全部设计和门禁证据齐全，可以编写代码实施计划；
- `Hold`：缺少事实、契约或工程控制，继续设计或维护；
- `Rejected`：目标切片本身违反冻结需求或顶层架构，需要重新定义。

`Ready` 不等于 `Authorized`。只有在随后形成逐文件、逐测试、逐 commit 的实施计划并获得用户明确授权后，才允许开始代码工作。

## 5. Evidence 语义边界

### Readiness Evidence

Readiness Evidence 在代码实施前产生，用于证明已经具备开始编写和评审代码实施计划的条件，包括：

- Scope 已冻结；
- Read Specialty Contract 已冻结；
- Engineering Baseline 已冻结；
- Acceptance Matrix 已冻结；
- Project Entry Criteria 已满足；
- Implementation Readiness Review 已通过。

这些证据只证明设计、工程条件和项目门禁已经准备完成，不证明代码已经实现。

### Implementation Acceptance Evidence

Implementation Acceptance Evidence 只能在未来代码实施后产生，例如：

- clean build 通过；
- unit、contract 和 architecture tests 通过；
- Scoped Test Contract 与 Application contract 一致；
- dependency graph 符合 Top-Level Architecture；
- Fake Adapter 可以通过 Composition Root 替换；
- production surface unchanged；
- package-content 检查通过；
- v2 Read Walking Skeleton runtime/test composition 没有调用真实 OmniFocus、Tunnel、network client 或 persistent state adapter；
- v2 Read composition 中 mutation path 不可达。

这些证据证明实现符合已经冻结的设计与验收合同。必须保持：

```text
Acceptance Matrix 已冻结
≠ Acceptance Tests 已实现
≠ Acceptance Tests 已通过

Readiness Review = Ready
≠ Implementation Authorized
```

## 6. Read 专项安全边界

首轮设计必须确保：

- 只读请求不能触发或携带 mutation intent；
- Read Use Case 不依赖 Strict Mutation Port；
- test-only Read Inbound 不接受 generic method、arbitrary field expression 或 raw query；
- exact identity 无效、对象不存在或事实不足时显式失败或表达 unknown，不猜测、不 fallback；
- Fake Adapter 只提供合成 fixture，不使用真实个人数据；
- Canonical Facts 不包含 priority、risk、health 或其他 AI inference；
- 输出只包含当前用例所需字段；
- read-only annotation 只是客户端提示，真正的只读性由依赖图和缺少 mutation capability 保证。

## 7. 当前阶段可以与不可以完成的事项

Project Entry preflight 已完成。在用户明确授权下一项 Read 设计范围前，可以完成：

- 维护本规划基线及其导航和项目管控记录；
- 只读仓库审计；
- 维护 Persistent Priority Tag Contract 和 readiness 工作所需的已知缺口；
- 不改变设计含义的文档勘误。

当前不可以完成：

- 正式启动 WP-01～WP-05；
- 创建 v2 源码和测试文件；
- 初始化 package、tsconfig 或目录骨架；
- 安装依赖；
- 注册 MCP capability；
- 运行真实 OmniFocus probe；
- 编写并批准代码实施计划；
- 将项目状态改为 Implementation Ready 或 Authorized。

## 8. Tool Surface 分阶段收敛

采用 Progressive Freeze（渐进冻结）：

| 成熟度 | 必须明确 | 明确不在此时冻结 | 时点 |
|---|---|---|---|
| `Surface Direction` | Read/Mutation 权限分离、capability ID 规则、独立注册与共享 discriminator 的判定原则、budget 测量方法 | 最终 Tool 名称、数量和完整 schema | Read Walking Skeleton 设计阶段 |
| `Surface Candidate` | 首版 Read/Mutation capability inventory、Application contracts、Project Skeleton include/defer、候选分组和 schema 原型 | production registration | Read 与 Mutation 专项达到候选完整度后 |
| `Final Tool Surface Freeze` | exact Tool names、数量、description、schema、annotations、capability 映射和 registration contract | 无 | 正式 MCP Inbound / registration 实现前 |

首轮骨架只依赖 `Surface Direction`。`Surface Candidate` 和 `Final Tool Surface Freeze` 不属于本准备计划的完成条件，但必须在项目路线图规定的后续节点完成。

最终冻结前必须至少具备：

- Read 最终 capability inventory；
- Controlled Mutation 第一版 capability inventory；
- 单任务与多任务创建的正式 Application contracts；
- Project Skeleton 首版 include/defer 决定；
- Read/Mutation 权限边界；
- 稳定 capability IDs；
- 每类输入、输出和错误的稳定语义；
- 独立 Tool 与共享 discriminator Tool 的候选划分；
- 对 Tool description、advertised schema 和总体 context budget 的原型测量结果。

## 9. Readiness Gate

| Gate | 通过条件 | 当前状态 |
|---|---|---|
| RG-01 Scope | Walking Skeleton 范围与排除项被接受 | Passed by this V1.0 baseline；待 Read 专项合同映射 |
| RG-02 Read Contract | Read 最小合同、首个 capability ID 与 test-only transport contract 冻结 | Not Started |
| RG-03 Engineering Baseline | v1/v2 共存、版本和验证基线冻结 | Not Started |
| RG-04 Acceptance | 首轮验收矩阵冻结 | Not Started |
| RG-05 Project Entry | 用户已明确开始，且 fresh facts 与 Priority contract 齐全 | Passed；fresh facts verified，Persistent Priority Tag Contract V1.0 frozen |
| RG-06 Readiness Review | 结论为 `Ready` | Not Started |
| RG-07 Authorization | 实施计划获明确批准 | Not Started |

只有 RG-01～RG-06 全部通过后，才能起草真正的 Read Walking Skeleton 代码实施计划；只有 RG-07 通过后，才能执行该计划。

## 10. 完成定义

本准备计划完成不产生任何代码。完成证据是：

1. Read 专项最小合同闭包已冻结；
2. v2 工程运行与共存基线已冻结；
3. 首轮验收矩阵已冻结；
4. Project Entry Criteria 已满足；
5. Implementation Readiness Review 结论为 `Ready`；
6. 项目管控状态准确记录剩余决策和风险。

完成上述事项后，下一份文档才是实际代码实施计划。最终 Tool Surface 仍按第 8 节继续渐进收敛，不能因 Walking Skeleton 完成而被视为已经冻结。

## 11. V1.0 冻结记录

用户于 2026-08-09 接受并冻结本计划为 `Read Walking Skeleton Implementation Readiness Plan V1.0`。

本次冻结确认：

- 目标工程骨架采用方案 B，即隔离、只读、使用 Fake Adapter 的完整纵向测试切片；
- WP-01～WP-05、Readiness Evidence、Implementation Acceptance Evidence 和 Tool Surface Progressive Freeze 的边界作为后续工作的规划基线；
- Scoped Test Contract 不冻结 production Tool 名称、数量、discriminator packing 或 `ProductionCapabilityManifest` public binding；
- v2 Read composition 的 mutation-unreachability 只约束该 source slice、test composition 与 dependency closure，不要求仓库删除或禁止现有 v1 mutation 代码。

本次冻结不表示 WP-02～WP-05 已完成，不表示 Acceptance Tests 已实现或通过，也不构成任何代码实施授权。后续实质性修改须记录原因、影响范围并更新基线版本。

2026-08-09 状态同步记录：Project Entry preflight 和 Persistent Priority Tag Contract V1.0 已完成，RG-05 更新为 `Passed`。本次只同步可变项目状态，不修改 V1.0 的规划范围、退出条件、Evidence 语义或实施授权边界。
