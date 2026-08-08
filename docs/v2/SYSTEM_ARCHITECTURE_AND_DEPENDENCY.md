# OmniFocus-MCP v2 系统架构与依赖信息全集

| 项目 | 内容 |
|---|---|
| 版本 | V0.1 |
| 日期 | 2026-08-07 |
| 冻结日期 | 2026-08-08 |
| 状态 | 已冻结——信息全集 / Source of Extraction（提取源） |
| 架构方向 | TypeScript 单进程模块化单体，Ports / Adapters，Domain-first |
| 适用范围 | OmniFocus-MCP v2 的系统组成、分层、依赖方向、读写主干、Canonical Fact 与受控写入安全核心 |

## 0. 文档定位

本文以已冻结的 [Product Requirements Baseline V1.0](./PRODUCT_REQUIREMENTS_BASELINE.md) 为正式需求输入，回答：

1. 系统由什么组成；
2. 各部分承担什么职责；
3. 谁可以依赖谁；
4. Read 与 Controlled Mutation 两条主干共享什么、分开什么；
5. 写入安全核心如何跨层分配职责；
6. Canonical OmniFocus Fact 位于哪里，Raw OmniFocus Data 如何进入统一事实语义；
7. GitHub 生态调研中的哪些思想被采用，哪些明确不采用。

本文现已冻结为 OmniFocus-MCP v2 架构设计阶段的**信息全集 / Source of Extraction（提取源）**。它保存当前阶段已经讨论过的顶层架构方向、安全不变量、读写策略、候选方案、延后事项、风险与研究依据，供后续较小、职责单一的正式文档提取使用。

冻结规则：

- 冻结的是当前信息快照，不是把本文所有内容统一升级为正式规范；
- 文中已经明确标注为候选、延后、风险或研究输入的内容，冻结后仍保持原有性质；
- 后续正式架构基线、契约、ADR、Adapter 设计和实施计划必须从本文按范围提取，并经过各自的明确评审与接受；
- 后续提取文档在其明确范围内承担规范职责，本文继续承担背景、追溯和完整信息来源职责；
- 冻结后不再向本文追加、删除或收敛设计内容；后续分类、接受、否决或替代关系通过独立的提取索引或专项文档记录；
- 仅允许不改变语义的链接、排版或笔误修复，并应保留可追溯记录。

本文不是：

- 当前生产能力说明；
- v2 实施计划；
- 代码、脚手架或目录迁移授权；
- public Tool Schema 冻结；
- Tunnel、LaunchAgent、生产 flag 或真实 OmniFocus mutation 授权。

当前 v1 生产事实仍以代码、注册测试、已接受 ADR、[PROJECT_STATUS.md](../PROJECT_STATUS.md) 和 [SOURCE_MAP.md](../SOURCE_MAP.md) 为准。本轮实施门禁仍由 [PROJECT_ENTRY_CRITERIA.md](./PROJECT_ENTRY_CRITERIA.md) 控制。

设计原则采用“架构归零、契约继承”：当前目录和模块边界不自动进入 v2；当前代码只用于提取已确认事实语义、安全不变量和差异验证证据。非规范性研究输入包括 [绿地重建架构方向](../design/GREENFIELD_ARCHITECTURE_DIRECTION_2026-08-06.md) 与 [架构重构审计](../audits/ARCHITECTURE_REFACTOR_AUDIT_2026-08-06.md)，两者不覆盖冻结需求或本文的新架构结论。

本文只新增两张架构图：系统运行架构图与源码依赖架构图。它们与产品需求文档中的快速沟通图共同构成当前三张核心图。

## 1. 架构决策摘要

v2 采用以下总体架构：

- 单个 TypeScript MCP Server 进程；
- 官方 MCP SDK 只存在于 MCP Inbound Adapter；
- v2 不保留 Profile 分支，使用代码内静态 `ProductionCapabilityManifest` 定义可进入生产组合的完整能力集合；
- mutation capability 由启动时冻结的 `RuntimeGateSnapshot` 过滤，Composition Root 与 Application runtime guard 使用同一份 snapshot；
- 系统按 Domain、Application、Adapter / Infrastructure 三层组织；
- Composition Root 负责组装，但不是第四个业务层；
- Read 与 Controlled Mutation 是两条独立 Application 主干；
- 两条主干共享 Canonical Facts、事实语义和 Canonical Read Port；
- mutation 使用独立的 Strict Mutation Port、安全流程、Domain-owned `OperationLedger`（操作账本）、`OperationStore`（操作存储）Port、锁和 operation-specific verifier；
- Raw OmniFocus 类型不得越过 OmniFocus Adapter；
- Domain 定义 Canonical Facts 与纯规则，Application 只消费 Canonical Facts；
- Application 负责 Runtime Capability Guard（运行时能力守卫）和 orchestration preconditions（编排前置条件）；Domain 负责 Pure Operation Policy（纯操作策略）与 Eligibility Rules（资格规则）；
- 写后验证必须通过与普通读取相同的 Canonical Read Port 和事实语义；
- 所有 OmniFocus bridge 调用通过一个受控技术执行器组件，但读取接口与写入接口保持分离；
- 系统不提供 generic CRUD、generic mutation executor、名称型 mutation 或不明确目标 fallback；
- ChatGPT/Codex 负责自然语言理解、分析和建议；MCP Server 不包含 server-side LLM。

## 2. 架构目标与质量属性

### 2.1 主要目标

- 让系统组成、责任归属和依赖方向可以被静态检查；
- 让 Domain 能够在没有 MCP SDK、OmniFocus、文件系统和进程执行器的情况下独立测试；
- 让所有读取入口对同一 OmniFocus 状态给出一致事实语义；
- 让所有写入只经过一个明确、可审计、fail-closed 的安全流程；
- 让单任务与多任务创建共享安全生命周期，但不泛化为 CRUD；
- 让 Tool 数量和模型上下文保持精简，同时不压缩领域语义和权限边界；
- 让个人单机部署保持低维护成本，不为未验证需求提前引入复杂基础设施。

### 2.2 优先质量属性

优先级从高到低为：

1. Domain correctness；
2. User authority 与受控 mutation；
3. Honest and verifiable outcome；
4. 事实语义稳定；
5. 数据最小化与隐私；
6. 上下文效率和少循环；
7. 延迟；
8. 个人维护成本。

性能优化不得越过前五项。系统不以降低一次 Tool 调用或一次进程调用为理由削弱授权、幂等、readback 或 Unknown Outcome 语义。

## 3. 系统边界

### 3.1 系统内部

本文所称 OmniFocus-MCP v2 系统包括：

- MCP Inbound Adapter；
- code-owned `ProductionCapabilityManifest`；
- immutable `RuntimeGateSnapshot` 与 snapshot-backed capability guard；
- strict request validation 与稳定 response envelope；
- Application Read Use Cases；
- Application Controlled Mutation Use Cases；
- Application Ports；
- Domain Canonical Facts、`OperationLedger` 状态语义与纯规则；
- OmniFocus Adapter 与 Raw Mapper；
- Controlled OmniFocus Executor；
- Application `OperationStore` Port 及其 Infrastructure concrete adapter；
- Mutation Lock；
- Clock、ID generator 与 redacted diagnostic sink；
- Composition Root 与最小运行配置。

### 3.2 外部系统

以下属于外部系统，不进入 Domain 或 Application：

- ChatGPT / Codex Web：自然语言理解、分析、规划和 recommendation；
- OpenAI Tunnel：远程 transport 与本地 MCP 连接；
- OmniFocus Mac App：事实来源与 mutation 最终执行对象；
- macOS automation environment：`osascript`、Omni Automation、进程和文件系统能力；
- 用户维护的 OmniFocus 数据，包括现有 Tag、Project、Perspective 与 Priority Tag 体系。

### 3.3 明确排除

- 无 Mac / 无 OmniFocus App 的 headless automation；
- 直连 Omni Sync Server；
- server-side LLM；
- Claude-specific extension；
- HTTP listener、多用户鉴权或面向分发的部署平台；
- generic CRUD、edit、move、reparent、complete 或 delete existing Task；
- 自动创建、整理或迁移 Tag；
- 为未测量性能问题引入 Swift/Rust daemon、消息队列或微服务。

## 4. 方案选择

### 4.1 采用：三层模块化单体 + Ports / Adapters

一个 TypeScript 进程内部保持严格模块边界。Domain 和 Application 通过纯类型、纯规则与 Ports 与外部世界隔离；MCP、OmniFocus、文件状态和进程执行都位于最外层。

优点：

- 部署和故障面最小；
- 依赖方向清楚且可静态测试；
- 适合个人使用和 AI 协助维护；
- 可以共享 Canonical Facts 与 mutation lifecycle，而不共享模糊权限；
- 保留未来替换 Adapter 或 State Store 的能力。

代价：

- 单进程内必须主动维护模块纪律；
- OmniFocus 外部调用仍可能阻塞或产生 Unknown Outcome；
- 需要建立依赖边界测试，防止时间久后重新耦合。

### 4.2 不采用：MCP Handler 直接调用 OmniFocus 脚本

该方案代码最少，但会把 request schema、OmniFocus 语义、脚本执行、错误转换和 mutation 安全重新混入 handler。它无法可靠保证多入口事实一致，也会使每个 mutation 复制 `OperationLedger`、`OperationStore`、锁和 readback 流程。

### 4.3 不采用：多进程或微服务拆分

将 Read、Mutation、OperationStore 或 Executor 拆成独立服务，可以形成更强进程隔离，但会增加部署、鉴权、IPC、版本协调和恢复复杂度。当前个人单机规模没有证据证明这些成本必要。

### 4.4 选择结论

采用 4.1。模块化单体不是“所有代码互相可见”，而是通过构建、lint 或 dependency tests 强制三层依赖方向。未来若实测证明某个外部执行组件需要进程隔离，可以在不改变 Application Port 的前提下替换 Adapter，不提前改变本设计。

## 5. 图 2：系统运行架构

本图表达运行时请求、事实和安全流程。箭头表示运行时调用或数据流，不表示 TypeScript import 方向。

```mermaid
flowchart LR
    subgraph EXT["外部系统"]
        AI["ChatGPT / Codex Web<br/>自然语言、分析与建议"]
        TUN["OpenAI Tunnel"]
        OF["OmniFocus Mac App"]
    end

    subgraph OUTER["Adapter / Infrastructure"]
        MCP["MCP Inbound Adapter<br/>SDK / Transport / Schema / Route"]
        OFA["OmniFocus Adapter<br/>Raw validation / mapping"]
        EXEC["Controlled OmniFocus Executor"]
        STATE["Infrastructure Adapters<br/>Gate Snapshot / OperationStore / Lock / Clock / Audit"]
    end

    subgraph APP["Application"]
        READ["Read Use Cases"]
        MUT["Controlled Mutation Use Cases"]
        SAFE["Mutation Safety Coordinator"]
        RP["Canonical Read Port"]
        WP["Strict Mutation Port"]
        SP["Capability Guard（能力守卫） / OperationStore / Lock / Clock / Audit Ports"]
    end

    subgraph DOMAIN["Domain"]
        SEM["Fact Semantics<br/>pure normalization rules"]
        FACT["Canonical OmniFocus Facts"]
        RULES["Pure Operation Policy（纯操作策略） / Eligibility（资格规则）<br/>Verification Rules"]
        LEDGER["OperationLedger（操作账本）<br/>State / Evidence / Transitions / Outcome"]
    end

    AI --> TUN --> MCP
    MCP --> READ
    MCP --> MUT

    READ --> RP
    MUT --> SAFE
    SAFE --> RP
    SAFE --> WP
    SAFE --> SP --> STATE
    SAFE --> RULES
    SAFE --> LEDGER

    RP --> OFA
    WP --> OFA
    OFA <--> EXEC
    EXEC <--> OF

    OFA -- "FactEvidence" --> SEM
    SEM --> FACT
    FACT --> READ
    FACT --> RULES
    RULES --> SAFE
    LEDGER --> SAFE

    READ -. "read result" .-> MCP
    SAFE -. "outcome" .-> MUT
    MUT -. "mutation result" .-> MCP
```

关键解释：

- ChatGPT/Codex 产生 recommendation，但只有明确的 structured mutation command 才能进入 Controlled Mutation Use Case；
- MCP Tool 是否暴露由 Composition Root 根据 `ProductionCapabilityManifest` 与启动时冻结的 `RuntimeGateSnapshot` 共同决定；
- `ProductionCapabilityManifest` 属于 Composition Root 的启动期输入，不属于 MCP Inbound Adapter；Inbound Adapter 只接收计算后的 `ActiveCapabilitySet` 并据此完成注册与路由；
- Inbound Adapter 只提供来自 server-controlled route 的 `capabilityId` 和已验证 payload；它不能证明该 capability 当前已开启；
- Controlled Mutation Use Case 必须通过 Application-owned `RuntimeCapabilityGuard`（运行时能力守卫）Port 再次校验，guard 的具体实现使用与注册阶段相同的 snapshot；
- MCP Adapter 不解释 OmniFocus 领域事实；
- Read Use Case 和写后 readback 都通过 Canonical Read Port；
- Strict Mutation Port 只表达有限、显式的 mutation command；
- OmniFocus Adapter 可以同时实现 Read Port 和 Mutation Port，但两个接口、权限和测试必须分开；
- Executor 是共享技术组件，不理解 Task、Project、Priority、授权或 `OperationLedger`；
- Raw Data 在 OmniFocus Adapter 内被严格验证并映射成 Domain-owned `FactEvidence`，之后才进入事实语义；
- `mutation outcome` 只有在 `OperationLedger` 与 verifier 允许的状态下才能返回。

## 6. 三层职责

### 6.1 Domain：纯事实与纯规则

Domain 拥有：

- Canonical identity 与对象类型；
- Task、Project、Tag、Completion、Hierarchy 等 Canonical Facts；
- date、status、flagged、completion、kind 和 hierarchy 的事实语义；
- `direct / effective / source` 与 unknown / missing 表达；
- Domain-owned `FactEvidence` 输入契约；
- operation-specific Pure Operation Policy（纯操作策略）；
- destination、Tag、parent 等 Eligibility Rules（资格规则）；
- operation-specific verification diff；
- `OperationLedger`（操作账本）的权威安全状态、最小恢复证据、terminal tombstone（终止墓碑记录）、合法状态转换和 mutation outcome 语义；
- 不含 AI recommendation 的稳定事实模型。

Domain 不得：

- import Application、MCP SDK、Tool definition、OmniFocus script 或 Adapter；
- 读取文件、环境变量或系统时间；
- 启动进程、获取锁、写日志或访问网络；
- 通过 `OperationStore` 持久化 `OperationLedger`；
- 判断 capability 是否部署或 Runtime Gate 是否开启；
- 编排 intent binding、`OperationStore`、锁、Adapter 调用或流程阶段；
- 产生 AI priority、risk、stalled 或 health 判断；
- 接受 Raw OmniFocus API/JXA 类型。

所有需要时间、随机 ID 或外部状态的纯规则，必须由调用方传入明确值，不能在 Domain 内隐式获取。

### 6.2 Application：用例编排与安全流程

Application 拥有：

- Read Use Cases；
- Controlled Mutation Use Cases；
- AI-facing 稳定 projection 的编排；
- confirmed creation intent 的规范化与绑定；
- fresh identity binding 与 preflight 调度；
- routed capability identity（路由能力标识）校验与 `RuntimeCapabilityGuard`（运行时能力守卫）调用；
- intent binding、`OperationLedger` 当前状态、锁和流程阶段等 orchestration preconditions（编排前置条件）的判断与调度；
- idempotency reservation、mutation lock、execute、readback、verify、finalize 流程；
- operation 与 item 的生命周期编排；
- Canonical Read Port、Strict Mutation Port、`RuntimeCapabilityGuard`（运行时能力守卫）、`OperationStore`（操作存储）、Lock、Clock、ID generator 和 Diagnostic Port；
- 稳定 Application Error / Outcome envelope。

Application 可以依赖 Domain，但不得依赖：

- MCP SDK 类型；
- `osascript`、JXA 或 Omni Automation API；
- `fs`、具体文件路径或 SQLite driver；
- 具体 lock、executor 或 logger；
- Tunnel 或 LaunchAgent 配置。

在 policy / eligibility 分工上，Application 只回答“这个 capability 当前是否开放、流程前置条件是否满足”，并根据 Domain 返回的 typed decision（类型化判定结果）继续或停止流程。Application 不得重新实现 operation、destination、Tag、parent 或字段组合是否合法等领域规则。

Application 通过 `OperationStore` 加载和持久化 `OperationLedger`，但不得自行定义第二套状态机、改变合法状态转换或把持久化成功等同于 mutation 成功。

### 6.3 Adapter / Infrastructure：外部系统和技术实现

该层内部划分为四类职责。

#### Inbound Adapter

- MCP transport 与官方 SDK；
- 使用 Composition Root 提供的 `ActiveCapabilitySet` 注册 Tool；
- Tool registration；
- advertised JSON Schema 与 protocol error；
- 从 server-controlled MCP route 提供 `capabilityId`，并将 wire request 转换为 Application command；
- Application outcome 到稳定 MCP response 的转换。

Inbound Adapter 提供的 `capabilityId` 只表示“请求被路由到哪项 capability”，不是“该 capability 当前已开启”的授权证据。`capabilityId` 不得成为用户可在 request payload 中任意填写或覆盖的字段。

#### OmniFocus Adapter

- 生成有限的 Omni Automation/JXA request；
- 对 Raw result 做 strict schema validation；
- 把 Raw 类型映射为 Domain-owned `FactEvidence`；
- 实现 Canonical Read Port 和 Strict Mutation Port；
- 在 OmniFocus 侧执行 filter、sort、projection、limit；
- 不定义 AI-facing 事实语义。

#### Infrastructure Adapters

- `FileOperationStore` / `SqliteOperationStore` 等 `OperationStore` concrete adapter；
- mutation lock / concurrency-control（并发控制）实现；
- Clock、ID generator；
- redacted diagnostic sink；
- 配置、文件权限和原子写入；
- 可替换的本地存储实现。

如果具体 Store 未来采用 append-only（仅追加）存储，只能作为 concrete adapter 的内部实现细节；第一版不定义独立的 Journal Port、权威状态模型或顶层架构组件。

#### Composition Root

- 导入并验证 code-owned `ProductionCapabilityManifest`；
- 在启动时读取 gate 配置，生成并冻结 `RuntimeGateSnapshot`；
- 根据 Manifest 与 snapshot 计算 `ActiveCapabilitySet`；
- 创建 concrete adapters；
- 创建 snapshot-backed `RuntimeCapabilityGuard`（基于快照的运行时能力守卫）并注入 mutation use cases；
- 把 ports 与 use cases 组装；
- 只注册 `ActiveCapabilitySet` 中的有限 MCP capabilities；
- 在启动阶段验证必要配置；
- 不包含领域规则或 mutation lifecycle。

Composition Root 不是第四个业务层。它是唯一允许同时 import Domain、Application 和 concrete Adapter 的组装位置。

`RuntimeGateSnapshot` 在整个进程生命周期内 immutable。修改 gate 配置后，必须重新启动 MCP Server 才能生效；第一版不提供动态配置监听或无重启 kill switch。

## 7. 图 3：源码依赖架构

本图箭头表示源码依赖：`A --> B` 表示 A 可以 import B。它不表示运行时请求方向。

```mermaid
flowchart TB
    subgraph COMPOSE["Composition"]
        ROOT["Composition Root<br/>Manifest / Immutable Gates"]
    end

    subgraph OUTER["Adapter / Infrastructure"]
        IN["MCP Inbound Adapter"]
        OFA["OmniFocus Adapter"]
        ST["Gate / OperationStore / Lock / Audit Adapters"]
        EXE["Controlled Executor"]
    end

    subgraph APP["Application"]
        UC["Use Cases / Safety Coordinator"]
        PORTS["Application Contracts / Ports<br/>including RuntimeCapabilityGuard（运行时能力守卫） / OperationStore"]
    end

    subgraph DOMAIN["Domain"]
        DOM["Canonical Facts / OperationLedger / Pure Rules"]
    end

    subgraph DEPS["External Dependencies"]
        SDK["Official MCP SDK"]
        BRIDGE["osascript / Omni Automation"]
        OS["Filesystem / macOS Runtime"]
    end

    ROOT --> IN
    ROOT --> UC
    ROOT --> OFA
    ROOT --> ST
    ROOT --> EXE

    IN --> UC
    IN --> SDK

    UC --> PORTS
    UC --> DOM
    PORTS --> DOM

    OFA --> PORTS
    OFA --> DOM
    OFA --> EXE
    ST --> PORTS

    EXE --> BRIDGE
    ST --> OS
```

### 7.1 允许依赖

| 发起方 | 可以依赖 |
|---|---|
| Domain | 标准语言能力、无副作用的最小基础类型 |
| Application Use Cases | Domain、Application Contracts / Ports |
| Application Ports | Domain types |
| MCP Inbound Adapter | Application public contracts、官方 MCP SDK |
| OmniFocus Adapter | Application Ports、Domain `FactEvidence` / facts、Controlled Executor |
| Gate / OperationStore / Lock / Audit Adapter | 对应 Application Ports、Domain `OperationLedger` types、启动时 gate 配置与操作系统技术依赖 |
| Composition Root | 所有需要组装的模块和 concrete adapters |

`OmniFocus Adapter → Controlled Executor` 是本文明确允许的单向技术依赖。Controlled Executor 由 Composition Root 选择、实例化并注入 OmniFocus Adapter；Executor 不得反向依赖 OmniFocus Adapter、Application、Domain 或 MCP Adapter，也不得决定用户授权、mutation policy、重试或 outcome。

### 7.2 禁止依赖

- Domain → Application；
- Domain → MCP SDK、Tool、Adapter、Infrastructure；
- Application → MCP SDK；
- Application → concrete OmniFocus Adapter；
- Application → filesystem、SQLite、`osascript` 或具体锁实现；
- MCP Adapter → concrete OmniFocus Adapter 或 State Adapter；
- OmniFocus Adapter → MCP Tool definition；
- State Adapter → Application Use Case implementation；
- 任何层通过全局 singleton 绕过 Port 与 Composition Root。

这些规则应由静态依赖测试验证，不能只依赖目录命名或维护者自觉。

## 8. 两条核心主干

### 8.1 Read 主干

Read 主干负责：

- 单个 Task / Project；
- Inbox、Today、Forecast、Flagged；
- 自定义 Perspective；
- Lean Snapshot；
- Completed history；
- Tag discovery；
- 后续精确 note detail。

逻辑流程：

1. Inbound Adapter 验证 read request；
2. Read Use Case 建立有限 QuerySpec 与 projection；
3. Canonical Read Port 执行查询；
4. OmniFocus Adapter 在外部进程边界前完成 filter、sort、projection 与 limit；
5. Raw result 被严格验证并映射为 `FactEvidence`；
6. Domain Fact Semantics 生成 Canonical Facts；
7. Application 生成当前场景需要的稳定、精简 projection；
8. MCP Adapter 返回结构化结果和继续读取信息。

Read 主干不持有 mutation gate、`OperationLedger` reservation 或 mutation lock。只有明确、瞬态、确认未写入的读取失败可以执行有限重试。

### 8.2 Controlled Mutation 主干

Controlled Mutation 主干第一阶段只服务已接受的有限创建能力：

- 创建一个 Task；
- 在一次用户确认中创建一个或多个 Task；
- 已接受、结构固定的 Project Skeleton 作为 Secondary Capability。

它不接受 update、move、reparent、complete、delete、Tag creation 或 arbitrary topology。

逻辑流程：

1. Inbound Adapter 只把明确、operation-specific 的 structured command 交给 Application；
2. Inbound Adapter 从 server-controlled route 提供 `capabilityId`；Application 验证它与该 use case 固定声明的 required capability 一致；
3. Application 通过注入的 `RuntimeCapabilityGuard`（运行时能力守卫）校验该 capability 当前是否开启；
4. Application 把具体 payload、capability 与 creation intent 绑定；
5. 通过 Canonical Read Port fresh-read destination、Tag、parent 和冲突事实；
6. Domain 的 Pure Operation Policy（纯操作策略）与 Eligibility Rules（资格规则）根据 Strict Command（严格命令）和 freshly-read Canonical Facts 判定操作是否合法，并返回 typed decision（类型化判定结果）与稳定原因；
7. Application 通过 `OperationStore` 取得或初始化权威 `OperationLedger`，并遵守 Domain 定义的状态转换规则；
8. 建立必要的 concurrency control（并发控制），并在最终写入判断前完成 freshness 与 preflight；
9. 在跨越外部 write boundary（写入边界）前，持久化足以支持幂等、恢复和诚实结果判定的 `OperationLedger` 状态与证据；
10. 通过 Strict Mutation Port 执行有限命令，并捕获 canonical identity 与最小恢复证据；
11. 通过同一个 Canonical Read Port exact readback；
12. 使用 operation-specific verifier 比较 requested 与 actual Canonical Facts，并由 Domain 产生合法的 `OperationLedger` transition 与 outcome classification（结果分类）；
13. Application 通过 `OperationStore` 持久化分类后的状态，并返回诚实、可采取下一步行动的 mutation outcome。

以上是写入安全的因果阶段和顶层不变量，不是已经冻结的执行算法。本文不在此处决定 `OperationStore` 的具体调用次数、reservation key / digest 的表示、锁的数量与粒度、单任务与多任务的内部执行顺序、顺序执行或批量执行，以及某个 item 结果不确定后如何处理尚未尝试的 item。无论后续采用何种详细方案，都不得跳过 intent binding、capability guard、fresh facts、Domain policy、写前持久化安全边界、exact readback、verifier 和诚实 outcome。

具体采用单阶段 command、`prepare / commit` 或其他确认协议，不在本架构层冻结；但任何协议都必须把用户确认的具体 payload 与最终 mutation command 绑定，不能只依赖一个无内容约束的 `confirmed: true`。

### 8.3 共享与分离

| 范围 | Read 与 Mutation 是否共享 | 设计结论 |
|---|---|---|
| Canonical identity / object kind | 共享 | 只能有一套定义。 |
| Fact Semantics | 共享 | 普通读取和写后 readback 使用同一实现与 fixtures。 |
| Canonical Read Port | 共享 | mutation 不能建立私有简化 readback 通道。 |
| Raw validation / `FactEvidence` mapping | 共享 | 同一 OmniFocus Adapter 负责，但不同 QuerySpec 可有不同 projection。 |
| Controlled Executor | 共享技术组件 | 统一 timeout、buffer、encoding 和 process error；不统一业务权限。 |
| Application Use Case | 分离 | Read 与 Mutation 拥有不同输入、输出和生命周期。 |
| Public schema | 分离 | read discriminator 不得混入 mutation branch。 |
| Mutation Port | 分离 | 只能表达有限 typed command。 |
| `OperationLedger` / `OperationStore` / lock / idempotency | Mutation 独有 | 普通读取不预约或持久化 operation。 |
| User authorization / intent binding | Mutation 独有 | recommendation 或 read request 不能升级为授权。 |
| Verifier | 框架共享、规则分离 | 比较机制可共享，operation-specific fields 与 topology 必须独立。 |
| Error envelope | 顶层形态可共享 | `mayHaveWritten`、`retrySafe` 等只由 mutation outcome 提供。 |

共享的目标是消除事实漂移和重复安全流程，不是建立万能 use case、万能 query 或万能 mutation executor。

## 9. Canonical Fact 架构

### 9.1 正式位置

Canonical OmniFocus Facts 位于 Domain。Application Ports 可以返回 Domain facts；Inbound Adapter 只能接收 Application projection，不得接收 Raw facts。

Raw 到 Canonical 的唯一合法路径为：

```text
Raw OmniFocus Data
→ Adapter Raw Schema Validation
→ Adapter Raw Mapper
→ Domain-owned FactEvidence
→ Domain Fact Semantics
→ Canonical OmniFocus Facts
→ Application Projection
```

`FactEvidence` 是由 Domain 定义的中立输入契约，只表达构成事实所需的明确证据，不包含 JXA collection、AppleScript descriptor、SDK object 或未验证的任意 JSON。

### 9.2 Canonical Fact 不变量

- canonical identity 明确且带对象 namespace / kind；
- Project Root、Action Group、Leaf Action、Project 等类型不混淆；
- hierarchy 与 ownership 可被验证；
- date、flag、completion 等继承语义保留 `direct / effective / source`；
- unknown、missing、unsupported 与 known-empty 可区分；
- 同一事实在 entity、view、snapshot 和 readback 中具有一致含义；
- AI recommendation、priority inference、risk、stalled 和 health 不进入事实；
- projection 可以省略字段，但不能改变字段语义。

### 9.3 读写共用事实解释

写入返回的 Raw ID 或脚本文本不等于成功。Mutation Safety Coordinator 必须使用 Canonical Read Port 重新读取目标对象，并让 operation-specific verifier 比较 Canonical Facts。

禁止：

- mutation script 自己拼一个“简化事实对象”直接验证；
- 通过 title、note、date 或 name 猜测写入对象；
- 普通读取与 verifier 使用两套 date、Tag 或 hierarchy 解释；
- Adapter 把 Raw field 直接暴露为 MCP response；
- cache、旧对话或历史 search result 代替 mutation 前 fresh facts。

### 9.4 View 与 Projection

Inbox、Today、Forecast、Flagged、自定义 Perspective 和 Snapshot 是 Application read use cases / projections，不是第二套 Domain facts。

Application 可以：

- 选择字段；
- 聚合 count；
- 应用 hard limit；
- 提供 stable cursor；
- 生成 bounded note preview；
- 对 Canonical Facts 排序和分组。

Application 不可以改变 Canonical 字段含义或把 AI 判断写入 fact object。

## 10. 写入安全核心

### 10.1 定位

写入安全核心是一个逻辑边界，不是单一万能类。它由 Domain 纯规则、Application Safety Coordinator 与 Infrastructure Ports / Adapters 共同组成。

| 层 | 安全职责 |
|---|---|
| Domain | Pure Operation Policy（纯操作策略）、Eligibility Rules（资格规则）、canonical comparison、`OperationLedger` state / evidence / transition、outcome classification |
| Application | Runtime Capability Guard（运行时能力守卫）、orchestration preconditions（编排前置条件）、`OperationStore`、intent binding、fresh read、reservation、lock、execute、readback、verify、finalize 编排 |
| Infrastructure | concrete `OperationStore`、mutation lock / concurrency-control（并发控制）、clock、ID、executor、OmniFocus mutation 和 redacted audit 实现 |

### 10.2 必须存在的安全能力

- Strict Command Validation；
- Runtime Capability Guard（运行时能力守卫）Application Port；
- Orchestration Preconditions（编排前置条件）；
- Explicit Mutation Intent Binding；
- Fresh Identity Binder；
- Destination / Parent / Tag Eligibility Validator（资格校验器）；
- Domain-owned Pure Operation Policy（领域拥有的纯操作策略）；
- Domain-owned `OperationLedger`（操作账本）与 Terminal Tombstone（终止墓碑记录）；
- `OperationStore`（操作存储）Application Port；
- Mutation Lock / Concurrency Control（写入锁 / 并发控制）；
- Strict Mutation Port；
- Exact Readback；
- Operation-specific Verifier；
- Honest Outcome Classifier；
- Redacted Audit Evidence。

两类判断必须保持单向协作：Application 的 Runtime Capability Guard 与 Orchestration Preconditions 只判断“能力是否开放、流程是否可以继续”；Domain 的 Pure Operation Policy 与 Eligibility Rules 只判断“给定 Strict Command 与 Canonical Facts，这项操作在领域语义上是否合法”。Application 调用并遵守 Domain 判定，不复制其规则；Domain 不感知 capability、Gate、`OperationStore`、append-only 持久化、锁或具体 Adapter，但可以拥有纯粹的 `OperationLedger` 状态、证据与转换语义。

### 10.3 Outcome 语义

`OperationLedger` 的 outcome 语义至少区分：

| Outcome | 含义 | 默认后续行为 |
|---|---|---|
| `failed_before_write` | 有证据表明未越过写入边界 | 修正输入后可形成新的明确创建意图；原 operation 仍保留记录。 |
| `verified` | identity 已知且 exact readback 全部匹配 | replay 返回原结果，不产生第二次写入。 |
| `partial` | 已知发生部分写入或部分字段未满足 | 不自动补写；返回逐项事实和人工处置要求。 |
| `outcome_unknown` | 可能已经写入，但 identity 或结果无法可靠确认 | `mayHaveWritten=true`；不得自动重试或包装成新的创建意图。 |
| `replayed` | 同一创建意图已存在 operation 记录 | 返回已持久化状态或继续原恢复流程，不重复 mutation。 |

每个 outcome 必须提供稳定的 `mayHaveWritten` 与 `retrySafe` 语义。错误文字不能覆盖状态机事实。

### 10.4 多任务创建：顶层不变量与候选策略

一个用户确认可以对应一个包含 1..N 个 Task item 的 operation，这是已接受的产品能力。顶层架构只固定以下不变量：

- 只能尝试用户明确确认的 item；
- 每个已尝试 item 都必须保留足以支持 exact readback、replay safety（重放安全）和诚实 outcome 的 identity 与最小证据；
- 不宣称多个 OmniFocus object 之间存在原子事务；
- replay 或恢复不得重复创建已验证、部分写入或结果未知的 item；Unknown Outcome 不得通过新 key 或新的创建意图盲目重建；
- 最终结果必须提供 operation 级摘要与已尝试 item 的可验证结果，或提供具有同等判定能力的稳定结构。

以下内容属于详细设计候选，不是本文的架构基线：

| 决策点 | 候选方向 |
|---|---|
| validation granularity（校验粒度） | 整个 operation 写前一次性预检；或在保持整体约束的前提下逐 item 最终预检。 |
| execution strategy（执行策略） | 顺序执行；或能够保留逐 item 证据与失败边界的 bounded batch（有界批处理）。 |
| lock granularity（锁粒度） | operation-wide lock（操作级锁）；或经证明安全的分阶段 / item 级并发控制。 |
| Unknown Outcome 后续策略 | 停止所有尚未尝试 item；或只继续与未知结果相互独立且仍能精确绑定的 item。 |
| identity 与存储表示 | operation / item identity、digest、状态记录及其具体 schema。 |

作为首轮详细设计的安全候选，可以优先评估“顺序执行 + operation-wide lock + 遇到 Unknown Outcome 停止后续 item”；但这一偏好不使其成为当前顶层架构结论。候选方案必须经过独立 mutation contract / ADR、failure injection（故障注入）、replay proof（重放安全证明）及必要的延迟与调用次数测量后，才能升级为正式设计。无论最终选择哪种策略，都必须保持本节顶层不变量以及 `OperationLedger` / `OperationStore` 的职责边界。

### 10.5 `OperationLedger`、`OperationStore` 与锁

第一版只保留两个正式概念：

| 概念 | 位置 | 唯一职责 |
|---|---|---|
| `OperationLedger`（操作账本） | Domain | 定义 operation 的权威安全状态、最小恢复证据、terminal tombstone、合法状态转换和 outcome 语义。 |
| `OperationStore`（操作存储） | Application Port | 持久化与读取 `OperationLedger`，不自行决定状态转换是否合法。 |
| `FileOperationStore` / `SqliteOperationStore` | Infrastructure | `OperationStore` 的 concrete adapter（具体适配器），负责文件或数据库技术细节。 |

依赖与运行关系为：

```text
Application Use Case
        │
        ├─ 调用 Domain OperationLedger 纯状态规则
        │
        └─ 通过 OperationStore Port 持久化结果
                         │
                         ▼
              FileOperationStore
              或 SqliteOperationStore
```

正式边界：

- `OperationLedger` 不是持久化接口；
- `OperationStore` 不是第二套状态机；
- 第一版不定义独立 Journal Port、`journal.ts` 顶层模块或另一套权威状态；
- 如果具体 Store 采用 append-only（仅追加）存储，其 journal codec（日志编解码器）只能是 concrete adapter 的内部实现细节；
- Audit Log（审计日志）只用于诊断，不得替代 `OperationLedger`；
- Infrastructure 不得绕过 Domain 状态转换规则任意更新 `OperationLedger`；
- Application 只能通过 `OperationStore` 持久化 Domain 允许的状态转换。

以下文件名只表达概念责任，不冻结最终目录结构：

```text
domain/operation/operationLedger.ts
application/ports/operationStore.ts
adapters/state/fileOperationStore.ts
```

Application 依赖抽象 Ports，不选择存储技术。架构要求：

- reservation 在写入前通过 `OperationStore` durable（持久化）；
- write boundary 在调用外部 mutation 前通过 `OperationStore` durable；
- canonical identity 与恢复所需最小证据进入 `OperationLedger` 并可持久化；
- terminal tombstone 不被普通清理删除；
- production mutation 必须使用明确且可测试的 concurrency-control contract（并发控制契约）；具体 lock domain、数量、粒度与覆盖区间由后续 mutation 详细设计决定；
- `OperationLedger` 损坏、未知状态或 lock 所有权不明时 fail closed（默认拒绝）。

`FileOperationStore` 是符合个人单机目标的首选候选，`SqliteOperationStore` 是未来可替换实现；本设计不冻结具体文件布局、数据库技术或 append-only 存储格式。

## 11. MCP、Tool Surface 与 SDK 边界

### 11.1 Capability Manifest 与 Runtime Gates

v2 面向单一个人生产场景，不保留 `personal-production` / `upstream-full` 一类 Profile 分支。能力控制由三个概念完成：

- `ProductionCapabilityManifest`：代码内静态、可评审、可测试的 v2 生产能力全集。每个条目至少声明稳定 `capabilityId`、capability family、schema / handler binding、`requiresGate`，以及 gated capability 的 `requiredGate`；
- `RuntimeGateSnapshot`：Composition Root 在进程启动时从最小配置读取、严格验证并冻结的 gate 状态，只用于过滤需要 gate 的 capability；
- `ActiveCapabilitySet`：本次进程实际可以注册并调用的 capability 集合。

三者的语义边界不可互换：`ProductionCapabilityManifest` 是 v2 获准进入生产组合的能力全集，同时包含无需 Gate 和需要 Gate 的能力；`RuntimeGateSnapshot` 只记录本次进程启动时各 Gate 的冻结状态，不代表完整的 MCP capability surface；Composition Root 将两者合并计算为 `ActiveCapabilitySet`，后者才是本次 MCP Server 实际注册并开放的全部能力。

正式过滤规则为：

```text
ActiveCapabilitySet = {
  capability ∈ ProductionCapabilityManifest
  |
  capability.requiresGate == false
  OR gateSnapshot enables capability.requiredGate
}
```

因此，Manifest 是 v2 允许进入生产组合的全集，Gate 只能过滤其中声明为 `requiresGate == true` 的 capability。默认无逐项 gate 的 read capability 不需要虚构一个 `enabled read gate` 才能进入 active set。

Manifest、gate reference 或 gate value 无效时必须 fail closed。未进入 Manifest 的 legacy / upstream capability 不得因配置、旧模块存在或 handler 可导入而进入 v2 composition。

同一份 immutable `RuntimeGateSnapshot` 同时形成两道控制：

1. **Composition-time exposure control**：Composition Root 计算 `ActiveCapabilitySet`，MCP Inbound Adapter 只注册其中的 capability；disabled mutation capability 不注册；
2. **Application-time defense in depth（应用层纵深防御）**：每个 gated mutation use case 通过注入的 `RuntimeCapabilityGuard`（运行时能力守卫）Port 调用 `isEnabled(capabilityId)`；guard 的 concrete implementation 使用同一份 snapshot。

Inbound Adapter 只提供由 server-controlled route 得到的 `capabilityId` 和已验证 payload。Application 必须先验证 routed `capabilityId` 与 use case 固定声明的 required capability 一致，再调用 guard；Inbound 的声明不能成为 capability 已开启的唯一证据。

Application 只依赖 `RuntimeCapabilityGuard`（运行时能力守卫）抽象，不依赖环境变量、配置文件、Manifest、snapshot 的具体表示或 MCP SDK。snapshot 在进程生命周期内不可变；任何 gate 变更都只在下次 MCP Server 启动时生效。若未来确有无重启 emergency kill switch（紧急停用开关）的需求，必须另立 ADR，不在第一版预埋动态配置系统。

### 11.2 MCP Inbound Adapter

MCP Adapter 只负责协议与路由：

- stdio transport；
- Tool registration；
- strict advertised schema；
- 接收 Composition Root 计算的 `ActiveCapabilitySet`；
- 从 server-controlled route 生成稳定 `capabilityId`；
- protocol-level validation；
- Application command / query translation；
- stable response envelope。

MCP handler 不承载事实解释、eligibility、`OperationLedger`、`OperationStore`、锁、readback 或 verification。

### 11.3 Tool 数量原则

架构固定 read 与 mutation 两个 capability family，但不在本文冻结最终 Tool 名称和精确数量。

规则：

- Tool surface 保持精简；
- read 与 write 权限、schema 和 annotation 分开；
- compact public schema 可以映射多个明确 Application Use Case；
- 每个 discriminator branch 必须有限、严格且可独立理解；
- 不为减少 Tool 数量创建同时支持 create/update/delete/batch 的 mega-tool；
- Tool description、advertised schema 字节数和 discriminator 数量进入 contract budget tests。

### 11.4 SDK

第一版只直接引入官方 MCP TypeScript SDK 及其必要 schema 能力。

SDK 类型不得进入 Application 或 Domain。默认不注册 Resources、Prompts，不使用 sampling / elicitation，也不暴露通用 filesystem、network 或 process capability。

不引入第三方 OmniFocus SDK。未来只有在它能够明确减少代码、保持 canonical identity 与事实语义、维持有限权限且降低总维护成本时，才通过独立 ADR 重新评估。

## 12. OmniFocus Adapter 与受控执行器

### 12.1 OmniFocus Adapter

Adapter 负责：

- 将 QuerySpec / Strict Mutation Command 转换成有限脚本输入；
- 在 OmniFocus 侧先 filter、sort、project、limit；
- 对 stdout 执行 strict single-JSON decoding；
- 验证 Raw schema；
- 处理 Unicode、换行、日期和 note 编码；
- 将 Raw Data 映射为 `FactEvidence`；
- 将外部错误映射成稳定 Adapter Error，不猜测事实。

Adapter 不负责：

- 用户授权判断；
- idempotency reservation；
- mutation retry 决策；
- AI recommendation；
- 把 title/name/path 解析成 mutation identity；
- 目标不明时 fallback。

### 12.2 Controlled OmniFocus Executor

Executor 是唯一允许启动 OmniFocus automation process 的技术组件。它负责：

- argv 与 stdin 的安全传递；
- timeout、buffer 和 cancellation；
- stdout/stderr 大小边界；
- process exit 与 signal 分类；
- bridge call count、elapsed time 和安全指标；
- 禁止 shell interpolation 和任意脚本路径执行；
- 脱敏错误，不把完整脚本或 payload 写入日志。

Executor 不理解 Domain，也不决定是否允许 mutation。读取与 mutation 可以共享该组件，但 mutation 是否可重试只能由 Safety Coordinator 根据 `OperationLedger` 与 outcome 决定。

## 13. 性能与上下文效率

### 13.1 Query 策略

- 过滤、排序、字段投影和 hard limit 尽量在 Omni Automation 内完成；
- 集合属性批量提取，避免每个 Task 多次 Apple Event；
- tree / hierarchy 查询在单次逻辑查询中构建；
- 大型集合使用稳定排序和 keyset cursor，不使用深 offset；
- Tag query 可以先从 Tag 侧缩小 object identity 集合；
- Perspective / Snapshot 返回 bounded sections、count 与 continuation；
- 普通列表只返回 `hasNote` 与 bounded preview，完整 note 只允许 exact entity / explicit detail；
- 相同逻辑读取避免重复启动多个 `osascript`；
- 读取瞬态错误只允许有限、可证明未写入的重试。

### 13.2 Context Budget

需要为以下内容建立可测预算：

- Tool description bytes；
- advertised JSON Schema bytes；
- 每类 read projection 的默认字段数；
- list / snapshot 最大 item 数；
- note preview bytes；
- continuation token 大小；
- response bytes 与估算模型 token；
- 单个用户闭环的 Tool call 次数。

不引入 correctness cache。只有基准测试证明读取性能无法通过 query pushdown、projection 和 process-call 合并满足 QR-01/QR-02 时，才设计短期只读 cache。任何 cache 都不得作为 mutation authorization 或 freshness evidence。

## 14. 诊断、隐私与可观测性

默认记录：

- safe request / operation correlation；
- safe `capabilityId`、runtime guard decision 与 operation kind；
- 不暴露 gate 原值的 snapshot generation / fingerprint；
- validation / preflight / reserve / lock / write / readback / verify / finalize stage；
- elapsed time、process count、bridge call count；
- input/output bytes；
- item total / verified / partial / unknown count；
- stable error code；
- `mayHaveWritten`、`retrySafe`；
- `OperationLedger` transition 的脱敏引用或摘要，不替代权威账本记录。

默认禁止记录：

- Task / Project title；
- note 正文或 preview；
- Tag name / path；
- raw canonical ID；
- raw idempotency key、intent token 或 payload；
- 完整 stdout / stderr；
- Omni Automation/JXA 源码；
- Tunnel token、环境凭据或用户主目录路径；
- raw gate 配置、环境变量内容、已移除的 `profileId` 或完整 Manifest dump。

诊断属于 Infrastructure Adapter。Application 只发出结构化、安全的 diagnostic event；Domain 不记录日志。

## 15. GitHub 调研结论如何影响本设计

本节记录 2026-08-06 已完成生态调研对架构的影响，不把 stars、最近 push 或 README 声称作为质量证明，也不把外部项目整体引入为依赖。

| 项目 / 谱系 | 采用的思想 | 明确不采用 |
|---|---|---|
| `jqlts1` | tree 查询、稳定 keyset pagination、大型库上下文效率、Perspective 读取思路 | 不因功能广度扩大当前 mutation 范围 |
| `2b3pro` | 人与 Agent 使用同一语义契约的思想 | 独立本地 CLI surface；主要调用路径仍是 ChatGPT/Codex + Tunnel + MCP |
| `igrybkov/omnifocus-mcp` | note codec 独立边界、Unicode/Markdown 转换可单测、分阶段诊断 | 创建后再补写 note 的普通成功语义、dump database 型诊断 |
| `kip-d/omnifocus-mcp` | compact Tool、discriminator、schema/context budget | 同一 write Tool 承载 CRUD 和宽 batch 的 mega-tool |
| `phd-peter` | Codex 上下文效率、写入审计与可恢复证据 | 让审计日志保存用户内容或替代 `OperationLedger` 事实 |
| `s-morgan-jeffries/omnifocus-mcp` | OmniFocus 侧先过滤、集合属性批量提取、bounded note、读取瞬态重试、Agent-friendly output | human-readable text 作为唯一事实输出、名称型 mutation、通用 CRUD、无硬上限查询 |
| `dstampfli` | 默认预览、canonical ID allowlist、文本编码测试、batch 数量上限 | 把 preview token 当作唯一授权证据、任意批量 CRUD |
| 当前 v1 实现 | canonical ID、strict schema、v1 Ledger/tombstone、shared lock、exact readback、`mayHaveWritten` / `retrySafe`、fail-closed | 当前目录和 module 边界、Domain 对 primitive/tool 的反向依赖、重复 mutation lifecycle |

外部调研支持的是设计原则，不是引入第三方运行时依赖。第一版直接依赖仍保持为官方 MCP SDK 和必要 schema 能力。

## 16. 需求到架构责任追踪

| 需求 | 架构责任 |
|---|---|
| UR-01 远程使用 | Tunnel 作为外部 transport；本地 stdio MCP Adapter；明确 Mac / OmniFocus 可用性错误 |
| UR-02 可信事实 | Canonical Read Port、FactEvidence、Domain Fact Semantics、stable projection |
| UR-03 理解状态 | Application 提供结构化事实；ChatGPT/Codex 在系统外分析，Fact / Inference 分离 |
| UR-04 规划与建议 | AI recommendation 保持在外部 AI 层，不进入 Domain 或 mutation command |
| UR-05 自然语言捕获 | ChatGPT/Codex 解析自然语言；MCP 接收严格 structured candidate / command |
| UR-06 确认后持久化 | Controlled Mutation Use Case、intent binding、`OperationLedger`、`OperationStore`、lock、strict port、readback、逐项 outcome |
| UR-07 Priority 双层语义 | recommendation 位于 AI 层；Persistent Priority 只能在用户确认后映射到既有 Priority Tag identity |
| PP-01 User Authority | mutation capability family、explicit intent binding、无自动写入 |
| PP-02 Fact / Inference | Canonical Facts 不含 recommendation；AI 在外部层 |
| PP-03 Recommendation / Authorization | Read / planning 与 mutation use case、schema、ports 分离 |
| PP-04 Honest Outcome | durable state、lock、write boundary、readback、verifier、outcome classifier |
| PP-05 Data Minimization | projection、hard limit、bounded note、redacted diagnostics |
| QR-01 低延迟少循环 | query pushdown、共享 executor、批量属性提取、一个多任务 operation |
| QR-02 大型库上下文 | keyset cursor、tree query、bounded snapshot、context budgets |
| QR-03 语义稳定 | 单一 Domain facts 与读写共用 Fact Semantics |
| QR-04 隐私 | local adapter、最小远程 projection、脱敏日志和 state evidence |
| QR-05 维护成本 | TypeScript 单进程、最少直接依赖、replaceable ports、无微服务/daemon |

## 17. 架构验收规则

后续实现只有同时满足以下规则，才能被认为符合本架构。

### 17.1 依赖规则

- Domain 可以独立 build / test；
- Domain 和 Application 的 dependency graph 中不存在 MCP SDK、`fs`、`child_process`、JXA 或 Tool definition；
- Domain 和 Application 不得依赖 concrete adapters；
- Domain 不得包含 `capabilityId`、`ProductionCapabilityManifest`、`RuntimeGateSnapshot`、MCP registration、`OperationStore` Port 或 Lock Port 等运行时编排概念；Domain 可以拥有纯粹的 `OperationLedger` 状态、证据与转换规则；
- Application 只依赖 `RuntimeCapabilityGuard`（运行时能力守卫）抽象，不依赖环境变量、配置文件、Manifest 或 snapshot 的具体表示；
- Composition Root 负责 concrete adapters 的选择、实例化、生命周期管理和整体 wiring；
- Adapter / Infrastructure 内部仅允许架构依赖图明确声明的单向技术依赖，不得形成循环依赖、隐式 service lookup，也不得绕过 Application Ports 扩大业务能力；
- 禁止 import cycle；
- legacy/upstream mutation 模块在 v2 production composition 中不可达。

### 17.2 事实规则

- 所有 read result 来自 Canonical Fact Semantics；
- mutation readback 复用相同 fixtures 和 port；
- Raw 类型不能出现在 Application public type 或 MCP response；
- `direct / effective / source`、kind、identity、hierarchy、unknown 具备 contract fixtures；
- 任何 projection 都不能改变事实含义。

### 17.3 Capability 与 Mutation 规则

- strict operation-specific command；
- `ProductionCapabilityManifest` 中 `requiresGate == false` 的 read capability 不依赖虚构的 read gate 即可进入 `ActiveCapabilitySet`；
- gated mutation 只有在其 `requiredGate` 被 snapshot 明确开启时才进入 `ActiveCapabilitySet` 和 MCP registration；
- Manifest、gate reference 或 gate value 无效时启动 fail closed（默认拒绝）；
- Inbound 提供的 `capabilityId` 不能绕过 Application 的 `RuntimeCapabilityGuard`（运行时能力守卫）；
- routed `capabilityId` 与 use case 固定 required capability 不一致时 fail closed（默认拒绝）；
- Composition Root 的 exposure control 与 Application guard 使用同一份 immutable snapshot；
- gate 配置变更必须重启 MCP Server 才能生效；
- Application 只判断 capability 是否开放以及 orchestration preconditions（编排前置条件）是否满足，不直接决定领域合法性；
- operation、destination、Tag、parent 与字段组合的合法性必须由 Domain Pure Operation Policy（领域纯操作策略）和 Eligibility Rules（资格规则）基于 Strict Command 与 freshly-read Canonical Facts 判定；
- Application 必须消费 Domain 的 typed decision（类型化判定结果），不得复制或旁路 Domain 规则；
- `OperationLedger` 是 operation 安全状态与证据的唯一权威语义，合法状态转换只由 Domain 定义；
- `OperationStore` 是持久化 `OperationLedger` 的唯一 Application Port，不得包含第二套状态机；
- 不得另设职责重叠的 Ledger Store、Journal Store 或其他 operation-state persistence Port；
- 第一版不存在独立 Journal Port 或顶层 `journal.ts`；append-only 机制若被采用，只能封装在 concrete `OperationStore` adapter 内；
- Audit Log 不得替代 `OperationLedger`，Infrastructure 不得持久化未经 Domain 允许的状态转换；
- explicit destination 与 canonical identity；
- durable reservation、write boundary、terminal state；
- 明确且可测试的 mutation lock / concurrency-control contract（并发控制契约）；
- exact readback 与 operation-specific verifier；
- failure injection 覆盖 write 前、write 中、identity capture、readback、verify 和 finalize；
- Unknown Outcome 不自动重试；
- 每个已尝试 multi-item 的 readback、outcome 与 replay safety 必须可验证；
- 多任务的预检粒度、顺序 / 批量执行、锁粒度，以及 Unknown Outcome 后尚未尝试 item 的继续 / 停止策略，在详细设计被接受前不得作为架构基线；
- 不存在 generic CRUD / generic mutation executor。

### 17.4 Context 与性能规则

- Tool 集合和 schema budget 有精确测试；
- list / snapshot hard limit 和 keyset continuation 有测试；
- note 大小边界、Unicode 和换行有测试；
- 记录每种 query 的 process / bridge call count、response bytes、p50 / p95；
- 性能优化不得跳过 Canonical Facts、fresh preflight 或 readback。

### 17.5 隐私规则

- 日志、error 以及针对 `OperationLedger` 的普通诊断输出中没有不必要的用户内容；
- secret、token、完整 payload 和 raw identity 不进入日志；
- mutation 恢复证据只保留完成安全判断所需的最小集合；
- 真实 integration 继续要求独立授权和 fail-closed 测试数据库 guard。

## 18. 设计结论与明确延后

### 18.1 本文收录的架构方向

- TypeScript 单进程模块化单体；
- Domain / Application / Adapter-Infrastructure 三层；
- Composition Root 是组装边界；
- Read 与 Controlled Mutation 两条主干；
- Canonical Facts 位于 Domain；
- Raw Data 只能存在于 Adapter；
- 读写共用 Canonical Read Port 和 Fact Semantics；
- mutation 使用独立 Strict Mutation Port；
- 写入安全核心跨层分工；
- Application 负责 Runtime Capability Guard（运行时能力守卫）与 orchestration preconditions（编排前置条件），Domain 负责 Pure Operation Policy（纯操作策略）与 Eligibility Rules（资格规则）；
- Domain-owned `OperationLedger` 是权威安全状态与证据语义；Application 只通过 `OperationStore` Port 持久化它；第一版不建立独立 Journal 抽象；
- 单一受控 executor 技术组件；
- 官方 MCP SDK 仅位于 Inbound Adapter；
- code-owned `ProductionCapabilityManifest` 取代 v2 Profile 分支；
- immutable `RuntimeGateSnapshot` 同时驱动 composition-time exposure 与 Application-time guard；
- 不采用 generic CRUD、server-side LLM、headless sync 或微服务架构。

上述条目作为本次冻结快照中的架构方向保留。本文的冻结只确认它们已经进入信息全集，不自动确认每一条都具有同等规范效力；后续只有被提取到明确范围的正式架构基线或专项契约，并经过单独评审与接受的内容，才成为实现必须遵守的规范。接受任何提取文档仍不等于打开实施门禁。

### 18.2 明确延后，不在本文猜测

- 最终 Tool 名称、数量和 discriminator schema；
- 最小 runtime gate 的具体名称与部署配置表示；
- safe snapshot generation / fingerprint 的具体算法；
- `ActiveCapabilitySet` 的 contract / publish validation 细节；
- 单任务一阶段提交与多任务确认协议的具体 wire format；
- multi-item 的预检粒度、顺序 / 批量执行、锁粒度、Unknown Outcome 后续策略，以及 operation / item identity、digest 与状态记录的具体 schema；
- intent binding 是否使用服务端 plan token；
- `OperationStore` 的 concrete adapter、文件格式或 SQLite 实现；append-only 机制如有需要仅作为 adapter 内部细节；
- Today、Forecast 和自定义 Perspective 的精确查询契约；
- Priority Tag exact path、canonical identity、等级和 exclusivity；
- Project Skeleton 最终 Tool 暴露方式；
- plain-text note 与 Markdown/rich-text codec 的首版边界；
- cache 是否必要；
- 动态、无重启 emergency kill switch；如未来确有需要，必须通过独立 ADR 设计；
- 切换、迁移和回滚实施步骤。

这些延后项都有明确承载位置：public contract、ADR、adapter design 或实施计划。延后不允许实现方自行选择宽权限或 fallback。

## 19. 风险与权衡

### 19.1 OmniFocus 外部写入没有跨系统事务

通过 `OperationStore` 持久化的 `OperationLedger` 与 OmniFocus 无法形成真正的原子事务。进程崩溃、响应丢失或 readback 失败仍可能产生 Unknown Outcome。本架构的目标是不重复写、不盲目重试、保留最小证据并诚实报告，而不是宣称消除所有不确定性。

### 19.2 统一事实语义增加初始建模成本

所有 Raw Data 先进入 `FactEvidence` 和 Domain Semantics，会比 handler 直接输出 JSON 多一层。但它消除了 view、snapshot、entity 和 readback 之间的语义漂移，是 UR-02、QR-03 和 PP-04 的必要成本。

### 19.3 精简 Tool 可能形成大 schema

Tool 数量少可以降低模型选择成本，但 discriminator 过多会增加 advertised schema 和权限理解成本。因此架构只冻结 compact surface 原则，不提前冻结“两 Tool”结论；预算测试决定是否拆分。

### 19.4 单进程简化部署但共享故障域

一个失控的外部进程可能影响同一 MCP Server 的其他请求。受控 executor、timeout、buffer、concurrency policy 和 mutation lock 用于限制影响。只有实测仍不足时才考虑进程隔离。

### 19.5 安全核心可能被误用为通用框架

共享 lifecycle 的价值是统一 reservation、lock、readback 和 outcome，不是允许调用任意 mutation。只有 Composition Root 明确注册的有限 operation 可以提供 Domain-owned Pure Operation Policy（领域纯操作策略）与 Strict Mutation Port。

## 20. 项目门禁与下一步

本文冻结为信息全集，不表示 [Project Entry Criteria](./PROJECT_ENTRY_CRITERIA.md) 已满足，也不授权建立 v2 代码、目录结构或实施计划。

在门禁关闭期间，下一步仍只能是：

- 建立本文的独立提取索引，区分顶层架构、专项契约、候选策略与非规范性研究依据；
- 从本文按范围提取正式架构基线、专项契约或 ADR，并逐项评审；
- 对本文中的明确延后项按需形成契约设计；
- 继续只读事实核对与 contract fixture 盘点；
- 用户在 OmniFocus 中完成 Tag 大幅精简和整体维护。

只有用户明确确认维护完成、重新读取维护后的 Tag facts、冻结 Priority Tag contract，并单独授权实施规划后，才能从本架构进入实现计划。
