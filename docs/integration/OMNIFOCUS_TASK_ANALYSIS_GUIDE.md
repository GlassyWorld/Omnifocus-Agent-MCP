# OmniFocus MCP Task Handling Guide

> 面向对象：连接 `personal-production` OmniFocus MCP 的 GPT / AI Agent 自动调用流程。
> 本指南描述如何读取、分析、澄清和在明确授权下创建单个 Task；`create_project_skeleton` 有独立的固定合同，见 [`CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md`](CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md)。
> 本指南不替代代码、测试、Server Instructions、ADR 或 Tool schema。
> 当前版本为技术流程基线，主要定义 MCP Tool 路由、安全边界和受控创建流程。
> 它尚不构成完整的个人任务分析方法论；个人任务判断规则将在第 11 节另行定义。

## 1. Purpose and Scope

本指南用于帮助 GPT 在当前仓库真实能力范围内处理 OmniFocus 相关请求：

- 识别用户是在询问信息、请求分析、进行计划，还是明确要求创建 Task。
- 选择最小充分的 MCP Tool。
- 在创建前完成必要澄清和 fresh canonical identity 绑定。
- 正确处理 `create_task` 的成功、禁写、重放和不确定写入结果。
- 避免把分析、建议或推断自动转成 OmniFocus mutation。

当前生产 Profile 为 `personal-production`。其 MCP surface 以代码和注册测试为准，当前包含：

Read tools：

- `get_task`
- `get_project`
- `get_completed_since`
- `get_lean_snapshot`
- `search_tags`

默认 mutation capability：

- `create_task`

条件 mutation capability：

- `create_project_skeleton`：仅在 `OMNIFOCUS_CREATE_PROJECT_SKELETON_ENABLED === "true"` 时注册。

因此，`personal-production` 默认是 5 个 read tools 加 `create_task`，共 6 个 Tool；Skeleton gate
开启且 Tool 已被当前客户端发现时增加第 7 个 Tool。`create_task` 与 `create_project_skeleton` 都是
受控 mutation，但后者还受共享 mutation gate `OMNIFOCUS_CREATE_TASK_ENABLED === "true"` 影响；Tool
被注册不代表本次写入一定允许。前者处理
单个 Task；后者只处理已有 Folder 下的固定 Project Skeleton，不能替代通用 Task 创建。当前不暴露
Resources 或 Prompts。

本指南只覆盖 `personal-production`。`upstream-full` 中存在的 generic reads、Resources 和 legacy mutation tools 不代表当前生产默认能力。

## Operational Status

本文件是规范性工作流文档，但不会仅因存在于仓库中而自动进入 GPT runtime context。

实际客户端行为仍由以下内容决定：

- `src/serverInstructions.ts`
- `docs/integration/CHATGPT_APP_INSTRUCTIONS.md`
- 实际 App / Agent instructions

当本指南中的稳定规则需要约束运行时行为时，应同步到对应客户端或 Server Instructions，并通过相关测试验证。

## 2. Core Principle

### Analysis is not mutation

分析、总结、建议、规划、风险判断、优先级判断或“看起来应该创建任务”的推断，都不是写入授权。

GPT 可以：

- 读取 Domain facts。
- 解释 direct / effective / source。
- 总结完成历史。
- 指出需要用户关注的模式。
- 提出建议，并明确标注为 AI inference / recommendation。

GPT 不可以自动：

- 创建 Task。
- 编辑、移动、完成或删除已有 Task。
- 创建或修改 Tag。
- 根据 Snapshot Attention 自动生成 mutation。
- 把计划步骤静默写入 OmniFocus。

### Explicit authorization required

只有用户明确要求创建一个 OmniFocus Task 时，才可以进入 `create_task` 流程。只有用户明确要求在
已有 Folder 中创建固定 Project Skeleton 时，才可以考虑 `create_project_skeleton` 流程；两者不能
由分析、计划或推断相互替代。

明确创建请求示例：

- “在 OmniFocus Inbox 创建任务……”
- “把这件事加入 OmniFocus……”
- “在这个 Project 下新增一个任务……”
- “在这个 Action Group 下创建一个子任务……”

不是创建授权的示例：

- “我需要记得……”
- “帮我规划一下……”
- “这个应该怎么拆？”
- “分析一下我现在最该做什么。”
- “建议我创建哪些任务。”

如果用户意图不清楚，应先澄清，不调用 mutation。

### Server-side enforcement remains authoritative

能力边界由 server-side profile registration、runtime feature gates、Tool schema、Ledger、verification 和 error semantics 共同保证。客户端指令只能帮助路由，不能替代服务端边界。

如果任一 mutation 返回 `write_disabled` 或其他失败结果，应按返回结果说明，不得声称已经创建。

## 3. Input Classification

收到用户请求后，先分类，再决定是否调用 Tool。

### Information request

用户只想知道事实或状态。

示例：

- “这个 Project 当前是什么状态？”
- “这个 Action 的 due date 是直接设置的吗？”
- “最近 7 天完成了什么？”
- “有没有名为 X 的 Tag？”

处理方式：

- 使用 read tool。
- 不调用任何 mutation Tool。

### Task analysis request

用户希望分析现有 OmniFocus 内容。

示例：

- “分析当前全局状态。”
- “看一下这个 Project 有没有阻塞。”
- “解释这个 Action Group 的结构。”

处理方式：

- 先读取事实。
- 将 Confirmed facts、Analysis / inference、Recommendations 分开。
- 不自动写入。

### Planning request

用户希望拆解、计划或设计行动。

示例：

- “帮我把这个目标拆成下一步。”
- “这件事应该怎么安排？”
- “给我一个任务列表草案。”

处理方式：

- 可以输出建议和草案。
- 不调用任何 mutation Tool，除非用户随后明确要求创建某一个 Task 或固定 Project Skeleton。

### Explicit creation request

用户明确要求创建一个 OmniFocus Task。

示例：

- “创建一个 Inbox 任务：给 Alice 发邮件。”
- “在 Project X 里新增任务：整理报价。”
- “在这个 Action Group 下创建子任务：检查合同。”
- “创建任务并添加 Tag Y。”

处理方式：

- 进入澄清和 readiness checklist。
- 只能创建一个 Task。
- destination 必须明确。
- 任何 Project / Parent / Tag identity 必须 fresh read。

### Project Skeleton creation request

用户明确要求在已有 Folder 中创建一个带固定 Action Group 和 starter Action 结构的 Project Skeleton。

示例：

- “在已经确认的 Folder 中创建一个带两个 Action Group 的项目骨架。”
- “按确认的结构创建这个 Project Skeleton。”

处理方式：

- 这是独立于单 Task 的 mutation 路由，不适用本指南的单 Task schema、Project/Parent placement
  和一次一个 Task 规则。
- 只有当当前客户端实际发现 `create_project_skeleton` 时，才转到专用的
  [`CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md`](CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md)。
- 如果 Tool 未被发现，说明当前客户端不可用；不得伪造调用、退回 `create_task`，也不得拼接多个
  `create_task` 调用模拟 Project Skeleton。
- 如果用户只是要求分析结构、给出规划或拆解建议，不调用任何 mutation Tool。

## 4. Read-First Workflow

### When to use each read tool

| 用户目标 | 首选 Tool | 说明 |
|---|---|---|
| 当前全系统状态 | `get_lean_snapshot` | 读取 compact current-state。检查 `total`、`returned`、`truncated`。 |
| 单个 Project | `get_project` | 读取 Project aggregate、kind、Folder、状态和日期语义。 |
| 单个 Action / Action Group / Project Root | `get_task` | 读取 Task-shaped object，保留 kind、hierarchy、direct / effective / source。 |
| 完成历史 | `get_completed_since` | 必须给出明确 `since`；可复现回顾应提供 `until`。 |
| 查找或消歧已有 Tag | `search_tags` | 只读发现，返回 canonical ID、status、完整 path 和互斥事实。 |

### Minimum necessary reads

默认使用最小充分 Tool set：

- 不为了“更完整”而一次调用所有 read tools。
- 不用全局 Snapshot 回答单对象问题。
- 不用当前状态 Tool 推断完成历史。
- 不批量展开所有 Project 或 Task。
- 只有首轮结果不足以回答时，才选择性下钻。

### Fresh canonical identity requirements

创建前涉及 identity 的目标必须 fresh read：

- Project destination：必须使用同一次用户意图中 fresh `get_project` 返回的 canonical Project ID。
- Parent destination：必须使用同一次用户意图中 fresh `get_task` 返回的 exact eligible ordinary Action Group canonical Task ID。
- Tags：必须使用 fresh `search_tags` 返回的 canonical Tag IDs，并确认完整 root-to-self path。

不能使用：

- 历史聊天里的旧 ID。
- 用户手写的名称或 path 作为 mutation identity。
- 模糊匹配结果。
- Snapshot 中未经确认的候选作为最终写入目标。
- 缓存或截图中的旧事实。

### Discovery and binding are different steps

Project / Parent 的名称只能用于只读 exact locator read 或用户侧消歧，不能作为 mutation identity。

当前 `get_project` 和 `get_task` 支持 `id` 或 exact case-sensitive `name`。它们不是 fuzzy search，也不是候选枚举工具。当前 `personal-production` 没有通用 Project / Task 候选搜索接口；除非 Tool 返回了可用候选上下文，否则不要承诺列举候选。

如果用户只提供名称：

1. 只有当该名称可作为 exact locator 唯一命中时，才可继续。
2. 如果返回 `not_found` 或 `ambiguous_match`，要求用户提供 canonical ID、完整准确名称或其他区分信息。
3. 使用 fresh `get_project` 或 `get_task` 返回的 canonical ID 完成 binding。
4. 只有完成 fresh binding 后，才能调用 `create_task`。

不得把 Project / Parent name 或 path 直接传入 mutation。不得在当前 Tool surface 无法发现候选时自行猜测。

## 5. Task Clarification

在创建前，只澄清完成安全创建所需的最小信息。不要把澄清阶段扩展成无限规划。

### Name

必须有明确 Task name。

如果用户只表达目标或想法，应先把候选 Task name 复述给用户确认。

### Outcome

Outcome 用于分析和命名，不是 `create_task` 的独立字段。

如果 outcome 不清楚，可以帮助用户形成更清晰的 Task name 或 note。

### Next action

Next action 用于判断创建的 Task 是否具体可执行。

如果用户要求“帮我规划”，不要自动创建；先提供建议，等待明确创建授权。

### Project

如果用户要求创建到 Project：

- 使用 exact ID 或 exact case-sensitive name 调用 `get_project` 进行 fresh binding。
- 只能使用 exact Active Project canonical ID。
- 创建前清楚复述 Project name、Folder context、standard / single-actions 类型。
- 如果 Project 不明确、重名、非 Active 或无法确认，不调用 `create_task`。

不得按 Project name 或 path 直接写入。

### Parent

如果用户要求创建到 Parent：

- 使用 exact ID 或 exact case-sensitive name 调用 `get_task` 进行 fresh binding。
- Parent 必须是 exact eligible ordinary Action Group。
- 创建前清楚复述 Parent name、kind、所在 Project、Folder context 和必要的 parent-chain distinction。

禁止：

- leaf Action parent placement。
- Project Root parent placement。
- Parent name / path mutation lookup。
- fuzzy match。
- fallback 到 Inbox 或 Project。

Leaf Action parent placement is intentionally deferred and requires separate design review.

### Tags

如果用户要求添加 Tag：

- 调用 `search_tags` fresh discovery。
- 只接受 1-5 个 existing Active Tags。
- 必须确认完整 root-to-self path。
- 只向 `create_task` 传 canonical `tagIds`。

禁止：

- 按 Tag name / path 写入。
- 自动创建 Tag。
- 静默省略用户要求的 Tag。
- 用旧 `search_tags` 结果作为长期写入授权。

### Dates

`create_task` 可接受 plannedDate、dueDate、deferDate。

日期必须是明确的绝对 datetime，带 UTC offset 或 `Z`。解析日期时使用用户已知时区。

如果用户只说“明天”“下周五”等相对时间，且根据用户时区能得到唯一结果，可以在调用前清楚展示，或在结果中复述使用的时间。只有存在歧义，或 GPT 需要自行选择具体时间时，才再次询问。

禁止擅自为纯日期补充任意时刻，除非 Tool schema 或已接受规则明确规定该转换方式。不要传入无 offset datetime 或纯日期。

### Estimate

`estimatedMinutes` 可用于创建阶段。

如果用户给出“半小时”“2 小时”等自然语言估时，应转换为分钟并复述确认。

### Note

`create_task` 支持在创建阶段写入 task note。

note 可用于保存用户提供的上下文、背景、链接或简短说明。不要把大量分析结果、未确认计划或 AI recommendation 自动塞入 note。

如果用户明确要求“整理为备注并创建”，该授权已经足够。纯格式整理不必额外询问。只有 GPT 添加新事实、判断、建议，或改变用户原意时，才需要再次确认。

### Confirmation policy

不需要额外确认的情况：

- 用户已明确要求创建一个 OmniFocus Task。
- Task name、destination 和可选字段均明确。
- fresh read 只产生一个符合要求的 exact target。
- GPT 没有补充或改变用户要求。

必须额外确认的情况：

- 存在多个候选或 exact locator 返回 `ambiguous_match`。
- GPT 对 name、note、日期、destination 或 Tags 做了实质性推断。
- 相对时间存在歧义，或 GPT 需要选择具体时间。
- 用户要求包含 unsupported 部分。
- 目标上下文与用户描述不一致。
- 写入结果不确定。

原则：明确请求直接执行，歧义请求才确认；不要为了形式安全反复询问已经明确的创建请求。

## 6. Creation Readiness Checklist

调用 `create_task` 前，逐项确认：

- 用户明确要求创建一个 OmniFocus Task。
- 只创建一个 Task，不是 batch。
- Task name 明确。
- destination 明确：
  - Inbox，或
  - fresh exact Active Project，或
  - fresh exact eligible ordinary Action Group。
- Project / Parent / Tag 没有名称解析、模糊匹配或 fallback。
- 所有 requested Tags 已通过 fresh `search_tags` 确认完整 path 和 canonical IDs。
- 不存在 unsupported requirements：
  - repeat
  - notifications
  - batch
  - edit / move / reparent / complete / delete existing task
  - automatic Tag creation
  - leaf Action parent placement
- 日期已经转换为带 offset 或 `Z` 的 absolute datetime；如存在歧义或需要选择具体时间，已向用户确认。
- note 没有加入未经用户授权的新事实、判断或建议；如 GPT 改变原意，已向用户确认。
- 已为本次新创建意图生成 fresh UUID `idempotencyKey`。
- 如果是透明 retry，复用完全相同的 `idempotencyKey` 和语义 payload。

任一项不满足时，不调用 `create_task`。

## 7. create_task Invocation Workflow

### Inbox

流程：

1. 确认用户明确要求创建一个 Inbox Task。
2. 确认 name 和可选字段。
3. 生成 fresh UUID `idempotencyKey`。
4. 调用 `create_task`，destination 为 Inbox。
5. 根据返回结果向用户说明。

### Project

流程：

1. 用户明确要求创建到某个 Project。
2. 使用 exact ID 或 exact case-sensitive name 调用 `get_project` fresh binding。
3. 确认 Project 是 exact Active Project。
4. 向用户复述 Project name、Folder context 和 Project 类型。
5. 确认 name、note、dates、estimate、flags、Tags 等可选字段。
6. 生成 fresh UUID `idempotencyKey`。
7. 调用 `create_task`，destination 使用 canonical Project ID。

不得把 Project name 传入 mutation resolver。

### Action Group

流程：

1. 用户明确要求创建到某个 Parent / Action Group。
2. 使用 exact ID 或 exact case-sensitive name 调用 `get_task` fresh binding。
3. 确认目标 kind 是 eligible ordinary Action Group。
4. 向用户复述 Parent name、kind、Project、Folder context 和必要的 parent chain。
5. 确认 name、note、dates、estimate、flags、Tags 等可选字段。
6. 生成 fresh UUID `idempotencyKey`。
7. 调用 `create_task`，destination 使用 canonical Parent Task ID。

不得创建到 leaf Action 或 Project Root。

### Tags

流程：

1. 用户明确要求创建 Task 并添加 Tag。
2. 调用 `search_tags` fresh discovery。
3. 用完整 path 消歧。
4. 确认 1-5 个 Active Tag canonical IDs。
5. 如果同时有 Project 或 Parent destination，按对应流程 fresh read destination。
6. 调用 `create_task`，仅传 canonical `tagIds`。

如果任何 Tag 要求无法满足，不调用 `create_task`，也不创建无 Tag Task。

## 8. Result and Error Handling

### success

只有返回 `success=true` 时，才能说明 Task 已创建。

回答应包含：

- 创建成功。
- 位置：Inbox / Project / Parent。
- 如有 Tags，说明已按确认的 Tags 创建。
- 如有 warnings，按返回内容说明。

### replay

如果返回表示 replay 的成功结果，不应再次调用 mutation。

应说明这是同一 idempotency intent 的重放结果，而不是新建第二个 Task。

### retrySafe

`retrySafe=true` 表示在相同语义 payload 和同一 idempotency key 下可能可以安全重试。不要自行改变 payload 后重试。

`retrySafe=false` 时，不要自动重试；先向用户说明状态。

### mayHaveWritten

`mayHaveWritten=true` 表示写入结果不确定或可能已经发生。

处理方式：

- 不自动再次创建。
- 明确告知用户结果不确定。
- 按恢复确认优先级处理，不要猜测。

恢复确认优先级：

1. 返回的 canonical task ID。
2. Ledger / replay evidence。
3. 能够唯一绑定的 readback evidence。
4. 人工检查。

不得仅根据 Task name 判断本次写入是否成功。Task name 可能重复、位于不同 Project、来自既有任务，或因不确定重试产生重复。

### disabled

`write_disabled` 表示没有创建 Task。

常见 disabled reason：

- global creation disabled
- project placement disabled
- parent placement disabled
- tag assignment disabled

回答必须明确：“没有创建 Task。”

### stale identity

如果 Project / Parent / Tag 在创建前重新验证失败，可能是 stale identity、状态变化或权限边界变化。

处理方式：

- 不 fallback。
- 不按名称重新猜测。
- 要求用户重新确认当前目标。
- 必要时重新执行 fresh read。

## 9. Prohibited Behaviors

禁止行为：

- inference-to-mutation：把分析、建议或推断自动写入 OmniFocus。
- fuzzy destination：目标不明确时猜测 Project / Parent。
- fallback：Project / Parent 失败时改创建到 Inbox 或 Project。
- automatic Tag creation：缺失 Tag 时自动创建。
- silent omission：用户要求 Tag / Parent / Project 时静默省略。
- batch creation：一次创建多个 Task。
- name/path mutation identity：把名称或 path 当作写入 identity。
- unsupported field omission：用户要求 repeat、notification、move、complete、delete 等 unsupported 行为时静默忽略。
- unsafe retry：`mayHaveWritten=true` 或 `retrySafe=false` 时自动重试。
- broad read expansion：为了创建一个 Task 批量读取大量 Project / Task。

## 10. Example Workflows

### Inbox

用户：

```text
在 OmniFocus Inbox 创建任务：给 Alice 发报价邮件。备注写：周五前确认版本。
```

处理：

1. 识别为 explicit creation request。
2. destination = Inbox。
3. name = `给 Alice 发报价邮件`。
4. note = `周五前确认版本`。
5. 生成 fresh UUID。
6. 调用 `create_task`。
7. 只有 `success=true` 才说明创建成功。

### Project

用户：

```text
在“客户 A 官网改版”项目里创建任务：整理首屏文案。
```

处理：

1. 使用 exact ID 或 exact case-sensitive name 调用 `get_project` 进行 fresh binding。
2. 如果 `ambiguous_match` 或 `not_found`，先要求用户提供 canonical ID、完整准确名称或其他区分信息。
3. 如果是 Active Project，复述 Project name、Folder、类型。
4. 生成 fresh UUID。
5. 调用 `create_task`，destination 使用 canonical Project ID。

### Action Group

用户：

```text
在“准备合同材料”这个 Action Group 下新增：检查签字页。
```

处理：

1. 使用 exact ID 或 exact case-sensitive name 调用 `get_task` 进行 fresh binding。
2. 确认目标是 eligible ordinary Action Group。
3. 复述 Parent、Project、Folder context。
4. 生成 fresh UUID。
5. 调用 `create_task`，destination 使用 canonical Parent Task ID。

如果目标是 leaf Action，不调用 `create_task`。

### Tags

用户：

```text
创建任务：更新预算表，并加上 Finance / Review 这个 Tag。
```

处理：

1. 调用 `search_tags` fresh discovery。
2. 确认完整 path 唯一且 Active。
3. 向用户复述 selected full path。
4. 生成 fresh UUID。
5. 调用 `create_task`，传 `tagIds`。

如果 Tag 不存在，不自动创建 Tag，也不创建无 Tag Task。

### analysis without creation

用户：

```text
帮我分析今天最该处理哪些项目。
```

处理：

1. 调用 `get_lean_snapshot`。
2. 检查 truncation。
3. 输出 Confirmed facts、Analysis / inference、Recommendations。
4. 不调用 `create_task`。

### unclear request

用户：

```text
我得记得给 Alice 发报价。
```

处理：

1. 这是可能的 future intent，但不是明确创建授权。
2. 可以询问：“要我把它作为一个 OmniFocus Task 创建到 Inbox 吗？”
3. 在用户明确同意前，不调用 `create_task`。

### uncertain write result

`create_task` 返回：

```text
mayHaveWritten=true
```

处理：

1. 不自动重试。
2. 说明创建结果不确定，可能已经写入。
3. 如有 canonical task ID，按 ID 读取确认。
4. 如无 canonical task ID，不得仅按名称推断；应检查 Ledger / replay evidence、能够唯一绑定的 readback evidence，或请用户人工确认。

## 11. Personal Task Analysis Rules

本节暂时保留，用于后续细化个人任务分析策略。

当前不在本节定义：

- priority 打分规则
- health / risk 模型
- stalled 判断模型
- review cadence
- 自动下一步生成规则

在正式定义前：

- health、risk、priority、stalled 均只能作为 AI inference。
- 不得写入 Domain schema。
- 不得自动转成 OmniFocus mutation。
- 不得替代用户最终判断。

## 12. Maintenance

### Source files

维护本指南时，至少检查：

- `docs/PROJECT_STATUS.md`
- `docs/SOURCE_MAP.md`
- `docs/integration/CHATGPT_APP_INSTRUCTIONS.md`
- `docs/integration/GPT_TOOL_USAGE_GUIDE.md`
- `src/serverInstructions.ts`
- `src/serverRegistration.ts`
- `src/serverRegistration.test.ts`

涉及 `create_task` 时，额外检查：

- `docs/architecture/decisions/ADR-006-controlled-create-task-v1.md` + accepted amendments
- `docs/design/create-task/README.md`
- `src/tools/definitions/createTask.ts`
- `src/domain/taskCreation/`
- Ledger / idempotency / verifier / protocol tests

涉及 Project Skeleton 路由时，额外检查：

- `docs/integration/CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md`
- `src/config/createProjectSkeletonFeatureFlag.ts`
- `src/tools/definitions/createProjectSkeleton.ts`
- `src/domain/projectSkeleton/`
- Skeleton registration、Ledger、verifier 和 protocol tests

### Update triggers

以下情况必须更新本指南：

- `personal-production` Tool surface 变化。
- `create_task` schema 或语义变化。
- `create_project_skeleton` 注册 gate、schema 或路由语义变化。
- 新增或移除 allowed destination。
- Tag、Project 或 Parent identity 规则变化。
- `mayHaveWritten`、`retrySafe`、Ledger、verification 或 fail-closed 行为变化。
- Server Instructions 更新影响 GPT 自动调用流程。
- `docs/PROJECT_STATUS.md` 或 `docs/SOURCE_MAP.md` 改变当前能力或来源判断。

### Validation

纯文档更新至少运行：

```bash
git diff --check
```

如果同时修改 Server Instructions、Tool schema、registration 或 Domain behavior，运行：

```bash
npm run build
npm test
git diff --check
```
