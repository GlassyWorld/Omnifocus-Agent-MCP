# `create_project_skeleton` AI 调用规范

> 本指南只描述当前仓库实现的 `create_project_skeleton` 调用流程。代码、Tool public schema、注册测试和 server-side enforcement 是最终事实来源；本指南不替代它们。schema 或注册条件变化时，必须同步更新本指南。

## 1. Tool 定位与可用条件

`create_project_skeleton` 是一个受限的 Project Skeleton 创建 Tool。它在一个已经存在且通过服务端新鲜资格检查的 OmniFocus Folder 下创建：一个 Project、1–5 个直接属于该 Project 的 parallel Action Groups，以及每个 Group 恰好一个 starter Action。

它不是通用批量创建接口、`create_tasks`、Folder 创建器、任意树构建器、Project 编辑/移动工具、模板引擎或 generic CRUD。普通单个 Task 应使用 `create_task`；分析、规划和结构建议本身不会授权任何写入。

该 Tool 只注册到 `personal-production`，并受独立 gate 控制：

```text
OMNIFOCUS_CREATE_PROJECT_SKELETON_ENABLED === "true"
```

只有运行环境将该变量精确设置为字符串 `"true"` 时，Tool 才会注册并被客户端发现。变量未设置、为空、大小写不同或包含额外空白时，Tool 不注册。代码实现了该能力，不等于每个实际部署都已开启它；实际部署状态必须实时验证。

此外，Tool handler 还要求共享的 `create_task` mutation gate 开启：`OMNIFOCUS_CREATE_TASK_ENABLED === "true"`。因此，即使 Skeleton Tool 已注册，若共享 mutation gate 未开启，调用仍会返回 `write_disabled`，不会执行 Skeleton service。

`personal-production` 的注册数量为：

- 默认 6 个 Tool：5 个 read Tool 加 `create_task`；
- Skeleton gate 开启后增加 `create_project_skeleton`，共 7 个 Tool。

## 2. 显式授权与调用前确认

以下请求只是分析或规划，不是写入授权：

- “帮我规划一个项目”；
- “给我一个项目结构建议”；
- “分析一下这个项目应该有哪些 Group”。

只有用户明确要求真实创建 Project Skeleton，并明确或确认最终结构时，才可以准备 mutation。

调用前必须确认：

1. 用户明确授权创建 Project Skeleton，而不是只要求分析或规划。
2. Project `name` 已确定。
3. `destination` 已绑定到准确的现有 Folder canonical ID。
4. `projectType` 已确定。
5. 所有 Group 和每个 Group 的 starter Action 名称已确定。
6. AI 没有把推断出的额外字段、日期、Tag、Note 或其他意图加入请求。
7. 本次新创建意图使用新的 `idempotencyKey`。

如果 AI 修改了名称、Folder、项目类型或任一 Group/starter 结构，修改后的 payload 是新的写入意图，必须重新取得用户授权，并生成新的 `idempotencyKey`。

## 3. Destination 与身份绑定

`destination` 只能表示一个已存在的 Folder，结构固定为：

```json
{
  "kind": "folder",
  "folderId": "<existing-folder-canonical-id>"
}
```

`folderId` 必须是目标 Folder 的 canonical ID：非空字符串，长度不超过 512，且不能有首尾空白。它不是 Folder 名称、路径、Project ID 或 Task ID。

Folder 名称或路径只能用于人类确认，不能作为 mutation identity。不得使用名称查找后猜测 ID、fuzzy matching、root/Inbox/其他 Folder fallback 或自动创建 Folder。当前 `personal-production` 没有公开的 Folder discovery Tool；如果没有可靠的现有安全路径取得并确认 Folder canonical ID，应停止并请求用户先完成目标绑定。

服务端会在写入前按该 ID 重新检查：

- ID 对应对象确实是 Folder；
- Folder 存在且为 Active；
- Folder 的祖先链没有 Dropped Folder；
- 同一 Folder 下没有同名 Project。

这些检查失败时不会自动换 Folder、换名称或回退到其他目标。

## 4. Public schema

请求根对象是 strict object，只接受以下五个顶层字段；五个字段全部 required，没有 optional 字段，未知字段会被拒绝。所有嵌套对象同样是 strict object。

| 字段 | 类型与约束 | 语义 |
| --- | --- | --- |
| `name` | string；trim 后非空；最多 500 个字符 | 新 Project 名称 |
| `destination` | object；只允许 `kind` 与 `folderId` | 创建位置，必须是 Folder canonical identity |
| `destination.kind` | literal `"folder"` | 当前唯一支持的目标类型 |
| `destination.folderId` | string；非空；最多 512 个字符；不得有首尾空白 | 已存在目标 Folder 的 canonical ID |
| `projectType` | enum：`"parallel"` 或 `"sequential"` | 新 Project 的 OmniFocus 执行类型 |
| `groups` | array；至少 1 个、最多 5 个元素 | 要创建的直接子 Action Groups，顺序就是创建和验证顺序 |
| `groups[].name` | string；trim 后非空；最多 500 个字符 | Action Group 名称；Group 名称在同一请求中 trim 后必须唯一 |
| `groups[].starterAction` | object；只允许 `name` | 该 Group 唯一的 starter Action |
| `groups[].starterAction.name` | string；trim 后非空；最多 500 个字符 | starter Action 名称 |
| `idempotencyKey` | UUID string | 本次创建意图的幂等键 |

`groups` 不能是空数组，也不能超过 5 个元素。每个 Group 必须且只能声明一个 `starterAction`。当前 schema 不支持嵌套 Group、第二个 starter、额外 Action、Group metadata 或 Project/Action 的 Note、Tag、日期、Flag、Estimate、重复和通知字段。

`projectType` 的含义与 OmniFocus Project 的 `sequential` 属性映射如下：

- `"parallel"`：OmniFocus Project 的 `sequential` 为 false；每个生成的 Action Group 也必须是 parallel Action Group。
- `"sequential"`：OmniFocus Project 的 `sequential` 为 true；Group 本身仍固定为 parallel Action Group，不会因此变成 sequential Group。

不支持其他值，例如 `"serial"`、`"standard"` 或任意自定义类型；这些值会导致 `invalid_arguments`，不会执行写入。

容量固定为：1 个 Project + 每个 Group 1 个 Action Group + 每个 Group 1 个 starter Action，最多 `1 + 5 × 2 = 11` 个对象。

## 5. 创建后的结构

成功后，结构应为：

```text
Folder
└── Project (parallel 或 sequential)
    ├── Action Group 1 (parallel)
    │   └── starter Action 1
    ├── Action Group 2 (parallel)
    │   └── starter Action 2
    └── ...
```

Group 直接属于该 Project。starter Action 直接属于对应 Group。不会创建普通顶层 Action，不会创建额外子 Action，也不会创建 Folder。

## 6. 合法调用示例

下面是符合当前 public schema 的 JSON。将 `folder-canonical-id` 替换为已经确认的真实 Folder canonical ID 后，才可能通过目标资格检查；该占位值本身只是合法的字符串形状示例。

```json
{
  "name": "Launch Website",
  "destination": {
    "kind": "folder",
    "folderId": "folder-canonical-id"
  },
  "projectType": "parallel",
  "groups": [
    {
      "name": "Prepare content",
      "starterAction": {
        "name": "Draft the content outline"
      }
    },
    {
      "name": "Prepare release",
      "starterAction": {
        "name": "Confirm the release checklist"
      }
    }
  ],
  "idempotencyKey": "123e4567-e89b-42d3-a456-426614174000"
}
```

该示例不包含不存在的顶层 `project` 对象，也不包含 schema 未声明的字段。每个新创建意图都应使用新的 UUID；示例中的 key 不能直接复用于另一项真实创建。

## 7. 幂等、重试与结果处理

透明 retry/replay 只能复用完全相同的 payload 和完全相同的 `idempotencyKey`。不得为了绕过错误换一个 key；改变 Project 名称、目标 Folder、项目类型、Group 或 starter 后，必须重新确认并使用新 key。

成功结果包含：

- `success: true`；
- `operation.idempotencyKey` 与 `operation.replayed`；
- 已通过验证的 `project`，包括 canonical `id`、`name`、`folderId`、`projectType` 和 `verified: true`；
- 已通过验证的 `groups`，每项包括顺序 `index`、Group canonical `id`、名称、`verified: true` 和 starter Action canonical `id`；
- `partial: false`。

`operation.replayed: true` 表示同一 Ledger 意图的安全重放结果，不是第二次创建。收到成功 replay 后不得再次调用。

失败结果是 `success: false`，并包含 `code`、`message`、`mayHaveWritten` 和 `retrySafe`；部分阶段可能还包含已验证的 `progress`。按当前实现处理：

- Tool 未注册：通常表示 Skeleton gate 未开启，客户端无法发现和调用该 Tool；不得通过其他 Tool 绕过 gate。
- `write_disabled`：Skeleton gate 或共享 mutation gate 未开启；本次调用未执行 Skeleton service，不得绕过 gate。
- `invalid_arguments`：payload 不符合 strict schema，例如字段缺失、未知字段、非法 enum、空名称、空 `groups`、超过 5 个 Group 或重复 Group 名称；不要删掉用户要求的字段后重试。
- `folder_not_eligible`：Folder 不存在、不是 Folder、不是 Active、祖先不合格或新鲜读取失败；停止并重新绑定/调查目标，不自动 fallback。
- `project_name_conflict`：目标 Folder 中已经存在同名 Project；停止，不自动改名。
- `idempotency_conflict`：同一个 key 已绑定不同 payload；不得用该 key 提交不同意图，也不要盲目生成新 key。
- `write_failed`：Project 写入在服务端确认的写前阶段被拒绝；仍应把返回的 `mayHaveWritten` 和 `retrySafe` 作为最终依据。
- `partial_success` 或 `verification_failed`：部分对象可能已经存在，或写后精确验证未通过；停止，不补建、不删除、不修改、不换 key。
- `outcome_uncertain`：某个 dispatch 可能已经写入但没有可靠 canonical identity；停止，不使用新 key 重试，先调查 Ledger、返回的 `progress` 和可验证的 canonical readback。
- `replay_target_unavailable`：已有 Ledger replay 记录，但记录的对象或层级无法重新验证；停止并人工调查。

当失败结果的 `mayHaveWritten` 为 true，绝不能仅根据名称判断是否成功，也不能自动开始第二次创建。应优先使用返回的 canonical IDs、Ledger/replay evidence 和能够唯一绑定的 readback evidence；证据不足时请用户人工确认。`retrySafe` 只描述服务端对相同意图重试的状态，不替代新的用户授权。

## 8. 禁止行为

禁止：

- 将分析、计划或 AI 推断自动升级为 Project Skeleton 创建；
- 使用 Folder 名称、路径、Project/Task ID 代替 Folder canonical ID；
- fuzzy matching、root/Inbox/其他 Folder fallback 或自动创建 Folder；
- 添加 schema 未支持的 `project` 顶层对象、嵌套 Group、额外 Action、Note、Tag、日期、Flag、Estimate、重复或通知；
- 将 `create_project_skeleton` 当作通用批量 CRUD 或 `create_tasks`；
- gate 关闭时尝试绕过注册条件或共享 mutation gate；
- 失败、不确定或部分成功后用新 key 盲目重试；
- 使用 `create_task` 补齐缺失节点，或自动清理 Canary/部分结果。

## 9. 维护时至少核对的来源

修改本 Tool 的 schema、注册条件、错误语义或创建结构时，至少重新核对：

- `src/tools/definitions/createProjectSkeleton.ts`
- `src/domain/projectSkeleton/createProjectSkeletonSchemas.ts`
- `src/domain/projectSkeleton/createProjectSkeletonService.ts`
- `src/config/createProjectSkeletonFeatureFlag.ts`
- `src/serverRegistration.ts`
- `src/serverRegistration.test.ts`
- `src/tools/definitions/createProjectSkeleton.test.ts`
- `src/domain/projectSkeleton/createProjectSkeletonSchemas.test.ts`

如果这些来源与本指南不一致，以当前代码和测试为准，并在同一变更中更新本指南。
