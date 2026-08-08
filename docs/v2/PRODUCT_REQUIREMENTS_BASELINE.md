# OmniFocus-MCP v2 产品需求基线

| 项目 | 内容 |
|---|---|
| 版本 | V1.0 |
| 日期 | 2026-08-07 |
| 状态 | 已冻结（Frozen Product Requirements Baseline） |
| 适用范围 | OmniFocus-MCP v2 的长期产品需求 |

## 0. 文档定位

本文回答两个长期问题：

1. 用户为什么需要 OmniFocus-MCP v2；
2. 产品必须向用户提供什么结果。

本文不定义具体 Tool、Schema、分页算法、进程模型、Transport、Adapter 或 mutation workflow。这些实现与契约决策应在需求冻结后，由独立的架构、协议和设计文档承载。

本文也不定义本轮重构何时可以开始。当前重构的启动条件见 [PROJECT_ENTRY_CRITERIA.md](./PROJECT_ENTRY_CRITERIA.md)。

本基线的冻结不构成：

- v2 实施授权；
- 当前生产能力变更；
- 对现有代码、MCP Tool surface 或运行时配置的事实声明。

当前 v1 生产事实仍以 [PROJECT_STATUS.md](../PROJECT_STATUS.md)、[SOURCE_MAP.md](../SOURCE_MAP.md)、代码、注册测试和已接受 ADR 为准。

## 1. 一句话核心需求

用户不在 Mac 前时，仍能通过 ChatGPT/Codex 读取个人 OmniFocus 中与当前目的相关的可信事实，理解和规划工作，并在明确确认后安全持久化一个或多个任务，获得诚实且可验证的结果。

核心闭环为：

> 查看可信事实 → 理解当前状态 → 规划、拆解或快速捕获 → 明确具体任务内容 → 用户确认 → 持久化一个或多个任务 → 获得可验证结果

### 1.1 v2 目标主闭环快速沟通图

> 本图是 V1.0 需求的非规范性派生视图，仅用于快速沟通；它不是需求判定依据、当前能力清单或实现架构图。发生差异时，以本文 UR、PP、QR 和范围原文为准。

```mermaid
flowchart LR
    U["用户"]
    R["远程查看可信事实"]
    S["理解 / Review 当前状态"]
    P["规划 / 拆解 / 分类 / Priority 建议<br/>或快速捕获候选任务"]
    C["逐项明确任务内容<br/>用户确认具体创建意图"]
    W["安全持久化一个或多个任务"]
    O["获得诚实且可验证的结果"]

    A["产品原则<br/>• 用户拥有最终写入控制权<br/>• 事实与 AI 推断分离<br/>• 建议不等于授权<br/>• 写入结果诚实且可验证<br/>• 仅处理当前目的所需数据"]

    U --> R
    R --> S
    S --> P
    U -. "可直接快速捕获" .-> P
    P --> C
    C --> W
    W --> O

    A -.-> R
    A -.-> S
    A -.-> P
    A -.-> C
    A -.-> W
    A -.-> O
```

实线表示典型完整闭环，不表示每次使用都必须走完全部步骤。用户可以在读取、理解或规划阶段结束而不产生 mutation；虚线表示用户也可以不经过状态 Review，直接进入快速捕获。

## 2. 用户需求

### UR-01：远程使用个人 OmniFocus

用户在不位于个人 Mac 前时，仍需要通过 ChatGPT/Codex 使用运行在个人 Mac 上的 OmniFocus-MCP，完成与个人任务系统相关的读取、分析、规划和经确认的任务创建。

运行前提是：

- 家中的 Mac 可用；
- OmniFocus Mac App 可用；
- OpenAI Tunnel 与本地 MCP 服务可用。

成功标准：

- 用户无需直接操作 Mac 上的本地诊断 CLI 即可完成主要产品闭环；
- 用户能够远程读取和理解自己的任务系统；
- 用户能够明确确认需要创建的任务；
- Mac、OmniFocus、Tunnel 或 MCP 不可用时，产品明确报告不可用状态，不伪造事实或写入结果。

本需求不包含“没有可用 Mac 或 OmniFocus Mac App 时进行 headless 自动化”。

### UR-02：读取可信的 OmniFocus 事实

用户需要能够读取与当前工作相关的 OmniFocus 事实，包括：

- 单个 Task 和 Project；
- Inbox；
- Today；
- Forecast；
- Flagged；
- 自定义 Perspective；
- 简易系统 Snapshot；
- 完成历史；
- Tag 事实。

成功标准：

- 返回的是当前、结构化且语义明确的 OmniFocus 事实，而不是未经解释的底层数据；
- 能可靠区分对象类型及其层级关系；
- 能区分直接值、继承值、effective value 以及事实来源；
- 同一 OmniFocus 状态在不同读取场景中保持一致的事实含义；
- 信息不足时明确表示未知或缺失，而不是由 AI 或系统自行补全。

特别是日期、状态和层级等可能存在继承关系的字段，必须保持 `direct / effective / source` 语义，避免把继承事实误解释为对象自身的直接事实。

本节只定义用户需要获得哪些可信事实。字段投影、摘要、note 裁剪、数量边界和继续读取策略由 QR-02 及后续读取契约定义。

### UR-03：理解当前任务与项目状态

用户需要 AI 基于已读取的 OmniFocus 事实，帮助理解当前任务与项目状态，而不是只返回对象列表。

用户希望 AI 能够：

- 概括 Inbox、Today、Forecast、Flagged、自定义 Perspective 和项目状态；
- 识别需要关注、澄清、安排或 Review 的事项；
- 支持 Inbox 分类与 Weekly Review；
- 说明判断所依据的 OmniFocus 事实；
- 在信息不足时明确表达不确定性。

成功标准：

- 事实、AI 推断和建议保持可区分；
- 分析结论能够追溯到相关事实；
- 不把 `risk`、`priority`、`stalled`、`health` 等分析判断冒充 OmniFocus 原始事实；
- 理解和 Review 不自动触发任何 mutation。

### UR-04：获得规划、拆解和组织建议

用户希望 AI：

- 把模糊目标拆成可执行任务树；
- 帮助明确任务标题、note、日期和 destination；
- 建议适合的 Project、Tag；
- 提出临时 Priority recommendation；
- 帮助判断下一步行动；
- 在一次对话中整理出一个或多个待创建任务；
- 帮助完成 Inbox 分类和 Weekly Review。

成功标准：

- 输出内容可以逐项检查和修订；
- 规划结果始终只是候选方案；
- Priority 在本阶段始终只是 AI recommendation；
- AI 不因为建议某项任务、Tag、Project 或 Priority 而自动进行 mutation；
- AI 不自动修改已有 Task 的 Tag、Project、状态或层级；
- 对已有 Task 的整理建议仍由用户决定如何执行。

UR-04 只定义“AI 可以提出 Priority 建议”。Priority 的正式语义和持久化规则由 UR-07 唯一定义。

### UR-05：自然语言快速捕获任务

用户需要通过自然语言快速表达一个或多个任务，不必理解 MCP Schema 或 OmniFocus 自动化接口。

一次对话可以逐项明确：

- title；
- note；
- 日期；
- destination；
- 已存在的 Tag；
- Priority recommendation 或需要持久化的 Priority；
- flagged；
- estimated duration 等已接受的可选属性。

成功标准：

- AI 能从自然语言中整理出清晰、可检查的候选任务；
- 一个会话可以产生一个或多个候选任务；
- 各任务的字段、归属和差异能够被逐项确认；
- 存在会改变结果的歧义时，AI 先澄清，不自行猜测；
- 用户明确提出的已支持字段不会被静默省略；
- 捕获和整理本身不构成 mutation 授权。

### UR-06：确认后持久化一个或多个任务

用户在会话中明确各任务的内容、note、日期、destination、Tag、Priority 等信息后，需要能够确认并持久化一个或多个任务，使临时对话意图成为跨会话存在的 OmniFocus 任务。

能力来源：

- 单个受控 Task 创建属于 `v1 inherited capability`；
- 一次会话确认并持久化多个 Task 属于 `v2 accepted product evolution`，不代表 v1 当前已经支持 batch creation。

成功标准：

- 只创建用户明确确认的任务或任务集合；
- 实际创建内容与用户确认的内容一致；
- destination 不明确、不唯一或不满足条件时不猜测、不 fallback；
- 只使用已存在且满足既定规则的 Tag，不自动创建 Tag；
- 用户明确要求且产品已接受的字段不会被静默省略；
- 多任务操作能够逐项给出明确、诚实、可采取下一步行动的结果；
- 已验证完成的操作不会因 replay 或重试再次创建；
- 结果不确定时，不把它描述为确定失败，也不引导用户把同一操作包装成“新的创建意图”后盲目重建。

本需求定义用户可见结果，不在此预先规定单次调用、两阶段提交、内部串行、批量 bridge 或其他实现策略。

### UR-07：Priority 使用双层语义

Priority 分为两个不同层次。

#### 第一层：AI Recommendation

AI 可以根据当前任务、项目和上下文提出临时 Priority recommendation。

该 Priority：

- 属于 AI inference / recommendation；
- 不属于 OmniFocus 原始事实；
- 不自动产生任何 mutation；
- 不要求跨会话持久存在。

#### 第二层：Persistent Priority

当用户明确希望 Priority 跨会话持久化，并确认创建任务时，可以将其映射到用户维护的既有互斥 Priority Tag。

成功标准：

- AI Priority recommendation 明确表现为建议，而不是 OmniFocus fact；
- 用户确认后，才可以将 Priority recommendation 映射到既有 Priority Tag；
- 只能使用已经存在且满足既定规则的 Priority Tag；
- 系统不自动创建、修改、移动或删除 Priority Tag；
- `flagged` 与 Priority 相互独立；
- P1 不自动推导 `flagged=true`；
- Priority 不自动产生 `due`、`planned` 或 `defer` date；
- Priority 不改变其他任务属性，除非用户分别明确确认。

Priority Tag 的具体名称、层级、等级、canonical identity 和互斥规则不在本需求基线中预设；它们必须在项目启动门禁完成后，由独立契约冻结。

## 3. 全局产品原则

以下原则适用于 UR-01～UR-07 的所有能力，也约束后续新增能力。它们不是独立 User Job，而是产品不变量。

### PP-01：User Authority

用户是 mutation 的最终 authority，AI 不是。

要求：

- 查看、分析和规划不构成写入授权；
- 用户必须明确授权具体 mutation；
- 授权针对明确对象或明确任务集合，而不是无限期的抽象授权；
- AI 不得根据自己认为“应该这样做”而执行 mutation。

### PP-02：Fact / Inference Separation

OmniFocus 事实和 AI 推断必须保持可区分。

要求：

- Canonical OmniFocus Fact 不包含 AI recommendation；
- `risk`、`priority`、`stalled`、`health` 等判断不能冒充原始事实；
- AI 分析能够说明其依据的事实；
- 信息不足时表达不确定或缺失。

### PP-03：Recommendation / Authorization Separation

AI 建议某个操作，不等于用户已经授权执行该操作。

例如，“建议创建三个任务”不等于“创建这三个任务”。从 planning 进入 mutation 必须经过用户对具体内容的明确确认。

### PP-04：Honest and Verifiable Mutation Outcome

系统不得向用户表达比实际证据更确定的写入结果。

要求：

- 成功具有足够验证依据；
- replay 不产生第二次写入；
- 已验证完成的操作不会因重试再次创建；
- destination 不明确时不得猜测或 fallback；
- “可能已经写入”不得描述成“确定未写入”；
- Unknown Outcome 不得描述成安全可重新创建；
- 每个受控 mutation 都产生能够指导下一步行为的结果语义。

`mayHaveWritten`、`retrySafe`、replay protection、readback verification 和 fail-closed 是当前体系中承载该原则的已确认安全语义；v2 可以重新设计实现，但不能削弱这些用户可见保证。

### PP-05：Data Minimization and Privacy

只处理实现当前用户目的所必要的 OmniFocus 数据。

要求：

- OmniFocus 主数据继续存在于个人 Mac；
- 远程使用不等于将完整数据库暴露成网络服务；
- 发送给 ChatGPT/Codex 的信息与当前请求相关；
- 普通诊断信息不得包含不必要的 Task title、note、Tag path、raw canonical ID、token 或完整 payload；
- 诊断、安全和恢复机制同样遵守最小必要数据原则。

## 4. 质量需求

### QR-01：低延迟和少循环

产品应减少用户等待、模型往返和重复 Tool 调用。

成功标准：

- 常见读取场景能够以少量调用获得完成当前目的所需的信息；
- 已在当前对话中明确的信息不被无意义地反复询问；
- 多任务捕获与确认不要求为每个任务重复完整上下文；
- 性能优化不削弱授权、验证或结果诚实性。

### QR-02：大型库上下文效率

产品在大型 OmniFocus 资料库中仍应提供可控、可继续且不失真的事实结果。

成功标准：

- Snapshot 和列表结果存在明确数量边界；
- 默认只返回与当前请求相关的字段；
- 大体量 note 不无条件进入模型上下文；
- 用户或 AI 能够稳定继续读取尚未返回的结果；
- 避免重复扫描和重复返回相同内容；
- 上下文优化不能牺牲事实语义，尤其不能模糊 `direct / effective / source`、层级、对象类型或未知状态。

具体的 projection、摘要、note 读取、排序、cursor 和 limit 契约由后续读取设计定义。

### QR-03：语义稳定

同一 OmniFocus 状态在不同 Tool、视图和读取范围中应保持一致的事实含义。

成功标准：

- 产品对同一事实采用统一稳定的事实定义；
- `direct / effective / source` 等关键语义不随入口改变；
- AI recommendation 不进入事实层；
- 为减少 Tool 数量或响应体积而进行的简化不造成领域语义漂移。

### QR-04：隐私

产品应能够证明 PP-05 在读取、远程传输、诊断和失败恢复中的实际效果。

成功标准：

- OmniFocus 数据访问以个人 Mac 上的本地能力为边界；
- 远程端只获得完成当前请求所需的事实投影；
- 默认日志和错误响应不泄露不必要的用户内容、canonical identity、凭据或完整 payload；
- 不把完整 OmniFocus 数据库作为通用远程查询服务暴露。

### QR-05：个人维护成本可控

产品服务于个人使用，主要由 AI 协助维护；架构和运行方式应与这一规模匹配。

成功标准：

- 日常使用不依赖额外的本地诊断 CLI 工作流；
- 组件数量、部署步骤和恢复路径保持可理解；
- Tool surface 保持精简，但不以牺牲语义和安全边界为代价；
- 只在实际测量证明必要时引入缓存、常驻 daemon、额外语言运行时或复杂基础设施；
- 维护复杂度不会因支持当前未需要的分发、多用户或跨平台场景而显著增加。

## 5. 已接受但不属于首要用户闭环

以下能力仍在已接受范围内，但不应主导第一张用户需求图，也不应阻塞核心闭环交付：

- 创建已确认、结构受限的 Project Skeleton；
- 在安全边界内逐步改善 Markdown / rich-text note 的往返保真；
- 扩展不同自定义 Perspective 的兼容范围；
- 为 Weekly Review 提供更专门的组织和呈现形式。

这些能力仍必须遵守 PP-01～PP-05，并分别经过范围和验收设计。它们不授权 generic CRUD，也不自动扩大 mutation surface。

## 6. 明确不属于当前用户需求

当前不以以下能力为目标：

- 在没有可用 Mac 或 OmniFocus Mac App 时进行 headless 自动化；
- Claude Desktop Extension 或同时维护 Claude 专用接入；
- 面向外部分发、多用户或企业级部署；
- generic CRUD framework 或 generic mutation executor；
- 编辑、移动、reparent、完成或删除已有 Task；
- 批量清理和重构已有任务系统；
- 自动创建、合并、移动、重命名或删除 Tag；
- 由 AI 自主决定并执行 mutation；
- server-side LLM；
- 为尚未验证的性能问题预先引入 Swift/Rust daemon、复杂缓存或额外基础设施；
- 把本地诊断 CLI 作为主要用户工作流。

## 7. 需求层级与产品验收

本基线采用以下职责划分：

| 类型 | 职责 |
|---|---|
| User Requirement（UR） | 定义用户需要获得什么价值和结果 |
| Product Principle（PP） | 定义任何产品能力都不得违反的边界 |
| Quality Requirement（QR） | 定义产品能力必须达到的质量 |
| Secondary Capabilities | 定义范围内但不属于首要闭环的能力 |
| Non-goals | 定义当前主动排除的范围 |
| Project Entry Criteria | 定义本轮项目何时有资格进入实施阶段，独立于产品需求 |

产品验收必须同时满足：

1. 对应 UR 的用户结果已实现并可独立验证；
2. 未违反任何 PP；
3. 达到相关 QR；
4. 没有把 Secondary Capability 或 Non-goal 静默扩展为更宽权限；
5. 当前实现能力与未来 v2 目标的来源标识清晰。

## 8. v1 继承与 v2 演进边界

Compatibility review 必须明确区分：

- `v1 inherited capability`：当前系统已经确认并需要继承其事实语义、AI 调用语义、已接受功能范围或安全边界的能力；
- `v2 accepted product evolution`：v2 已接受，但不能据此反向声称 v1 已经支持的能力。

多任务创建是本基线中的首要示例：

- v1 已有受控单 Task 创建语义；
- v2 接受一次会话确认并持久化多个 Task；
- v1 当前对 batch creation 的限制仍是当前事实；
- v2 后续架构必须为新增能力重新证明授权、身份绑定、幂等、部分结果、Unknown Outcome 和验证语义，不能把“已接受”解释为“已经实现”。

## 9. 快速沟通图的解释边界

第 1.1 节图示只用于快速传达 v2 用户主闭环和全局产品原则，不承担以下职责：

- 不替代 UR、PP、QR、Secondary Capabilities 或 Non-goals 原文；
- 不证明 v2 目标已经由当前生产系统实现；
- 不规定 Tool、Schema、模块、依赖方向或 mutation workflow；
- 不表示所有使用场景都必须经过完整串行流程；
- 不把查看、理解、规划或建议转换为 mutation 授权。

图中的“一次持久化一个或多个任务”是 v2 已接受的产品演进；当前 v1 是否支持某项能力仍按第 8 节及当前代码和测试判断。大型库低延迟和上下文效率继续由 QR-01、QR-02 承担，不强行进入快速沟通图。

## 10. V1.0 冻结记录

本基线于 2026-08-07 冻结为 Product Requirements Baseline V1.0。相对 v0.1，冻结前只完成需求归位，不增加新的 User Requirement：

- UR-02 从读取方式收敛为用户需要获得的可信事实；
- 分页、摘要、note 裁剪和继续读取等内容移入 QR-02；
- UR-04 只定义 AI 可以提出 Priority recommendation；
- UR-07 成为 Priority 正式语义与持久化规则的唯一来源；
- 原 UR-08 取消，其用户控制与安全内容升格为 PP-01～PP-05；
- OmniFocus 清理与 Priority Tag 冻结移入独立 Project Entry Criteria；
- 多任务创建明确标记为 v2 已接受的产品演进，而非 v1 当前能力。

冻结评审确认 UR-01～UR-07 满足以下条件：

1. 表达真实用户价值；
2. 可以独立验收；
3. 没有提前规定不必要的实现方案。

冻结范围包括 UR-01～UR-07、PP-01～PP-05、QR-01～QR-05、Secondary Capabilities、Non-goals，以及 v1 继承与 v2 演进边界。后续系统架构、依赖规则、契约和验收设计必须以本基线为正式输入，不得静默改变其用户价值或产品原则。

冻结不等于实施授权，也不改变当前生产能力。后续若需要实质性修改本基线，必须显式记录变更原因、影响范围和新版本号。

2026-08-07 冻结后编辑记录：新增第 1.1 节非规范性快速沟通图，并将原第 9 节调整为图示解释边界。本次只改善阅读和沟通，不修改任何 UR、PP、QR、范围边界或 V1.0 版本号。
