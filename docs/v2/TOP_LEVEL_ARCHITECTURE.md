# OmniFocus-MCP v2 顶层架构基线

| 项目 | 内容 |
|---|---|
| 版本 | V1.0 |
| 日期 | 2026-08-08 |
| 冻结日期 | 2026-08-08 |
| 状态 | 已冻结（Frozen Top-Level Architecture Baseline） |
| 内容归属 | `ARCH`（Architecture，架构） |
| 内容性质 | `Invariant`（不变量） |
| 正式需求输入 | [Product Requirements Baseline V1.0](./PRODUCT_REQUIREMENTS_BASELINE.md) |
| 提取来源 | [系统架构与依赖信息全集 V0.1](./SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md) |

## 0. 文档定位

本文是从冻结信息全集中提取的精简顶层架构，只回答：

1. 系统由什么组成；
2. 各部分承担什么类型的职责；
3. 谁可以依赖谁；
4. Read 与 Controlled Mutation 两条主干共享什么、分开什么；
5. Canonical OmniFocus Fact 位于哪里；
6. 外部技术、能力暴露和数据边界位于哪里。

本文采用两个正交维度：

| 维度 | 本文取值 | 含义 |
|---|---|---|
| 内容归属 | `ARCH` | 本文只承载顶层架构。 |
| 内容性质 | `Invariant` | 正文只保留不应由专项实现任意改变的架构不变量。 |

本文的规范性正文只承载 `ARCH / Invariant`，不承载 `Mutation`、`Read`、`OPS` 的专项设计，也不收录 `Candidate`、`Deferred` 或 `Research Evidence`。第 9、10 节仅用于说明提取边界和来源追踪，不新增其他类别的规范内容。本文不是当前生产能力说明、代码实现计划、public Tool Schema、部署授权或真实 OmniFocus mutation 授权。

本文已于 2026-08-08 经用户明确接受并冻结为 Top-Level Architecture Baseline V1.0。第 1～8 节是后续专项设计与实现必须遵守的顶层架构规范；第 9、10 节继续作为非规范性分类和追踪信息。架构冻结不表示项目实施门禁已经开启，项目实施仍受 [Project Entry Criteria](./PROJECT_ENTRY_CRITERIA.md) 控制。

## 1. 顶层架构不变量

### ARCH-01：单进程模块化单体

系统采用单个 TypeScript MCP Server 进程，以模块边界而不是微服务边界隔离职责。未经实测证据和独立架构决策，不增加额外 daemon、消息队列或服务拆分。

### ARCH-02：三层业务边界

系统只有三层业务边界：

- Domain：定义纯事实与纯规则；
- Application：编排用例与流程；
- Adapter / Infrastructure：实现外部技术交互。

Composition Root（组装根）负责选择实现、实例化和 wiring（组装），但不是第四个业务层。

### ARCH-03：依赖只能向内

Domain 不依赖 Application 或 concrete adapter（具体适配器）；Application 可以依赖 Domain 和 Application-owned Ports（应用层拥有的端口），但不得依赖 concrete adapter；Adapter / Infrastructure 可以依赖其实现的 Application Port 和必要的 Domain contracts。Composition Root 是唯一负责跨层选择、实例化并整体组装 Application 与 concrete adapters 的位置；Adapter / Infrastructure 内部仅允许本文依赖图明确声明的单向技术依赖。

### ARCH-04：外部技术隔离在最外层

MCP SDK、Omni Automation/JXA、`osascript`、filesystem、SQLite、进程执行、锁、时钟和日志技术不得进入 Domain 或 Application 实现。外部技术通过 Adapter 实现 Application-owned Ports。

### ARCH-05：Read 与 Controlled Mutation 是两条独立主干

Read 与 Controlled Mutation 拥有独立的 Application Use Cases、public schema 和权限边界。Read request、分析、规划或 recommendation 不得自动升级为 mutation authorization。Mutation 只能通过有限、operation-specific（操作专用）的 Strict Mutation Port 表达，不建立 generic CRUD 或 generic mutation executor。

### ARCH-06：读写共用一套 Canonical Fact Semantics

Canonical OmniFocus Facts 位于 Domain。普通读取和 mutation readback 必须复用同一套 Canonical Read Port、事实语义和对象身份定义；任何主干都不得建立私有或简化的第二套事实解释。

### ARCH-07：Raw Data 不得越过 Adapter 边界

Raw OmniFocus Data 的唯一合法路径是：

```text
Raw OmniFocus Data
→ Adapter Raw Schema Validation
→ Adapter Raw Mapper
→ Domain-owned FactEvidence
→ Domain Fact Semantics
→ Canonical OmniFocus Facts
→ Application Projection
```

Raw API/JXA 类型、SDK object 或未验证 JSON 不得进入 Domain、Application public contracts 或 MCP response。

### ARCH-08：能力暴露由 Composition Root 决定

Composition Root 使用 code-owned `ProductionCapabilityManifest` 与启动时冻结的 `RuntimeGateSnapshot` 计算本进程的 `ActiveCapabilitySet`。MCP Inbound Adapter 只接收 active set 并完成协议注册与路由，不拥有 Manifest；Application 只依赖抽象 capability guard，不依赖配置来源或 snapshot 的具体表示。

### ARCH-09：AI 位于系统边界之外

ChatGPT/Codex 负责自然语言理解、分析、规划和 recommendation；MCP Server 不包含 server-side LLM。Canonical Facts 不包含 AI inference，建议不构成授权。

### ARCH-10：数据最小化属于系统信任边界

OmniFocus 主数据保留在个人 Mac。系统只允许与当前请求相关的事实投影通过远程边界，不把完整 OmniFocus 数据库暴露为通用网络服务。日志脱敏、证据保留和运行时访问控制的具体机制由 `OPS` 专项设计承载。

### ARCH-11：系统依赖可替换，领域语义不可旁路

MCP、OmniFocus bridge、状态存储和执行技术可以通过替换 Adapter 演进，但不得绕过 Domain facts、Application use cases 或 Ports。技术替换不得改变已接受的用户授权、事实语义或诚实结果边界。

## 2. 系统组成与职责

| 组成 | 顶层职责 | 允许知道 |
|---|---|---|
| Domain | 定义 Canonical Facts、纯领域规则和领域判定 | 纯输入值、Domain-owned contracts |
| Application | 编排 Read 与 Controlled Mutation Use Cases，并定义外部能力 Ports | Domain、Application contracts / ports |
| MCP Inbound Adapter | 处理 MCP transport、schema、registration、route 和 wire conversion | Application public contracts、官方 MCP SDK |
| OmniFocus Adapter | 实现 Canonical Read Port 与 Strict Mutation Port，隔离 Raw OmniFocus 技术 | Application Ports、Domain `FactEvidence`、受控执行器 |
| Infrastructure Adapters | 实现状态、gate、并发控制、时钟与诊断等技术 Ports | 对应 Application Ports、必要的 Domain types、操作系统技术 |
| Controlled Executor | 提供唯一受控的 OmniFocus automation process boundary | `osascript` / Omni Automation 等 bridge 技术 |
| Composition Root | 选择并实例化 concrete adapters，计算 active capabilities，完成整体 wiring | 所有需要组装的模块 |

## 3. 系统运行架构

本图只表达运行时请求、事实与外部交互方向，不表示源码 import 方向。

```mermaid
flowchart LR
    subgraph EXT["外部系统"]
        AI["ChatGPT / Codex Web"]
        TUN["OpenAI Tunnel"]
        OF["OmniFocus Mac App"]
    end

    subgraph EDGE["Adapter / Infrastructure"]
        MCP["MCP Inbound Adapter<br/>SDK / Transport / Schema / Route"]
        OFA["OmniFocus Adapter<br/>Raw Validation / Mapping"]
        INFRA["Infrastructure Adapters"]
        EXEC["Controlled Executor"]
    end

    subgraph APP["Application"]
        READ["Read Use Cases"]
        MUT["Controlled Mutation Use Cases"]
        PORTS["Application-owned Ports"]
    end

    subgraph DOMAIN["Domain"]
        FACT["Canonical Facts"]
        RULES["Pure Facts / Rules"]
    end

    AI --> TUN --> MCP
    MCP --> READ
    MCP --> MUT
    READ --> PORTS
    MUT --> PORTS
    READ --> RULES
    MUT --> RULES
    PORTS --> OFA
    PORTS --> INFRA
    OFA --> EXEC --> OF
    OFA -- "FactEvidence" --> RULES
    RULES --> FACT
    FACT --> READ
    FACT --> MUT
```

## 4. 源码依赖架构

本图箭头表示源码依赖：`A --> B` 表示 A 可以 import B。

```mermaid
flowchart TB
    subgraph COMPOSE["Composition"]
        ROOT["Composition Root"]
    end

    subgraph OUTER["Adapter / Infrastructure"]
        IN["MCP Inbound Adapter"]
        OFA["OmniFocus Adapter"]
        INFRA["Infrastructure Adapters"]
        EXEC["Controlled Executor"]
    end

    subgraph APPLICATION["Application"]
        UC["Use Cases"]
        PORTS["Contracts / Ports"]
    end

    subgraph DOMAIN["Domain"]
        DOM["Canonical Facts / Pure Rules"]
    end

    subgraph EXTERNAL["External Dependencies"]
        SDK["Official MCP SDK"]
        BRIDGE["osascript / Omni Automation"]
        OS["Filesystem / macOS Runtime"]
    end

    ROOT --> IN
    ROOT --> UC
    ROOT --> OFA
    ROOT --> INFRA
    ROOT --> EXEC

    IN --> UC
    IN --> SDK
    UC --> PORTS
    UC --> DOM
    PORTS --> DOM
    OFA --> PORTS
    OFA --> DOM
    OFA --> EXEC
    INFRA --> PORTS
    EXEC --> BRIDGE
    INFRA --> OS
```

## 5. 依赖规则

### 5.1 允许依赖

| 发起方 | 可以依赖 |
|---|---|
| Domain | 标准语言能力、无副作用的最小基础类型 |
| Application Use Cases | Domain、Application Contracts / Ports |
| Application Ports | Domain types |
| MCP Inbound Adapter | Application public contracts、官方 MCP SDK |
| OmniFocus Adapter | Application Ports、Domain `FactEvidence` / facts、Controlled Executor |
| Infrastructure Adapter | 对应 Application Ports、必要的 Domain types、明确的操作系统技术依赖 |
| Composition Root | 所有需要组装的模块与 concrete adapters |

`OmniFocus Adapter → Controlled Executor` 是明确允许的单向技术依赖。Executor 不得反向依赖 OmniFocus Adapter、Application、Domain 或 MCP Adapter，也不得决定领域事实、用户授权或业务结果。

### 5.2 禁止依赖

- Domain → Application、MCP SDK、Tool、Adapter 或 Infrastructure；
- Application → MCP SDK、concrete adapter、filesystem、SQLite、`osascript` 或具体锁实现；
- MCP Inbound Adapter → concrete OmniFocus Adapter 或其他 Infrastructure Adapter；
- OmniFocus Adapter → MCP Tool definition；
- Infrastructure Adapter → Application Use Case implementation；
- 任何模块通过 global singleton（全局单例）、service locator（服务定位器）或循环依赖绕过 Ports 与 Composition Root。

## 6. 两条主干的共享与分离

| 范围 | 结论 |
|---|---|
| Canonical identity、Canonical Facts、Fact Semantics | Read 与 Mutation 共享，且只能存在一套定义。 |
| Canonical Read Port | Read 与 mutation readback 共享。 |
| Raw validation 与 `FactEvidence` mapping | 共享 Adapter 边界，不允许建立第二条 Raw 通道。 |
| Application Use Cases | Read 与 Mutation 分离。 |
| Public schema 与权限 | Read 与 Mutation 分离。 |
| Mutation Port 与 mutation safety contract | Mutation 独有，不得混入普通 Read。 |
| Controlled Executor | 可以作为共享技术组件，但不统一业务权限或语义。 |

共享用于消除事实漂移和重复技术边界，不用于建立万能 query、万能 use case 或万能 mutation executor。

## 7. 能力组合边界

三个概念的顶层关系为：

```mermaid
flowchart LR
    MAN["ProductionCapabilityManifest"] --> ROOT["Composition Root"]
    GATE["immutable RuntimeGateSnapshot"] --> ROOT
    ROOT -- "计算" --> ACTIVE["ActiveCapabilitySet"]
    ACTIVE --> MCP["MCP Inbound Adapter Registration"]
    ROOT -- "基于 Snapshot 创建并注入" --> GUARD["RuntimeCapabilityGuard"]
    GUARD --> APP["Application Mutation Use Cases"]
```

不变量：

- Manifest 定义获准进入 v2 生产组合的能力全集；
- Gate Snapshot 只表达本次进程启动时需要 gate 的能力状态；
- Active Capability Set 才是本次进程实际暴露的能力集合；
- MCP Adapter 不得自行扩大 active set；
- Application 不得把 Inbound 提供的 `capabilityId` 当作 capability 已开启的唯一证据；
- 具体 gate 名称、配置格式和发布验证属于后续专项设计。

## 8. 架构符合性条件

后续专项设计和实现不得违反以下条件：

- Domain 和 Application 的依赖图中不存在 MCP SDK、filesystem、process bridge 或 concrete adapter；
- 只有 Composition Root 选择、实例化并组装 concrete adapters；
- Raw OmniFocus 类型不能越过 Adapter；
- 普通读取和 mutation readback 共用 Canonical Fact Semantics；
- Read 与 Mutation 的 use case、schema、权限和 mutation port 保持分离；
- capability exposure 只能来自 Composition Root 计算的 `ActiveCapabilitySet`；
- 不存在 generic CRUD、generic mutation executor、名称型 mutation 或不明确目标 fallback；
- 远程边界只传输当前目的所需的事实投影；
- 接受本文不表示项目实施门禁已经开启。

## 9. 非规范性专项设计边界

以下内容不进入本文正文，其归属与性质如下：

| 内容 | 归属 | 性质 |
|---|---|---|
| 写入生命周期、安全状态、Ledger、Lock、Outcome 与 multi-item 策略 | `Mutation` | `Invariant`、`Candidate` 或 `Deferred` 由 Mutation 专项文档逐项判定 |
| Query、Projection、Cursor、Note 与读取性能策略 | `Read` | `Invariant`、`Candidate` 或 `Deferred` 由 Read 专项文档逐项判定 |
| 诊断、运行时隐私控制、测试、性能测量与发布验证 | `OPS` | `Invariant`、`Candidate` 或 `Deferred` 由 OPS 专项文档逐项判定 |
| GitHub 生态调研、方案比较和外部项目评价 | 按主题映射到 `ARCH` / `Mutation` / `Read` / `OPS` | `Research Evidence`，不进入规范性正文 |

边界补充：

- 数据最小化、信任边界和 Raw Data 隔离属于 `ARCH`；日志脱敏、证据保留和运行时访问控制属于 `OPS`；
- 查询下推、Projection、Cursor、Note 限制属于 `Read`；调用次数、响应字节、p50 / p95 和发布阈值属于 `OPS`；
- GitHub 调研只能提供设计依据。某项思想若进入正式文档，必须被重述为独立、可验证的内部规则，不能以外部仓库名称作为规范依据。

## 10. 非规范性提取追踪

| 本文范围 | 冻结信息全集主要来源 | 提取结果 |
|---|---|---|
| 架构不变量与系统边界 | 第 1～4、18 节 | 只保留 `ARCH / Invariant`。 |
| 三层职责与 Composition Root | 第 6 节 | 删除 Mutation、Read、OPS 的内部细节。 |
| 运行与源码依赖 | 第 5、7 节 | 保留顶层节点和允许方向。 |
| 两条主干共享与分离 | 第 8.3、9 节 | 保留共享事实语义和独立权限边界。 |
| MCP 与能力组合边界 | 第 11 节 | 保留 Composition Root、Manifest、Gate Snapshot 与 Active Set 的职责关系。 |
| Adapter 与 Executor 边界 | 第 12 节 | 只保留技术隔离和依赖关系。 |
| 性能、隐私与验证 | 第 13、14、17 节 | 只提取架构边界；专项策略转交 `Read` 或 `OPS`。 |
| GitHub 调研 | 第 15 节 | 不进入规范性正文，仅保留为冻结母本中的 `Research Evidence`。 |

本文没有删除、改写或替代冻结信息全集。发生追溯需要时，应回到信息全集查看完整语境；发生顶层架构规范判断时，以本文为准。后续专项文档只在各自明确范围内承担规范职责，并且不得违反本文。

## 11. V1.0 冻结记录

本文于 2026-08-08 冻结为 OmniFocus-MCP v2 Top-Level Architecture Baseline V1.0。

冻结范围：

- 第 1～8 节的 `ARCH / Invariant`；
- 系统组成、三层边界、Composition Root、源码依赖方向；
- Read 与 Controlled Mutation 的顶层共享与分离关系；
- Canonical Fact、Raw Data、能力组合和系统信任边界。

第 9、10 节不因本次冻结取得规范效力；它们继续承担专项设计分流和来源追踪职责。Mutation、Read、OPS 的内部契约、候选策略和延后决策仍需由后续专项文档独立评审。

本次冻结不构成 v2 实施授权，也不改变当前生产能力。后续若需要实质性修改本基线，必须显式记录变更原因、影响范围并更新版本号。
