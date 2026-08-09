# OmniFocus-MCP v2 Project Control Log

> 本日志只记录会改变项目方向、范围、基线、门禁或主要风险处理方式的管控事件。它不是代码变更日志、设计细节清单或当前状态页。
>
> 证据标记：`Confirmed Fact` 表示可由仓库或 Git 直接核对的事实；`Explicit Decision` 表示已由用户明确接受并写入正式文档的决定；`Codex Judgment` 表示基于证据形成的项目管控判断，不代表用户决定。

## PCR-001 — 完成 v1 As-Is 静态审计并识别重构控制边界
- Date: 2026-08-06
- Phase: Discovery / As-Is Audit
- Type: Situation
- Status: Closed

### Situation

当前生产系统已经具备严格 schema、canonical identity、Ledger、共享 mutation lock、exact readback、verification 和保守错误语义，但 Domain、Application 与 Infrastructure 职责混合，且 legacy、实验和发布产物边界存在长期维护风险。

### Judgment

重构不能以目录搬迁或 generic CRUD 统一为目标。后续无论采用迁移还是绿地路线，都必须继承已验证的事实语义和 mutation 安全边界，并重新证明依赖方向、执行边界和发布可达性。

### Decision / Control Action

将审计结论作为 v2 方向选择和契约提取的历史输入，不把审计报告本身视为实施授权或未来架构规范。

### Basis

- `Confirmed Fact`：静态审计记录了生产 surface、安全资产、结构性问题、验证结果和未验证的运行时范围。
- `Codex Judgment`：这些发现足以要求先冻结契约和架构边界，再进入任何实施活动。

### Expected Effect

避免重构过程中丢失已经验证的安全语义，也避免把当前模块边界误当作目标架构。

### Follow-up Verification

未来每项继承契约必须由当前代码、测试、Accepted ADR 或独立 contract fixture 重新证明，不能只引用审计摘要。

### Evidence

- [架构与完全重构参考审计报告](../audits/ARCHITECTURE_REFACTOR_AUDIT_2026-08-06.md)，特别是第 1、4、5、11 节。
- [ADR-001：Domain-First 架构](../architecture/decisions/ADR-001-domain-first-architecture.md)。
- [ADR-005：AI Analysis 与 OmniFocus Mutation 分离](../architecture/decisions/ADR-005-ai-boundary.md)。
- [ADR-006：受控 create_task](../architecture/decisions/ADR-006-controlled-create-task-v1.md) 的 current-state summary 与安全契约。

## PCR-002 — 项目方向由迁移优先改为“架构归零、契约继承”
- Date: 2026-08-06
- Phase: Direction Setting
- Type: Decision
- Status: Accepted

### Situation

静态审计推荐以 migration-first 作为现实主路线，但项目目标随后明确为完全重构当前项目和已实现功能，不默认继承当前模块边界。

### Judgment

这是对实施方向的显式调整，而不是对审计事实的否定。As-Is 仍用于发现事实、提取契约和建立回归证据，但不再决定 v2 的目录、模块或 service 结构。

### Decision / Control Action

采用绿地重建方向：继承已确认的 OmniFocus 事实语义、AI 调用语义、已接受功能范围和安全边界；不自动继承偶然行为、未决设想或当前模块边界。

### Basis

- `Explicit Decision`：方向文档明确记录“项目选择：架构归零，契约继承”。
- `Confirmed Fact`：审计报告中的 migration-first 仍保留为历史建议和风险证据，不再是当前项目路线。

### Expected Effect

允许以清晰依赖边界重新设计 v2，同时保持对 v1 已验证契约的可追溯继承。

### Follow-up Verification

后续设计必须逐项说明哪些内容是 inherited contract、v2 evolution、candidate 或 deferred；不得以“重构”名义静默改变安全边界。

### Evidence

- [绿地重建架构方向](../design/GREENFIELD_ARCHITECTURE_DIRECTION_2026-08-06.md) 第 1～3 节。
- [架构审计](../audits/ARCHITECTURE_REFACTOR_AUDIT_2026-08-06.md) 第 6～8、11 节。

## PCR-003 — 建立 Phase 0 项目启动硬门禁
- Date: 2026-08-07
- Phase: Phase 0 — Project Readiness
- Type: Gate
- Status: Hold

### Situation

当前 OmniFocus Tag 体系仍需大幅精简和整体维护，Persistent Priority 所依赖的 Tag 名称、层级、等级与互斥规则尚未建立稳定事实基础。

### Judgment

若在维护前冻结依赖 Tag 的 public schema、canonical IDs 或 Priority 契约，会把不稳定的个人数据结构固化到新架构中。

### Decision / Control Action

建立实施硬门禁。五项证据全部满足前，只允许研究、需求、架构、契约和只读文档工作；禁止 v2 实施计划、代码/脚手架、生产配置、真实 Canary 和任何自动 Tag 维护。

### Basis

- `Explicit Decision`：项目启动门禁已被正式写入并标记为“生效中的实施硬门禁”。
- `Confirmed Fact`：当前记录中没有用户完成维护、维护后 fresh Tag facts 或已接受 Priority Tag contract 的证据。

### Expected Effect

使事实依赖型设计建立在维护后的真实 OmniFocus 状态上，并防止设计工作被误解为实施授权。

### Follow-up Verification

仅在用户明确确认维护完成、重新只读获取 Tag facts、记录未知项并冻结 Priority Tag contract 后重新评审门禁；门禁开启仍不自动授权实施。

### Evidence

- [Project Entry Criteria](../v2/PROJECT_ENTRY_CRITERIA.md) 第 2、4～7 节。
- [Product Requirements Baseline](../v2/PRODUCT_REQUIREMENTS_BASELINE.md) UR-07 与第 10 节。

## PCR-004 — 冻结 Product Requirements Baseline V1.0
- Date: 2026-08-07
- Phase: Requirements Baseline
- Type: Control
- Status: Frozen

### Situation

早期需求内容混合了用户价值、响应策略、产品原则和当前项目门禁，难以长期作为需求判定依据。

### Judgment

需求应分别回答用户需要什么、产品不能违反什么、质量应达到什么；当前重构何时可以开始应由独立项目门禁控制。

### Decision / Control Action

冻结 Product Requirements Baseline V1.0：以 UR-01～UR-07、PP-01～PP-05、QR-01～QR-05、Secondary Capabilities、Non-goals 及 v1/v2 边界作为正式需求输入。后续架构和设计不得静默改变这些内容。

### Basis

- `Explicit Decision`：文档状态为 Frozen Product Requirements Baseline，冻结日期为 2026-08-07。
- `Confirmed Fact`：冻结记录明确说明本轮是需求归位，不增加新的 User Requirement。

### Expected Effect

为后续架构、专项契约与验收提供稳定的用户价值和产品原则来源。

### Follow-up Verification

任何实质性需求变化必须记录原因、影响范围并更新基线版本；非规范性快速沟通图不得替代 UR、PP、QR 原文。

### Evidence

- [Product Requirements Baseline V1.0](../v2/PRODUCT_REQUIREMENTS_BASELINE.md) 第 0、7～10 节。
- [v2 文档导航](../v2/README.md)。

## PCR-005 — 将多任务创建定义为 v2 已接受的产品演进
- Date: 2026-08-07
- Phase: Requirements Baseline
- Type: Decision
- Status: Accepted

### Situation

用户的一次任务整理对话可能产生多个已明确并确认的任务，但 v1 当前受控创建契约不代表已经支持 batch creation。

### Judgment

用户价值应接受“一次会话持久化一个或多个任务”，同时必须避免把产品需求误写成现有能力事实，或在顶层架构中过早固定 multi-item 执行细节。

### Decision / Control Action

将多任务创建标记为 `v2 accepted product evolution`，并与 `v1 inherited capability` 分开。具体生命周期、顺序/批量执行、部分结果和 replay 规则交由 Mutation 专项设计评审。

### Basis

- `Explicit Decision`：UR-06 和 v1/v2 演进边界已正式接受多任务创建。
- `Confirmed Fact`：Product Requirements 明确说明该决定不能反向证明 v1 已支持 batch creation。

### Expected Effect

保留核心用户价值，同时避免顶层架构对尚未评审的执行策略作出承诺。

### Follow-up Verification

Mutation 专项必须重新证明逐项授权、身份绑定、幂等、停止规则、部分结果、Unknown Outcome 和写后验证语义。

### Evidence

- [Product Requirements Baseline V1.0](../v2/PRODUCT_REQUIREMENTS_BASELINE.md) UR-06、第 8～10 节。
- [Top-Level Architecture Baseline V1.0](../v2/TOP_LEVEL_ARCHITECTURE.md) 第 9 节。

## PCR-006 — 接受 Priority 双层语义并延后具体 Tag 契约
- Date: 2026-08-07
- Phase: Requirements Baseline / Project Readiness
- Type: Decision
- Status: Accepted with Gate Dependency

### Situation

Priority 既需要支持 AI 在当前分析中提出临时建议，也可能需要跨会话持久化；同时当前 Tag 体系尚未完成整理。

### Judgment

AI recommendation 不能冒充 OmniFocus fact，也不能自动产生 mutation。持久化 Priority 可以复用既有互斥 Tag 的受控创建路径，但具体 Tag 事实必须在维护后冻结。

### Decision / Control Action

接受两层语义：第一层是非持久化的 AI Priority recommendation；第二层仅在用户确认创建时映射到用户维护的既有互斥 Priority Tag。`flagged`、日期和其他属性保持独立；系统不得自动创建或维护 Priority Tag。

### Basis

- `Explicit Decision`：UR-07 是 Priority 正式语义和持久化规则的唯一来源。
- `Confirmed Fact`：exact path、canonical identity、等级和互斥规则仍受 Project Entry Criteria 门禁约束。

### Expected Effect

兼顾分析灵活性和跨会话持久性，同时避免污染事实模型或扩大 Tag mutation 权限。

### Follow-up Verification

用户维护完成后重新读取 Tag facts，并独立冻结 Persistent Priority contract；不得使用维护前缓存或旧 canonical IDs。

### Evidence

- [Product Requirements Baseline V1.0](../v2/PRODUCT_REQUIREMENTS_BASELINE.md) UR-04、UR-07、PP-02、PP-03。
- [Project Entry Criteria](../v2/PROJECT_ENTRY_CRITERIA.md) 第 2、3、6 节。

## PCR-007 — 建立三层边界、双主干与统一 Canonical Fact 位置
- Date: 2026-08-08
- Phase: Architecture Definition
- Type: Decision
- Status: Accepted

### Situation

v1 已验证 Domain-first 事实语义，但 As-Is mutation 路径存在 Domain、Application 和 Infrastructure 职责混合及事实解释漂移风险。

### Judgment

v2 需要用少量稳定边界回答系统由什么组成、谁依赖谁，以及 Read 与 Controlled Mutation 共享和分离什么，而不把顶层架构扩展为专项实现设计。

### Decision / Control Action

确立 Domain、Application、Adapter / Infrastructure 三层；Composition Root 负责跨层选择、实例化和 wiring，但不是第四业务层。Read 与 Mutation 拥有独立 use cases、public schema 和权限边界，共享 Domain-owned Canonical Facts、Canonical Read Port 和事实语义。Raw OmniFocus Data 必须在 Adapter 中验证和映射后才能进入 Domain。

### Basis

- `Explicit Decision`：这些规则已进入冻结顶层架构第 1～8 节。
- `Confirmed Fact`：ADR-001 与 v1 代码/测试提供事实语义继承依据；审计提供 As-Is 依赖问题证据。

### Expected Effect

消除事实语义双轨和外部技术向内泄漏，同时保持读取与写入权限边界独立。

### Follow-up Verification

未来源码依赖测试必须证明 Domain/Application 不依赖 concrete adapters 或外部技术，普通读取与 mutation readback 使用同一 Canonical Fact Semantics。

### Evidence

- [Top-Level Architecture Baseline V1.0](../v2/TOP_LEVEL_ARCHITECTURE.md) ARCH-02～ARCH-07、第 4～6 节。
- [ADR-001](../architecture/decisions/ADR-001-domain-first-architecture.md)。
- [架构审计](../audits/ARCHITECTURE_REFACTOR_AUDIT_2026-08-06.md) P1-01、P1-02。

## PCR-008 — 简化并冻结能力组合的顶层职责边界
- Date: 2026-08-08
- Phase: Architecture Definition
- Type: Decision
- Status: Accepted

### Situation

个人单机产品不需要复杂的多 Profile 配置体系，但仍需要区分代码允许进入生产组合的能力、启动时 gate 状态和本次进程实际暴露的能力。

### Judgment

仅使用 Runtime Gate 无法表达无需逐项 gate 的读取能力；仅依赖 MCP registration 又不足以形成 Application-time defense in depth。

### Decision / Control Action

由 code-owned `ProductionCapabilityManifest` 定义生产能力全集，`RuntimeGateSnapshot` 只表达需要 gate 的能力状态，Composition Root 计算 `ActiveCapabilitySet` 并据此注册 MCP，同时基于同一 immutable snapshot 创建并注入 `RuntimeCapabilityGuard`。Application 不信任 Inbound 对“能力已开启”的声明。

### Basis

- `Explicit Decision`：能力组合关系已进入冻结顶层架构 ARCH-08 和第 7 节。
- `Codex Judgment`：该模型在不引入动态配置系统的前提下保留 composition-time exposure control 与 application-time guard。

### Expected Effect

降低个人部署配置复杂度，并防止注册层或请求参数绕过写入 capability gate。

### Follow-up Verification

专项设计需定义具体 capability IDs、gate 名称和配置验证；实现需证明 snapshot 在进程生命周期内不可变，配置变更只在重启后生效。

### Evidence

- [Top-Level Architecture Baseline V1.0](../v2/TOP_LEVEL_ARCHITECTURE.md) ARCH-08、第 7～8 节。
- [系统架构与依赖信息全集](../v2/SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md) 第 11 节。

## PCR-009 — 将扩张后的系统架构文档冻结为信息全集并分流专项内容
- Date: 2026-08-08
- Phase: Architecture Governance
- Type: Deviation
- Status: Controlled

### Situation

原系统架构与依赖文档在持续评审中已超出顶层架构范围，混合了 ARCH 不变量、Mutation/Read/OPS 专项设计、候选方案、延后事项和研究证据。

### Judgment

继续把该文档当作单一规范会使候选细节被误读为已冻结契约；直接删除或重写又会破坏完整讨论语境和来源追溯。

### Decision / Control Action

将其冻结为 `Source of Extraction`，不把所有内容统一升级为规范。采用两个正交维度分类：内容归属为 ARCH / Mutation / Read / OPS，内容性质为 Invariant / Candidate / Deferred / Research Evidence。GitHub 调研只保留为研究证据，不构成依赖或规范正文。

### Basis

- `Explicit Decision`：信息全集的文档定位、冻结规则和分类规则已写入文档。
- `Confirmed Fact`：Top-Level Architecture 第 9、10 节明确把专项内容和研究证据排除在规范正文之外。

### Expected Effect

保留信息完整性与可追溯性，同时防止顶层架构、候选实现和外部仓库经验发生规范性混淆。

### Follow-up Verification

后续每份专项文档必须明确所属类别和内容性质，并说明从信息全集提取了什么、没有提升什么。

### Evidence

- [系统架构与依赖信息全集 V0.1](../v2/SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md) 第 0 节及文内分类标记。
- [Top-Level Architecture Baseline V1.0](../v2/TOP_LEVEL_ARCHITECTURE.md) 第 9、10 节。
- [v2 文档导航](../v2/README.md)“冻结信息全集的使用规则”。

## PCR-010 — 冻结 Top-Level Architecture Baseline V1.0 并保持实施门禁关闭
- Date: 2026-08-08
- Phase: Architecture Baseline / Phase 0 — Project Readiness
- Type: Gate
- Status: Architecture Frozen; Implementation Hold

### Situation

从信息全集提取的精简顶层架构已经能够回答系统组成、三层职责、依赖方向、读写主干、Canonical Fact、能力组合和信任边界；Mutation、Read、OPS 的内部契约尚未冻结，项目启动门禁条件也尚未满足。

### Judgment

顶层架构已经具备冻结条件，但“架构已冻结”与“可以开始实施”是两个独立控制事实。

### Decision / Control Action

冻结 Top-Level Architecture Baseline V1.0 的第 1～8 节为 `ARCH / Invariant`。继续保持 Phase 0 实施门禁关闭；后续可以开展受控的专项设计和文档工作，但不得据此创建实施计划、代码脚手架、修改生产 surface 或执行真实 mutation。

### Basis

- `Explicit Decision`：顶层架构文档记录用户于 2026-08-08 明确接受并冻结 V1.0。
- `Confirmed Fact`：Project Entry Criteria 仍为生效中的实施硬门禁，且当前没有满足五项开启证据的记录。

### Expected Effect

为专项设计提供稳定、精简的架构不变量，同时维持对事实依赖型实现和生产变更的 fail-closed 控制。

### Follow-up Verification

在冻结任何 Mutation、Read 或 OPS 专项基线前检查其不违反 Top-Level Architecture；只有 Entry Criteria 证据齐全并经过单独实施计划评审与授权后，才能改变 Implementation Hold。

### Evidence

- [Top-Level Architecture Baseline V1.0](../v2/TOP_LEVEL_ARCHITECTURE.md) 第 0、8、11 节。
- [Project Entry Criteria](../v2/PROJECT_ENTRY_CRITERIA.md) 第 2、6、7 节。
- [v2 文档导航](../v2/README.md)。

## PCR-011 — 将冻结的 v2 基线纳入 Git
- Date: 2026-08-08
- Phase: Baseline Versioning
- Type: Control
- Status: Closed

### Situation

Product Requirements、Project Entry Criteria、架构信息全集和 Top-Level Architecture 已在内容状态上冻结，但最初仍只存在于未跟踪工作区中，缺少 commit-level 的不可变引用。审计与绿地方向等历史输入也尚未进入 Git。

### Judgment

“已冻结”必须与“已版本化”区分。只有按决策阶段拆分并提交后，后续专项设计才能稳定引用确切基线，也才能明确追踪从 As-Is 审计到正式顶层架构的阶段变化。

### Decision / Control Action

按六阶段原子提交方案执行版本化。前五个 commit 分别承载 As-Is 审计、绿地方向、需求与项目门禁、架构信息全集、顶层架构与导航；本 PCR 与当前状态页作为第六个项目管控 commit。关闭“冻结 v2 文档尚未纳入 Git”的开放风险，但不改变 Phase 0 Implementation Hold。

### Basis

- `Explicit Decision`：用户接受六 commit 方案，并明确同意关闭版本化风险和新增 PCR-011。
- `Confirmed Fact`：前五个 commit 已存在于当前 `main` 历史，且每个 commit 的文件范围与批准的阶段拆分一致。

### Expected Effect

冻结需求和架构获得稳定 Git 证据，审计、方向选择、基线冻结和项目管控可以分别追踪；提交行为不会被误解为实施门禁开启或 production 变更。

### Follow-up Verification

核对六个 commit 的顺序、文件集合、工作树状态和相对链接；任何后续实质性基线修改仍需显式控制记录与版本更新。

### Evidence

- `573fc08` — `docs(audit): record v2 refactor architecture audit`
- `b436513` — `docs(design): record greenfield v2 architecture direction`
- `65e7bd6` — `docs(v2): freeze product requirements and entry gate`
- `29157b5` — `docs(v2): freeze architecture source of extraction`
- `319c756` — `docs(v2): freeze top-level architecture and navigation`
- `f96ab85` — `docs(control): establish v2 project control records`

## PCR-012 — 确认 OmniFocus 维护完成并将项目门禁转为等待明确开始指令
- Date: 2026-08-09
- Phase: Phase 0 — Project Readiness
- Type: Gate
- Status: Maintenance Confirmed; Awaiting Explicit Start Instruction

### Situation

用户已明确确认完成当前 OmniFocus Tag 的大幅度精简和整体维护，并已创建 Persistent Priority 候选 Tag `P1`、`P2`、`P3`。原 PCR-003 与 PCR-010 记录的“等待用户完成维护”状态因此不再代表当前控制状态。

### Judgment

用户确认足以关闭维护等待项，但不等于仓库已经通过维护后的 fresh read 取得 exact canonical identities、层级和互斥规则。项目可以从“Maintenance Hold”转为等待用户主动开始，但不得把该状态转换解释为已具备 P2 代码实施授权。

### Decision / Control Action

将当前硬门禁修正为 `Awaiting Explicit Start Instruction`。收到明确开始指令后，首先执行只读 Tag/Priority preflight，核对 canonical facts 并冻结 Persistent Priority Tag contract；随后才能按 Read Walking Skeleton Readiness Plan 推进专项合同、工程基线、验收矩阵与 Readiness Review。

明确开始指令只允许项目离开等待状态并启动 preflight。P2 仍须经过 `Implementation Readiness Review = Ready`、逐文件实施计划评审和用户对该计划的明确授权。

### Basis

- `Explicit Decision`：用户于 2026-08-09 明确确认 Tag 精简、OmniFocus 维护以及 `P1`、`P2`、`P3` 创建均已完成，并要求硬门禁改为等待其明确开始指令。
- `Confirmed Fact`：当前仓库未保存维护后 fresh Tag facts、exact canonical identities 或已接受的 Priority exclusivity contract，因此这些项目只能标记为 preflight pending。

### Expected Effect

项目不再重复要求用户完成已经完成的维护，同时继续防止未经核对的 personal-vault identity 被固化为架构或 mutation 契约，并保持“准备就绪、项目开始和代码授权”三个控制事实相互独立。

### Follow-up Verification

收到明确开始指令后，重新只读获取 `P1`、`P2`、`P3` 及相关 Tag facts，记录未知项，冻结 Persistent Priority Tag contract，并更新 RG-05 和当前状态页。不得使用维护前缓存、旧对话或旧 canonical IDs 代替 fresh read。

### Evidence

- [Project Entry Criteria](../v2/PROJECT_ENTRY_CRITERIA.md) 第 2、3、6、7 节。
- [Project Control Status](./PROJECT_CONTROL_STATUS.md) Current Phase、Baselines / Gates 与 Next Control Point。
- Git `8341125` — `docs(v2): record completed OmniFocus maintenance and update entry gate`。

## PCR-013 — 冻结 Read Walking Skeleton Readiness Plan 与 v2 Project Roadmap V1.0
- Date: 2026-08-09
- Phase: Planning Baseline
- Type: Control
- Status: Frozen

### Situation

Read Walking Skeleton 的实施准备路径和 v2 全项目阶段规划已经完成评审。两份草案此前尚未冻结，且路线图中的 `Project Entry → P2` 表达可能被误读为门禁通过即获得实施授权；P4 标题也可能被误读为安全核心已经实现。

### Judgment

两份规划已经足以作为后续专项设计和项目控制的稳定输入，但必须显式区分 planning baseline、readiness evidence、implementation authorization 和 implementation acceptance evidence。路线图节点名称也必须准确表达 P4 仍是设计与契约冻结阶段。

### Decision / Control Action

冻结：

- `Read Walking Skeleton Implementation Readiness Plan V1.0`；
- `OmniFocus-MCP v2 Project Roadmap V1.0`。

路线图在 Project Entry 与 P2 之间显式加入 Implementation Readiness Review、实施计划评审和用户明确授权；P4 更名为 `Controlled Mutation 专项设计与安全核心契约冻结`。

### Basis

- `Explicit Decision`：用户于 2026-08-09 接受并要求冻结两份规划，同时明确要求修正 Project Entry 的授权含义和 P4 标题。
- `Confirmed Fact`：Readiness Plan 已定义 Scoped Test Contract、v2 Read dependency closure、两类 Evidence 和 Tool Surface Progressive Freeze，但尚未完成 WP-02～WP-05，也未产生代码验收证据。

### Expected Effect

后续工作可以按稳定阶段和证据门禁推进，不会因为规划冻结、Project Entry 通过或 Acceptance Matrix 已定义而提前宣称代码已授权、已实现或已验收。

### Follow-up Verification

两份冻结文件已分别纳入可追踪 Git commit，当前状态页同步记录其哈希。任何实质性路线或 readiness 变化仍必须记录原因、影响并更新对应版本。

### Evidence

- [Read Walking Skeleton Implementation Readiness Plan V1.0](../v2/plans/READ_WALKING_SKELETON_IMPLEMENTATION_READINESS_PLAN.md) 第 5、8～11 节。
- [V2 Project Roadmap V1.0](../v2/plans/V2_PROJECT_ROADMAP.md) 第 2～4、6、7 节。
- Git `af830af` — `docs(v2): freeze read walking skeleton readiness plan`。
- Git `ae9a56e` — `docs(v2): freeze project roadmap and navigation`。

## PCR-014 — 完成 Priority fresh-read preflight 并冻结 Persistent Priority Tag Contract V1.0
- Date: 2026-08-09
- Phase: Phase 0 — Project Readiness
- Type: Gate / Contract
- Status: Completed / Contract Frozen

### Situation

用户已经完成 OmniFocus Tag 精简、整体维护以及 `Priority / P1|P2|P3` 创建，但 PCR-012 仍将 exact canonical identities、完整层级、Active 状态和互斥关系保留为启动后只读 preflight。用户随后明确要求执行 fresh Tag facts 读取、三项 identity 核对并冻结 Persistent Priority Tag Contract。

### Judgment

用户声明不能替代当前 OmniFocus 事实，但现有 `personal-production` `search_tags` 路径能够在不运行 mutation 的前提下返回 canonical ID、完整 root-to-self path、native status、direct child set 和 mutual-exclusion facts，并对 raw schema、unknown status、duplicate identity、orphan、self-parent 和 hierarchy cycle 执行 fail-closed 校验。

### Decision / Control Action

通过现有只读 `search_tags` 路径查询 `P1`、`P2`、`P3` 和父节点 `Priority`，覆盖 Active、On Hold、Dropped 三种状态。查询证实：

- `Priority` 是 Active root Tag；
- 其直接子项恰好为 Active 的 `P1`、`P2`、`P3`；
- `Priority.childrenAreMutuallyExclusive=true`；
- 三个等级均唯一命中、无截断，并属于同一个互斥组。

据此冻结 `Persistent Priority Tag Contract V1.0`，包含等级语义、canonical binding、互斥规则、AI recommendation/persistence 边界、fresh-read revalidation 和 drift fail-closed 条件。

### Basis

- `Explicit Decision`：用户明确要求只读获取维护后的 Tag facts、核对 `P1/P2/P3` 并冻结契约。
- `Runtime Evidence`：四次只读查询均成功；`P1/P2/P3` 各 matched 1 / returned 1 / truncated false，`Priority` matched 4 / returned 4 / truncated false。
- `Confirmed Fact`：查询只调用 `readTags → adaptRawTagSnapshot → searchTags`，未调用 mutation Tool，未创建、修改或删除 OmniFocus 数据。

### Expected Effect

关闭 Project Entry 中 Persistent Priority exact identity、层级、等级和 exclusivity 的事实缺口，同时避免把本次 canonical IDs 误解为长期 mutation authorization。后续 Read 设计不再受该事实缺口阻塞；任何未来真实创建仍须 fresh read 和 exact readback。

### Follow-up Verification

契约及当前状态更新已纳入 Git。若 Priority Tag 的 name、path、status、identity、parent、direct child set、互斥设置或等级语义变化，必须重新执行 preflight 并更新契约版本。

### Evidence

- [Persistent Priority Tag Contract V1.0](../v2/contracts/PERSISTENT_PRIORITY_TAG_CONTRACT.md) 第 2～9 节。
- [Project Entry Criteria](../v2/PROJECT_ENTRY_CRITERIA.md) 第 2、3、6、7 节。
- `src/utils/omnifocusScripts/readTags.js`
- `src/tools/primitives/readTags.ts`
- `src/domain/tag/tagAdapter.ts`
- `src/domain/tag/searchTags.ts`
- Git `95c3437` — `docs(v2): freeze persistent priority contract and sync project state`。

## PCR-015 — 同步全部 v2 文档的 Project Entry 当前状态
- Date: 2026-08-09
- Phase: Documentation Governance / Phase 0 — Project Readiness
- Type: Control
- Status: Closed

### Situation

Persistent Priority preflight 完成后，Project Entry Criteria、专项契约和 Project Control Status 已反映最新事实，但冻结的 Readiness Plan、Project Roadmap 与 v2 导航仍保留“等待明确开始 / preflight pending”等可变状态文字。System Architecture Source of Extraction 第 20 节也保留冻结日的历史门禁状态。

### Judgment

冻结基线的规范结构与历史提取快照不得因状态推进被静默重写，但明确标为“当前状态”的文字必须与权威 Project Control Status 一致。Source of Extraction 按冻结规则不能修改，应由导航明确说明其历史状态不参与当前门禁判断。

### Decision / Control Action

全量核对 `docs/v2/` 下 8 份 Markdown，并执行以下同步：

- Readiness Plan：RG-05 更新为 `Passed`，当前控制点改为等待 scoped Read design；
- Project Roadmap：Project Entry 更新为 `Completed`，总览图和下一控制点同步；
- v2 README：增加 Persistent Priority Tag Contract 导航，并明确 Source of Extraction 第 20 节是历史快照；
- Project Entry Criteria：移除仍把“等待开始指令”描述为当前状态的示例；
- Product Requirements、Top-Level Architecture 和 Source of Extraction 的冻结规范内容保持不变。

此次状态同步不改变 Readiness Plan V1.0 或 Roadmap V1.0 的规划范围、阶段结构、Evidence 语义、P2 授权链或 Tool Surface Progressive Freeze。

### Basis

- `Explicit Decision`：用户要求优先确认所有 V2 文档均同步到当前内容状态，确认无误后提交并推送全部 commit。
- `Confirmed Fact`：8 份 V2 Markdown 的相对链接、状态断言、占位符与尾随空白检查全部通过。
- `Governance Rule`：Source of Extraction 冻结后仅允许非语义修复，因此通过 README 标注历史状态边界，不修改其第 20 节。

### Expected Effect

维护者从 v2 README、Project Entry、Readiness Plan、Roadmap 或 Project Control Status 进入时，都会得到同一当前结论：Project Entry preflight 已完成，Persistent Priority Contract 已冻结，下一控制点是 scoped Read design，P2 代码仍未授权。

### Follow-up Verification

未来 Project Entry、Readiness Gate 或当前控制点变化时，应同步检查 README、Readiness Plan、Roadmap 和 Project Control Status；冻结信息全集的历史状态继续由导航边界说明，不回写历史快照。

### Evidence

- [v2 文档导航](../v2/README.md)。
- [Project Entry Criteria](../v2/PROJECT_ENTRY_CRITERIA.md)。
- [Read Walking Skeleton Implementation Readiness Plan V1.0](../v2/plans/READ_WALKING_SKELETON_IMPLEMENTATION_READINESS_PLAN.md)。
- [V2 Project Roadmap V1.0](../v2/plans/V2_PROJECT_ROADMAP.md)。
- Git `95c3437` — `docs(v2): freeze persistent priority contract and sync project state`。
