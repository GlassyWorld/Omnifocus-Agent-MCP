# personal-production Profile Design Status

## 当前 Profile 契约

- 当前支持 `personal-production` 和 `upstream-full`；旧 `personal-readonly` 值没有 alias。
- 未设置、空字符串或纯空白的 `OMNIFOCUS_MCP_PROFILE` 默认解析为 `personal-production`；`upstream-full` 需要显式选择。
- 默认 `personal-production` 注册 5 个 read tools 与 `create_task`，共 6 个 Tool。
- `create_project_skeleton` 已实现，但只有
  `OMNIFOCUS_CREATE_PROJECT_SKELETON_ENABLED === "true"` 时才注册；开启后共 7 个 Tool。
- `personal-production` 当前不注册 MCP Resources 或 Prompts。该表述描述当前注册代码，不表示 MCP 框架永远不支持这些能力；`upstream-full` 的 Resources 属于另一 profile 的兼容 surface。

Server-side profiles allowlist 是能力边界，Instructions 只负责行为引导。Tool 注册、共享 write gate 和某个实际部署的 loaded flags 必须分别核对。

## `create_task` V4 边界

`create_task` 当前为 V4 public contract，处理一个明确授权的新 Task，支持：

- Inbox placement；
- freshly-read exact Active Project canonical ID placement；
- existing Active Tag assignment by canonical ID；
- freshly-read exact eligible ordinary Action Group parent placement；
- 当前 public schema 支持的 note、dates、estimate、flag 等字段。

Parent placement 的资格和身份边界是：

- mutation 只接受 freshly-read exact canonical Task ID；
- parent kind 必须是 `action_group`，且 self、ancestor、containing Project 和 Folder ancestry 通过当前资格检查；
- leaf Action、Project Root、name/path、fuzzy matching、猜测 ID 和 fallback 均不允许；
- 这不是 edit、move 或 reparent existing task 能力。

实现与测试来源：`src/domain/taskCreation/parentDestination.ts`、`createParentTaskService.ts`、`createParentTaskVerifier.ts`、`createParentTaskSchemas.ts` 及相关测试。

## `create_project_skeleton` 的边界

`create_project_skeleton` 是独立的 gated mutation capability：

- 使用自己的 schema、Folder canonical ID destination、固定 Project/Group/starter 结构、Ledger 和 verification；
- 不属于 `create_task` V4 schema；
- 不通过多次 `create_task` 拼接实现；
- 需要独立 Skeleton registration gate，并继续受共享 `OMNIFOCUS_CREATE_TASK_ENABLED === "true"` write gate 和 handler 校验控制；
- Tool 未注册或返回 `write_disabled` 时，不得 fallback 到 `create_task` 或多个 Task 调用。

详细字段、容量、结果和错误语义见 [Skeleton AI 调用规范](../../integration/CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md)。

## 当前能力矩阵

| Capability | Current state | Conditions |
|---|---|---|
| Read current objects | Enabled | Default read surface |
| Read completion history | Enabled | Default `get_completed_since` |
| Search Tags | Enabled | Default `search_tags`，只读发现 |
| Create single Task | Enabled | Explicit authorization and mutation gates |
| Project placement | Enabled | Fresh canonical Active Project ID |
| Ordinary Action Group placement | Enabled | Fresh canonical eligible parent Task ID |
| Leaf Action placement | Deferred | Not supported |
| Create Project Skeleton | Conditionally registered | Independent Skeleton gate plus shared write enforcement |
| Edit/move/complete/delete | Not exposed | Outside current production surface |

## Profile 安全原则

- 默认读取与分析优先；分析、建议、计划和推断不构成 mutation authorization。
- 所有 mutation 必须显式授权，并由 server-side enforcement 作为最终边界。
- Project、Parent、Tag 和 Folder 的 mutation identity 使用 canonical ID，不使用 name/path resolver 或 fuzzy match。
- 目标不明确、能力未注册或写入被禁用时 fail closed，不 fallback、不静默省略用户要求。
- 保留 bounded production surface；Skeleton 是受控扩展，不是向通用 CRUD 演进。
- 两种 mutation 都必须保持 strict schema、Ledger/idempotency、mutation lock、exact readback、verification 和清晰的 `mayHaveWritten`/`retrySafe` 语义。

## 当前 deferred 能力

以下能力仍不属于当前 `personal-production` surface：

- leaf Action parent placement；
- edit、move、reparent、complete、delete existing task；
- batch mutation、repeat、notifications；
- automatic Tag creation 或 Tag CRUD；
- arbitrary topology 和 generic mutation executor。

## 设计与事实来源

- [PROJECT_STATUS](../../PROJECT_STATUS.md)：当前状态摘要。
- [SOURCE_MAP](../../SOURCE_MAP.md)：按问题定位代码、测试、ADR、设计和集成文档。
- [`create_task` V4 development status](../create-task/README.md)：历史阶段与 V4 验收索引。
- [`PHASE4_PARENT_TASK_PLACEMENT_DESIGN.md`](../create-task/PHASE4_PARENT_TASK_PLACEMENT_DESIGN.md)：Parent placement 设计边界。
- [ADR-006](../../architecture/decisions/ADR-006-controlled-create-task-v1.md)：总体契约及 accepted amendments。
- [Skeleton AI 调用规范](../../integration/CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md)：Skeleton 的当前 public 调用说明。

修改本 Profile 的能力边界前，先核对 `AGENTS.md`、当前状态入口、registration、Tool definition、feature gates、相关 Domain 和测试；不要用历史阶段文档覆盖当前代码行为。
