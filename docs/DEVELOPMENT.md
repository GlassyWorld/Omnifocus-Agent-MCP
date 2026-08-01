# Domain Tool Development Guide

本页服务于开发、调试和验证。当前行为与公开 Contract 仍以代码、注册测试、行为测试及
Accepted ADR 为最高事实来源；本页不替代这些来源，也不把历史验收快照当作实时运行时事实。

## 当前 Profile 与 MCP surface

Profile 选择由 `src/config/serverProfile.ts` 定义。未设置、空字符串或纯空白的
`OMNIFOCUS_MCP_PROFILE` 当前解析为 `personal-production`；`upstream-full` 需要显式选择。

### `personal-production`

默认注册 6 个 Tool：

Read tools：

- `get_task`
- `get_project`
- `get_completed_since`
- `get_lean_snapshot`
- `search_tags`

Mutation：

- `create_task`

条件能力：

- `create_project_skeleton` 仅在
  `OMNIFOCUS_CREATE_PROJECT_SKELETON_ENABLED === "true"` 时注册；注册后共 7 个 Tool。

因此，Tool surface 必须写成“默认 6 个、Skeleton gate 开启后 7 个”，不能把 7 个 Tool 写成无条件默认状态。

`personal-production` 当前不注册 MCP Resources，也不注册 MCP Prompts。这里描述的是当前 profile
注册结果，不是断言 MCP 框架永远不支持这些能力。`upstream-full` 当前由注册代码额外提供兼容性 Tool
和 Resources；当前 server registration 代码没有注册 Prompts。

### 两类 mutation gate

- Skeleton registration gate 决定 `create_project_skeleton` 是否注册并可被客户端发现。
- 共享 write gate `OMNIFOCUS_CREATE_TASK_ENABLED === "true"` 决定 `create_task` 及 Skeleton
  handler 是否允许进入实际写入流程；Skeleton 已注册不等于本次写入一定可用。
- `create_task` 还按 destination/字段受 Project、Parent、Tag 的独立 gate 保护。

注册、写入允许和某个实际部署已加载的环境变量是三个不同事实，必须分别通过代码、测试和运行时检查确认。

当前注册事实至少核对：

- `src/serverRegistration.ts`
- `src/serverRegistration.test.ts`
- `src/config/createProjectSkeletonFeatureFlag.ts`
- `src/config/createTaskFeatureFlag.ts`
- `src/serverInstructions.ts`

## 当前 `create_task` V4

`create_task` 当前为 V4 public contract，不是 V3。它仍是严格的“创建一个新 Task” Tool，支持：

- Inbox placement；
- exact Active Project placement；
- freshly-read exact eligible ordinary Action Group parent placement；
- 既有 Active Tag 的 canonical ID assignment；
- 当前 schema 允许的 note、dates、estimate、flag 和其他字段；
- canonical identity、idempotency、exact readback verification 和 fail-closed result semantics。

Parent placement 的当前边界：

- 只接受 freshly-read、exact、eligible 的 `action_group` canonical Task ID；
- 不接受 leaf Action、Project Root、名称、path、模糊匹配、猜测 ID 或 fallback；
- parent 必须处于允许状态，所属 Project 和 Folder ancestry 必须通过服务端资格校验；
- 具体条件以 `src/domain/taskCreation/parentDestination.ts`、parent service、verifier 和测试为准。

`create_task` 不提供 edit、move、reparent、complete、delete、batch、repeat、notifications 或自动创建 Tag。
`create_project_skeleton` 不属于 `create_task` 的 schema 扩展。

## 条件 `create_project_skeleton`

Skeleton 是独立的受控 mutation capability，不是默认 Tool，也不是通过多次 `create_task` 拼接的替代方案。
它拥有独立的 public schema、Folder destination、Project/Group/starter 结构、Ledger、verification 和 replay
语义。完整调用契约见
[`CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md`](./integration/CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md)。

修改 Skeleton 时，除注册和 feature gate 外，还要核对：

- `src/tools/definitions/createProjectSkeleton.ts`
- `src/domain/projectSkeleton/`
- `src/tools/definitions/createProjectSkeleton.test.ts`
- `src/domain/projectSkeleton/` 下的 schema、service、verifier 和 replay tests

## 分层边界

```text
OmniFocus Raw Data
    -> Primitive Query
    -> Strict Adapter
    -> Domain Semantics
    -> Mapper / Composer
    -> MCP Tool Definition
    -> Profile Registration
```

- Raw primitive 只读取、过滤和映射固定字段，不承载个人业务语义。
- Adapter 规范化合法数据，但不得修复缺失字段或错误类型等损坏的 Raw Contract。
- Domain Layer 不依赖 MCP Tool error types；Tool handler 不重新实现 Domain semantics。
- Domain View 不公开内部 `RawTask`、`RawProject`、`RawCompletedTask`、`RawLeanTask` 或
  `RawLeanProject`。
- Direct facts 必须与 effective 或 inherited facts 分离，并保留 provenance。
- 不把具体项目历史、个人判断、健康度、风险、优先级或 recommendation 硬编码进 Domain。

## Raw Contract

每个 Domain Tool 使用独立最小字段集合，所有字段都必须具有显式 query mapping，不依赖 generic Raw field fallback：

| Tool | Raw fields | 代码级事实来源 |
|---|---|---|
| `get_task` | `GET_TASK_RAW_FIELDS` | `src/domain/task/taskTypes.ts` |
| `get_project` | `GET_PROJECT_RAW_FIELDS` | `src/domain/project/projectTypes.ts` |
| `get_completed_since` | `GET_COMPLETED_TASK_RAW_FIELDS` | `src/domain/completion/completionTypes.ts` |
| `get_lean_snapshot` | `GET_LEAN_TASK_RAW_FIELDS`、`GET_LEAN_PROJECT_RAW_FIELDS` | `src/domain/snapshot/snapshotTypes.ts` |

改变字段集合时必须同步 primitive mapping、Raw type、Adapter、fixture、Contract tests 和公开 View 的影响分析。
不得因为 Tool 输出缺字段而直接暴露 generic query result。

## 修改 Tool 或能力边界时

涉及以下任一内容时，至少同步检查：

- Tool definition 和 public schema；
- `src/serverRegistration.ts` 与 `src/serverRegistration.test.ts`；
- feature gate 及其测试；
- `src/serverInstructions.ts`；
- 相关 GPT-facing integration guide；
- domain service、primitive、verifier、Ledger/idempotency 和 protocol tests。

新增 mutation 不能从现有 primitive 或 `create_task` 推导授权。必须先有明确设计评审，并保持显式授权、有限 mutation set、canonical identity、auditability、幂等/replay、写后 verification、`mayHaveWritten`/`retrySafe` 和 fail-closed 行为。

不绕过 Adapter、Domain、Mapper、Composer 或 verifier；不引入 generic CRUD framework、generic mutation executor、name/path mutation resolver、fuzzy matching、fallback 或静默省略用户要求的字段。

## 测试与验收

### Fixture tests

至少覆盖：

- Adapter 的缺失字段、错误类型和合法规范化；
- kind、native status、direct/effective/source 和 ownership semantics；
- Mapper/Composer 输出、错误分类、排序、去重、完整计数与截断；
- Tool 参数、success/error envelope、`outputSchema` 和 `structuredContent`；
- Profile 精确 Tool 集合、Resources 边界和 gated Tool 注册条件。

Fixture tests 不访问真实 OmniFocus 数据库。

### Server-side acceptance

Domain Tool 的真实数据验收使用独立 Oracle：

```text
Raw Primitive Oracle
    vs
fresh-build STDIO MCP Domain Tool
```

- Oracle 独立计算 expected semantics，不导入生产 classifier、resolver、mapper 或 composer 作为 expected logic。
- 不得为了制造缺失 Case 而创建或修改真实 OmniFocus 数据；自然缺失应记为 `NOT OBSERVED`，不能记为 `FAIL` 或伪造样本。
- 验收必须记录 build、MCP initialize、Tool registration、字段/Contract mismatch、mutation calls 和 OmniFocus writes。
- 验收数量是里程碑快照，不得当作未来实时数据库事实。

## 标准验证

```bash
npm run build
npm test
git diff --check
npm audit --omit=dev
npm ls @modelcontextprotocol/sdk
```

涉及真实 OmniFocus 的 acceptance 必须单独授权，并遵守只读或明确 mutation 范围；普通单元测试和文档维护不得把真实数据库写入作为隐含步骤。

## Profile 与发布纪律

- 改变 `personal-production` Tool、Resource、Prompt 或 Profile 集合时，必须同步修改 profiles allowlist、精确注册测试和相关文档。
- `upstream-full` 保留兼容 surface，只能显式启用；未经明确任务不删除或改变 upstream Tool 行为。
- 修改 Profile、Instructions、Tool surface、feature gate 或 mutation contract 时，先回到代码和测试确认当前事实，再更新适用的状态、设计和集成入口。
- 未经明确任务不修改 Bridge、Transport、Tunnel 或实际 LaunchAgent 配置。
