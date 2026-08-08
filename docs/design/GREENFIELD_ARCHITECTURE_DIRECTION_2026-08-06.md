# OmniFocus MCP 绿地重建架构方向

> 日期：2026-08-06
>
> 状态：方向性设计参考；不是 Accepted ADR，不是实施计划，也不构成生产能力、Tunnel 配置或真实 OmniFocus mutation 授权。
>
> 项目选择：架构归零，契约继承。
>
> 主要依据：[`ARCHITECTURE_REFACTOR_AUDIT_2026-08-06.md`](../audits/ARCHITECTURE_REFACTOR_AUDIT_2026-08-06.md)、[`PROJECT_STATUS.md`](../PROJECT_STATUS.md)、[`SOURCE_MAP.md`](../SOURCE_MAP.md)、ADR-001、ADR-005、ADR-006 及当前代码/测试。
>
> 事实边界：当前行为仍以代码、注册测试和 Accepted ADR 为准；本文描述未来绿地目标，不改写当前 production 事实。

## 1. 文档目的

本文把架构审计之后确认的新项目目标、外部仓库代码级结论和个人使用需求收敛为一份后续设计参考。

项目目标已经从审计报告中的“迁移式完全重构优先”调整为：

> 完全重构当前项目和已实现功能，架构归零，契约继承。

这不是无条件复制现有行为，也不是按当前目录重排代码。新实现应从已确认契约重新构建；旧实现只承担事实发现、契约提取、差异验证和回归证据的职责。

原架构审计仍然有效，尤其是其中对 As-Is 结构问题、安全资产、unknown outcome、发布产物和 integration guard 的判断。它的 migration-first 建议不再是当前项目方向，但仍用于说明绿地重建必须重新证明什么、不能退化什么。

## 2. 决策状态

### 2.1 已确认的项目方向

- 采用绿地重建，不默认继承当前模块边界。
- 继承已确认的 OmniFocus 事实语义。
- 继承已确认的 AI 调用语义。
- 继承已接受的功能范围。
- 继承已接受的安全边界。
- 当前实现中的偶然行为和未正式决策设想不自动继承。
- 其他具体继承契约后续逐项确认。
- 不实现无 Mac 的 headless 自动化；目标运行环境是家中 Mac、OmniFocus 和 OpenAI Secure MCP Tunnel 均可用。
- 不以分发为目标；服务个人使用，维护主要由 AI 协助完成。
- 接受 Priority 双层语义：AI recommendation 保持在分析层；需要跨会话持久化时，映射到用户预先建立的互斥 Priority Tag，`flagged` 继续作为独立语义。
- 在开始项目重构前，必须先由用户完成现有 OmniFocus Tag 的大幅精简和整体维护，并明确确认维护完成；在此之前只允许继续事实核对、需求澄清和契约设计，不创建重构实施计划、不修改重构代码。

### 2.2 本文推荐、尚待逐项冻结的设计

- TypeScript 单进程实现。
- 只直接引入官方 MCP SDK 及其必要 schema 依赖。
- Secure MCP Tunnel 通过 stdio 启动或连接 MCP Server。
- 公开 Tool 数量收敛为两个有限入口：一个只读入口、一个只允许受控创建的入口。
- 多任务创建以一次对话中的任务集合为单位，对外是一次批量意图，对内默认逐任务安全执行。
- 多任务和 Project Skeleton 使用服务端 `prepare -> commit` 绑定确认内容。

这些推荐需要在实施前通过后续契约确认或 ADR 冻结，不能仅凭本文进入 production。

## 3. 契约继承模型

| 类别 | 继承方式 | 说明 |
|---|---|---|
| OmniFocus identity | 继承事实与测试，不继承旧目录 | Project root identity、不同 ID namespace、canonical identity 必须重新形成 contract fixtures。 |
| 日期与状态 | 继承语义 | direct、effective、inherited、source/owner 不得压扁为一个含糊字段。 |
| Task/Project kind | 继承语义 | Project Root、Action Group、Leaf Action 等分类继续保持明确。 |
| AI 边界 | 继承 | facts、AI interpretation、user-authorized mutation、verified result 四层继续分离。 |
| 已接受读取能力 | 继承功能 | Task、Project、Completed、Lean Snapshot、Tag discovery，以及已确认的 Today、Forecast、Inbox、Flagged、自定义 Perspective 需求。 |
| 已接受创建能力 | 继承功能与安全边界 | Task creation、既有 Active Tag by canonical ID、明确 destination、ordinary Action Group parent placement、固定 Project Skeleton。 |
| Mutation safety | 原样保持或加强 | strict schema、no fuzzy/no fallback、gate、Ledger/tombstone、shared lock、exact readback、verification、`mayHaveWritten`/`retrySafe`、fail-closed。 |
| 当前 Tool 名称和数量 | 不自动继承 | AI 调用语义需要继承，但是否保留旧 Tool 名称需单独冻结。 |
| 当前模块/目录/service | 不继承 | 只保留其已经证明的职责和契约。 |
| Legacy/upstream-full | 不进入新 production | 不因旧仓库存在而继续发布 generic CRUD、Resources 或宽 mutation。 |
| 偶然行为 | 不继承 | 宽松 JSON fallback、名称解析、静默 fallback、日志内容、旧错误文字等均不能因存在于代码而成为契约。 |

## 4. 外部仓库结论

### 4.1 2b3pro

“一套命令兼顾人和 Agent”主要服务本地 CLI 使用和人工诊断。当前目标以 ChatGPT/Codex、Tunnel 和 MCP 为唯一主要调用路径，因此不继承独立 CLI surface。

保留的只是一般原则：可观测错误必须让远程调用方区分 transport、validation、preflight、write、verification 和 unknown outcome。

### 4.2 igrybkov/omnifocus-mcp

值得借鉴的是独立的 Markdown/rich-text note codec：

- 用中间表示表达 paragraph、heading、list item 和 inline run；
- 支持粗体、斜体、代码、链接、列表和 Markdown 转义；
- 读写转换可以独立测试。

代码证据：[`markdown_notes.py`](https://github.com/igrybkov/omnifocus-mcp/blob/38778d1223df4420736e317d32ee7bf359ac5fea/src/omnifocus_mcp/markdown_notes.py#L1-L30)。

不借鉴其任务创建后再单独写 note 的默认流程。该流程可能留下“任务已创建、note 未写入”的部分结果，必须进入本项目的 partial/unknown outcome 状态机，而不能作为普通成功处理。代码证据：[`add_task.py`](https://github.com/igrybkov/omnifocus-mcp/blob/38778d1223df4420736e317d32ee7bf359ac5fea/src/omnifocus_mcp/mcp_tools/tasks/add_task.py#L175-L206)。

该仓库的诊断能力主要是 CLI、工具列表和 dump，不足以作为本项目诊断架构。第一版保持 plain-text note 规范；只有明确需要 Markdown round-trip 时，才把 `NoteCodec` 作为可选能力加入。

### 4.3 kip-d/omnifocus-mcp

值得借鉴：

- 少量顶层 Tool，内部使用严格 discriminator 路由；
- 区分公开 compact schema 与完整 runtime validation；
- 对 Tool description、JSON Schema 字节数和模型上下文预算建立测试；
- 将 Tool 数量、advertised schema 大小和内部 operation 数量分别治理。

代码证据：[`src/tools/index.ts`](https://github.com/kip-d/omnifocus-mcp/blob/62567d6f67ac01c77c2e299f9e62ba0f1add4a71/src/tools/index.ts#L35-L74)、[`OmniFocusReadTool.ts`](https://github.com/kip-d/omnifocus-mcp/blob/62567d6f67ac01c77c2e299f9e62ba0f1add4a71/src/tools/unified/OmniFocusReadTool.ts#L392-L459)。

不借鉴一个 write Tool 同时承载 create、update、complete、delete、batch 等操作的 mega-tool。Tool 数量少不能以内部权限边界、schema 可理解性和 mutation 安全为代价。代码证据：[`OmniFocusWriteTool.ts`](https://github.com/kip-d/omnifocus-mcp/blob/62567d6f67ac01c77c2e299f9e62ba0f1add4a71/src/tools/unified/OmniFocusWriteTool.ts#L212-L333)。

### 4.4 s-morgan-jeffries/omnifocus-mcp

值得借鉴的是查询执行策略：

- 在 OmniFocus/AppleScript 内先过滤，再提取属性；
- 对集合批量获取属性，避免每个 Task 发生多次 Apple Event；
- 通过 Tag 侧的 Task ID 先缩小集合；
- 只对读取路径的瞬态 Apple Event 错误进行有限重试；
- 默认缩短 note，仅在精确实体读取时返回完整 note。

代码证据：[`omnifocus_connector.py` retry policy](https://github.com/s-morgan-jeffries/omnifocus-mcp/blob/aa8bd61b93fdd38136b76d8ed58cf658c69a5531/src/omnifocus_mcp/omnifocus_connector.py#L75-L87)、[`omnifocus_connector.py` query path](https://github.com/s-morgan-jeffries/omnifocus-mcp/blob/aa8bd61b93fdd38136b76d8ed58cf658c69a5531/src/omnifocus_mcp/omnifocus_connector.py#L2798-L2864)。

不继承 human-readable text 作为唯一输出、无硬上限查询、名称型 mutation、通用 CRUD 和逐项普通 partial-success。新实现应输出稳定结构化 JSON，并使用 projection、hard limit 和 keyset cursor。

### 4.5 当前实现值得继承的思想

当前代码不作为新目录模板，但以下思想已被代码、测试和 ADR 证明，必须转成新实现的 contract tests：

- server registration 是真实 capability boundary；
- factual Domain 不承载 AI recommendation、priority、risk 或 health；
- mutation 只接受 canonical ID 和 explicit destination；
- Tag 必须是 freshly-read existing Active Tag，不自动创建，不静默省略；
- durable reservation、permanent tombstone 和 shared mutation lock；
- 写前 fail closed，写后 exact readback；
- 将 no-write、known partial write 和 unknown outcome 明确区分；
- unknown outcome 不得换新 key 盲目重试；
- `mayHaveWritten` 与 `retrySafe` 是协议事实，不是日志提示；
- production 与 legacy/实验能力必须在构建和 composition 上不可达。

## 5. 语言、SDK 与部署决策

### 5.1 推荐 TypeScript

推荐 TypeScript 的原因不依赖当前仓库：

- 官方 [`modelcontextprotocol/typescript-sdk`](https://github.com/modelcontextprotocol/typescript-sdk) 与 MCP/JSON/schema 边界直接匹配；
- 适合生成和校验 Omni Automation JSON；
- AI 维护、测试和局部修改成本较低；
- 可以自然构建薄 MCP adapter 和纯 TypeScript application/domain contract；
- 不需要为了个人单机部署引入编译型 helper 或多语言进程。

Python/FastMCP 可以缩短最初 server 样板，但不会消除 AppleScript/JXA、Omni Automation、Ledger、verification 和 schema 安全的主要复杂度，还会增加 Python/uv 运行环境。

Swift 有官方 [`modelcontextprotocol/swift-sdk`](https://github.com/modelcontextprotocol/swift-sdk)，但不会自动获得一个能替代 Omni Automation 的 OmniFocus 数据 SDK。单体 Swift 或 Node + Swift helper 只有在实测证明 `osascript` 进程启动成为主要延迟后才值得重新评估。

### 5.2 SDK 能力边界

第一版只直接使用官方 MCP SDK 及其必要 schema validator，不引入第三方 OmniFocus SDK。

MCP SDK 只负责：

- stdio transport；
- Tool registration；
- request/response protocol；
- schema 暴露和协议级错误。

MCP SDK 不应进入 Domain/Application 类型，不注册 Resources、Prompts，不发起 sampling/elicitation，也不提供任意 filesystem、network 或 generic execution capability。Tool annotation 只用于客户端提示，不能替代 server-side gate。

第三方 OmniFocus SDK 只有在同时满足以下条件时才重新考虑：

1. 明确减少 query generation 和 process execution 两方面代码；
2. 保留 canonical identity、direct/effective/source 和 strict failure；
3. 不引入 generic CRUD、名称解析、静默 fallback 或更宽权限；
4. 维护成本和供应链风险低于自有窄 `OmniFocusPort`。

当前核对的候选均不能证明这些条件，因此不引入。

### 5.3 运行方式

OpenAI Secure MCP Tunnel 支持连接本地 stdio 或 HTTP MCP Server，并由 Mac 主动建立出站连接。当前个人单机目标选择 stdio，不增加 HTTP listener、Web framework、端口鉴权和第二个 supervisor。官方参考：[Secure MCP Tunnels](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)。

运行前提：

- 家中 Mac 在线且没有进入不可用睡眠状态；
- OmniFocus 可被当前用户会话自动化访问；
- Tunnel 与 MCP 子进程处于 ready 状态；
- runtime profile、feature gate 与实际加载版本可观测。

不设计 Omni Sync Server 直连，也不支持没有 Mac/OmniFocus 客户端的 headless mutation。

## 6. 绿地架构

~~~mermaid
flowchart LR
    A["ChatGPT / Codex"] --> B["OpenAI Secure MCP Tunnel"]
    B --> C["stdio MCP Adapter"]
    C --> D["Application Use Cases"]
    D --> E["Pure Domain Contracts"]
    D --> F["OmniFocus Port"]
    F --> G["Controlled Process Executor"]
    G --> H["Omni Automation"]
    H --> I["OmniFocus"]
    D --> J["Operation Store + Mutation Lock"]
    D --> K["Redacted Diagnostic Sink"]
~~~

### 6.1 组件职责

`transport/mcp`

- 只负责 MCP schema、Tool 路由和稳定 envelope；
- 不包含 OmniFocus 语义、AI recommendation 或 mutation lifecycle。

`application`

- 编排 read、prepare creation、commit creation；
- 依赖 ports，不依赖 osascript、文件系统或 MCP SDK；
- 把一次会话产生的多个 Task 视为一个 operation。

`domain`

- 表达已确认 OmniFocus facts、canonical payload、state transition、verification diff；
- 不读取文件，不启动进程，不记录日志，不调用 MCP；
- 不存放主观 priority recommendation。

`ports`

- `OmniFocusQueryPort`；
- `OmniFocusCreationPort`；
- `OperationStore`；
- `MutationLock`；
- `DiagnosticSink`；
- `Clock`/`IdGenerator` 等可测试依赖。

`infrastructure`

- 唯一受控 process executor；
- Omni Automation scripts 和 Raw result validation；
- 原子 operation record、锁和脱敏诊断实现。

不要求复刻当前 Primitive -> Adapter -> Domain -> Mapper -> Composer 的目录数量，但必须保留三个功能边界：Raw 输入严格校验、事实语义解释、稳定 AI-facing projection。

## 7. 推荐 Tool surface

### 7.1 `omnifocus_read`

一个只读 Tool，使用严格 discriminator 支持有限 query kind：

- `snapshot`：简易系统快照；
- `view`：Inbox、Today、Forecast、Flagged、自定义 Perspective；
- `entity`：按 canonical ID 精确读取 Task/Project；
- `completed`：完成历史；
- `tags`：Tag discovery。

所有分支共享只读安全性质，但分别拥有严格 schema。默认返回命名 projection，而不是任意 `fields`：

- `summary`：适合列表和模型上下文；
- `detail`：适合精确实体；
- 完整 note 只允许 exact entity 读取或显式 opt-in。

列表必须有 hard limit、稳定排序和 keyset cursor。一次逻辑查询尽量只启动一次 `osascript`，并在 Omni Automation 内完成过滤、排序、projection 和数量控制后再返回 JSON。

### 7.2 `omnifocus_create`

一个只允许 creation 的有限 Tool：

- 单个 Task；
- 一组已确认 Task；
- 已接受的固定 Project Skeleton。

它不接受 update、move、complete、delete、Tag creation、arbitrary topology 或 generic method。内部每种 operation 仍由独立 use case 和 policy 实现，不能因共享 Tool 名称而共享含糊 schema。

Tool 数量目标是两个，但还必须设置以下预算测试：

- `tools/list` 精确集合；
- 每个 Tool description 字节数；
- advertised JSON Schema 字节数；
- discriminator branch 数量；
- 各 branch 的 required/optional 字段上限。

若两个 Tool 导致 schema 过大、权限标注含糊或维护者无法独立理解分支，应拆成三个有限 Tool，而不是继续压缩成 mega-tool。

## 8. 多任务创建契约

### 8.1 用户需求

一次任务整理或对话可能明确多个 Task 的：

- title；
- note；
- 日期；
- destination；
- priority；
- existing Tag；
- flagged 和 estimated duration 等可选属性。

用户确认后，Agent 应能一次提交整个任务集合，不需要对每个 Task 进行一次模型 Tool 选择和循环调用。

### 8.2 推荐流程

多任务和 Project Skeleton 使用同一创建 Tool 的两阶段操作：

~~~text
AI 整理并向用户展示任务集合
  -> 用户确认
  -> prepare: 服务端重新验证全部 canonical target/Tag 和 payload
  -> 返回 planToken + canonical preview + payload digest + expiry
  -> commit: 提交同一 planToken 和同一 canonical payload
  -> 服务端在一个 operation 下逐项创建、逐项 readback、逐项记账
~~~

用户已经在本轮对话明确授权时，Agent 可以在同一轮自动完成 `prepare` 和 `commit`，不要求额外增加一个用户回合。服务端不能用模型传入的 `confirmed: true` 代替 plan binding。

单 Task 是否继续允许当前的一阶段 request-scoped creation，需要在后续 public contract 冻结时单独决定；不能由本文自动改变。

### 8.3 对外批量、对内顺序

第一版的 public request 可以包含多个 Task，但内部默认逐 Task 执行：

1. 第一笔写入前验证整个 payload、所有 destination 和 Tag；
2. 获取一次 shared mutation lock；
3. 每个 item 在 Operation Store 中有独立状态；
4. 创建一个 item；
5. 持久化返回的 canonical ID；
6. exact readback 并验证全部请求字段；
7. 只有该 item 状态明确后才进入下一项。

这减少模型往返和 Tool 选择，不宣称跨多个 OmniFocus object 的原子事务。

推荐 operation/item 状态至少区分：

~~~text
operation: prepared -> committing -> completed | partial | outcome_unknown
item: pending -> write_started -> identity_known -> verified
                         \-> failed_before_write
                         \-> partial
                         \-> outcome_unknown
~~~

若某 item 进入 `outcome_unknown`：

- 立即停止后续 item；
- 保留原 operation ID、item key 和全部脱敏 evidence；
- 重放只返回/恢复原状态；
- 禁止换新 key 重试；
- 在没有 canonical identity 或可靠 correlation marker 时不通过名称、日期或 note 猜测新建对象。

只有基准测试和 failure-injection 证明单次 OmniJS 批量脚本能保持 per-item identity、readback、partial/unknown classification 和 replay safety，才可把内部执行优化为真正的一次 bridge call。

## 9. Priority 语义与建议

### 9.1 Priority 的作用

`priority` 用于回答“在多个可做事项之间，什么应更早获得注意或资源”。它是排序和取舍语义，不等同于：

- `dueDate`：最迟应完成的时间约束；
- `deferDate`：在此之前不可用；
- `plannedDate`：计划关注或开始的日期；
- `estimatedMinutes`：预计工作量；
- `flagged`：OmniFocus 的重要性布尔标记；
- 普通 Tag：上下文、人员、地点、精力或工作分类。

Priority 的价值包括：

- 帮助 AI 在 Today、Forecast、Inbox 和 Weekly Review 中排序；
- 在多个任务都没有迫近 due date 时表达相对重要性；
- 把对话中的取舍结果保存到后续会话；
- 支持“只看 P1”“P1 数量是否失控”等 Review 规则。

它的风险是高度主观且容易变化。ADR-005 已明确 priority 属于 AI interpretation/用户决策层，不能仅从 OmniFocus facts 推断后自动写回。

### 9.2 OmniFocus 中可用的实现方式

#### 方案 A：只作为 AI recommendation，不持久化

AI 输出：

~~~json
{
  "priorityRecommendation": {
    "level": "P1",
    "reason": "本周承诺且阻塞后续工作",
    "confidence": "medium"
  }
}
~~~

优点：不污染 OmniFocus，不需要新增 mutation 语义，允许每次基于最新上下文重新评估。

缺点：不能跨会话稳定保留，其他 OmniFocus 视图也不能按等级过滤。

#### 方案 B：使用预先存在的互斥 Priority Tag

由用户预先在 OmniFocus 建立：

~~~text
Priority
  P1
  P2
  P3
~~~

如果当前 OmniFocus 数据库格式支持 mutually exclusive Tag Group，可由用户把 `Priority` 组设为互斥，使每个 Task 最多拥有一个等级。OmniFocus 官方文档把 priority 列为 Tag 的典型用途，并把 Flag 定义为“重要”的独立状态；互斥 Tag Group 也适合只允许一个等级的分类：

- [OmniFocus 4 Welcome](https://support.omnigroup.com/documentation/omnifocus/mac/4.0/en/welcome-to-omnifocus/)
- [OmniFocus 4 Inspector — Tag Group Behavior](https://support.omnigroup.com/documentation/omnifocus/universal/4.8/en/inspector/)
- [OmniFocus 4 Glossary — Flagged and Tag](https://support.omnigroup.com/documentation/omnifocus/mac/4/en/glossary/)

写入时仍不增加通用 `priority` primitive。Agent 将用户确认的等级解析为本次 freshly-read existing Active Tag canonical ID，再走已有 `tagIds` 安全路径：

~~~text
用户确认 P1
  -> search/read Priority Tag candidates
  -> 展示 exact path 并获得 canonical ID
  -> create payload 使用该 tagId
  -> preflight 重新验证 Active、ancestor 和 exclusivity
  -> exact readback 比较 requested/actual Tag ID set
~~~

优点：跨会话持久、可筛选、可用于 Perspective、直接复用现有 Tag 安全机制，不增加新的 OmniFocus 字段或 verifier 分支。

缺点：需要用户先人工创建并维护 Priority Tag；等级定义可能随时间漂移；错误配置可能与其他互斥 Tag 冲突。

#### 方案 C：使用 `flagged`

`flagged` 是布尔值，并且 Project/Action Group 的 flag 可以被子项继承。它适合表达“需要特别注意/出现在 Flagged Perspective”，不适合表达 P1/P2/P3 的顺序。

优点：OmniFocus 原生、视觉突出、已有 create/readback 支持。

缺点：只能二分，且继承语义可能让多个子项显示为 effective flagged；如果把它当作 priority，会混淆 direct 与 inherited，以及“重要”和“先做”的区别。

#### 方案 D：写入 note

例如在 note 中写 `[Priority: P1]`。

优点：无需 Tag 配置。

缺点：非结构化、污染用户 note、难以稳定查询和验证、修改等级需要编辑已有 Task，超出当前 mutation 范围。

不推荐。

### 9.3 已接受结论

已接受采用双层语义：

1. AI 可以产生临时 `priorityRecommendation`，但它属于分析结果，不属于 factual Domain，也不自动授权写入。
2. 用户明确要求跨会话持久化时，把已确认等级映射到用户预先建立的互斥 Priority Tag；MCP mutation 仍只写 canonical `tagIds`。
3. `flagged` 保持独立字段，只在用户明确表示“标旗/需要特别注意”时写入，不由 P1 自动推导。
4. `dueDate`、`plannedDate` 和 `deferDate` 不从 priority 自动生成。
5. 第一版不允许 MCP 自动创建 Priority Tag，也不在 note 中写隐藏 priority 标记。

建议等级语义保持简单：

| 等级 | 建议含义 | 约束 |
|---|---|---|
| P1 | 当前阶段必须优先保护时间和注意力的少数任务 | 数量应保持很少；不自动 flagged。 |
| P2 | 重要、应在当前计划周期内推进 | 可以等待 P1 或日程容量。 |
| P3 | 正常待办 | 由 context、available time 和 project 顺序决定。 |

`priorityRecommendation` 是否需要进入任何 MCP read output、Priority Tag 的 exact path/ID、等级数量和定义仍需在 Tag 精简完成后确认并冻结。

### 9.4 Tag 维护是重构启动硬门禁

当前 OmniFocus Tag 种类较多。若现在直接建立 `Priority/P1`、`P2`、`P3`，可能把旧的重复、近义、过细或已失效分类一并固化进新架构，也会让 Tag discovery、上下文输出和 mutation preflight 承担不必要复杂度。

因此，在开始项目重构前必须先完成一次由用户主导的 OmniFocus 维护：

- 盘点现有 Tag 及其层级、用途和状态；
- 合并重复、近义或边界不清的 Tag；
- 删除或停用不再使用的 Tag；
- 简化过深或过细的层级；
- 明确普通 context Tag 与 Priority Tag 的职责边界；
- 最后再决定 Priority Group 的名称、层级、P1/P2/P3 定义和互斥设置。

该维护不属于本 MCP 的 mutation 范围：MCP 不批量修改、移动、合并或删除现有 Tag，也不自动创建 Priority Tag。用户完成维护并明确确认后，项目才能：

1. 重新读取最终 Tag 集合和 canonical IDs；
2. 冻结 Priority Tag 的 exact path/ID 与 exclusivity contract；
3. 创建重构实施计划；
4. 开始绿地重构代码或新的 production capability 工作。

若后续会话直接要求启动重构，但尚没有“Tag 精简和 OmniFocus 维护已完成”的明确确认，应先提醒本门禁并暂停实施。

## 10. 查询性能与上下文原则

- 在 Omni Automation 内先 filter/sort/project/limit，再把 JSON 返回 Node。
- 避免每个 Task 产生一次 process 或 Apple Event 往返。
- Snapshot 按 section 返回 count、少量 representative items 和 cursor，不返回 database dump。
- note 默认返回 `hasNote` 与 bounded `notePreview`；完整 note 只按精确实体读取。
- pagination 使用稳定 keyset，不使用深 offset。
- 第一版不增加 correctness cache；只有基准测试证明收益后，才增加短期只读 cache。
- 任何 cache、旧 conversation result 或 Tag search snapshot 都不能作为 mutation authorization。
- 读取允许针对明确瞬态错误进行有上限重试；写入和 unknown outcome 禁止自动重试。

## 11. 诊断与隐私

第一版不增加独立本地 CLI、`dump_database` 或公开 diagnostics Tool。Tunnel 负责 transport 层 doctor/health；MCP Server 负责稳定错误和脱敏事件。

每次请求允许记录：

- correlation/request ID 的安全表示；
- Tool 和 operation kind；
- execution stage；
- elapsed milliseconds；
- bridge call count；
- 输入/输出字节数；
- item total/verified/failed/unknown count；
- stable error code；
- `mayHaveWritten`、`retrySafe`。

禁止记录：

- Task title；
- note；
- Tag name/path；
- 原始 canonical ID；
- 原始 idempotency key、plan token 或 payload；
- JXA/AppleScript 源码和完整 stdout/stderr。

如果真实运维证明仅靠 Tunnel health 和错误 envelope 无法区分 Automation permission、OmniFocus availability 或版本不兼容，再设计只读 self-check；不得预先扩大 Tool surface。

## 12. 状态存储与并发

个人单进程第一版不必立即引入 SQLite/native dependency。推荐先定义可替换的 `OperationStore` port，并使用：

- 每个 operation 一个原子状态文件；
- 目录 `0700`、文件 `0600`；
- temp file + fsync + atomic rename；
- shared mutation lock；
- request payload、idempotency key 和 plan token 只持久化 hash；
- 写入返回的 canonical identity 可作为 readback、replay 和人工恢复所需的最小证据持久化，但不得进入普通日志；
- terminal tombstone 不因普通清理删除。

如果后续出现多进程并发、高操作量或复杂查询需求，再在不改变 application contract 的前提下替换为 SQLite。不能为了使用数据库而提前增加部署和 native dependency 复杂度。

## 13. 验证矩阵

绿地实现不能仅以“新测试通过”证明继承成功。至少需要：

### 13.1 Contract fixtures

- Project root identity 与 ID namespace；
- Task/Action Group/Leaf/Project Root kind；
- direct/effective/inherited/source；
- date、flag、Tag、completion 和 Perspective 事实；
- 当前 stable output 的语义等价，不要求旧 JSON 布局无条件等价。

### 13.2 MCP contract

- 精确 Tool 集合；
- Resources/Prompts absent；
- strict discriminator schema；
- schema/description/context budget；
- capability gate 与 disabled response。

### 13.3 Mutation state machine

- reserve/replay/tombstone；
- shared lock 和并发；
- prepare token 的 payload/target/profile/generation/expiry binding；
- 每个写入边界的 failure injection；
- identity known/unknown；
- exact readback diff；
- multi-item partial、crash 和 replay；
- unknown outcome 不继续、不自动重试。

### 13.4 Adapter 与性能

- script escaping、Unicode、换行和大 note；
- timeout/buffer/strict single-JSON output；
- 小型和大型库的 p50/p95；
- 每种 query 的 process/bridge call count；
- 返回字节数和 model context 大小。

### 13.5 Build 与 integration

- clean build；
- source/package manifest；
- 不包含 source-absent、legacy 或实验 mutation artifact；
- 真实 integration 必须先通过 database identity、allowlist、sentinel 和 run-prefix guard；
- production Canary、Tunnel、LaunchAgent 和真实 OmniFocus mutation 仍需单独授权。

## 14. 明确排除

本轮目标不包括：

- 无 Mac 的 Omni Sync Server headless 路线；
- Claude-specific Extension；
- 对外分发、Marketplace 或通用多用户鉴权；
- HTTP MCP Server；
- generic CRUD 或 generic mutation executor；
- edit/move/reparent/complete/delete existing Task；
- 自动创建或维护 Tag；
- 模型分析后未获用户授权的自动写入；
- server-side LLM、Apple Foundation Models 或其他 AI SDK；
- 为未测量的性能问题预先建立 Swift/Rust daemon。

## 15. 后续契约确认顺序

建议按以下顺序逐项冻结，而不是直接进入代码：

1. 用户完成现有 Tag 的大幅精简和 OmniFocus 维护，并明确确认门禁已满足。
2. 重新读取维护后的 Tag 集合，冻结 Priority Tag 的 exact path/ID、等级和 exclusivity contract。
3. 两个 Tool 的名称、discriminator 和最小 advertised schema。
4. 单 Task 是否保留一阶段创建，多 Task 的 prepare/commit 用户体验。
5. Today、Forecast、自定义 Perspective 的精确定义和分页/projection。
6. 多任务 operation/item 状态、停止与安全 replay 规则。
7. Project Skeleton 是否通过统一 create Tool 暴露，还是保留独立 Tool。
8. plain-text note 与可选 Markdown rich-text codec 的边界。
9. 新旧 contract fixtures、差异验收和切换/回滚门禁。

Tag 维护门禁满足且上述契约被接受前，不创建重构实施计划，不修改 production registration，不运行真实 OmniFocus mutation。
