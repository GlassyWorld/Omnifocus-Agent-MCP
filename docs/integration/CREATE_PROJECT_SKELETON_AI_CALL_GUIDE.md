# `create_project_skeleton` AI 调用规范

> 规范来源：当前部署的 Tool schema、Server Instructions、adapter/service 合同、Ledger/verifier 测试，以及已完成的 S5B Connector/Tunnel Canary。本文是 `create_project_skeleton` 的唯一主要 AI 调用说明；其他文档应链接到这里，而不是复制完整合同。

## 1. Tool 定位与路由

`create_project_skeleton` 用于在一个已有且符合资格的 OmniFocus Folder 下创建受限的 Project Skeleton。它不是通用批量创建接口、`create_tasks`、Folder 创建器、任意树构建器、Project 编辑/移动工具、模板引擎或 generic CRUD。

使用 `create_task` 的场景是用户明确要求创建一个受支持的单个 Task，例如 Inbox Task、已有 Project 下的 Action，或已有 ordinary Action Group 下的子 Action。使用 `create_project_skeleton` 的场景是用户明确要求在已有 Folder 下创建一个新 Project，并同时创建合同允许的 Action Groups 和 starter Actions。不要为了方便把多个普通 Task 请求转换成 Skeleton，也不要把分析或计划自动写入 OmniFocus。

## 2. 显式授权与目标确认

“帮我规划一个项目”“给我一个结构建议”“分析一下这个项目”都不是写入授权。只有用户明确要求真实创建，例如“在 Work/Active Projects 创建这个 Project Skeleton”或“按下面确认的结构调用 `create_project_skeleton`”，才可准备 mutation。

调用前必须重新展示最终目标、Project 名称、完整树形结构、Group/starter 顺序、预期对象数、用户要求的可选字段，并明确不会创建 Folder。AI 若改变名称、destination、结构或字段，必须重新展示并取得对新版本的确认，同时生成新的 idempotency key。

## 3. Destination 与身份

`destination` 必须是服务端已解析并验证的已有 Folder canonical identity。Folder name/path 只能用于人类确认，不能作为 mutation identity。不得猜测 ID、使用 Project/Task ID、模糊匹配、root/Inbox/其他 Folder fallback，或自动创建 Folder。

当前 `personal-production` 没有公开 Folder discovery Tool；AI 不能假设可以通过不存在的 Tool 枚举 Folder 或把任意路径转换成 ID。若无法从既有安全的只读运维路径取得并确认 canonical Folder ID，应停止并请用户先解决目标绑定，不得提交 name/path 代替。

服务端还会执行 Folder eligibility 和 same-folder Project-name conflict 检查；reader 失败必须按失败处理，不能解释为“无冲突”。

## 4. 固定 schema 与容量

请求必须严格符合当前 Tool schema，拒绝未知字段（`additionalProperties` 不得扩展）。顶层必需字段为 `destination`、`project`、`groups` 和 `idempotencyKey`；`destination` 使用 Folder canonical ID，`project` 提供名称和显式 `projectType`，每个 group 提供唯一名称、`parallel` 语义和一个 starter，starter 提供名称。固定约束为：1 个 Project；1–5 个 Action Groups；每个 Group 恰好 1 个 starter；总对象数最多 11；Group 直接属于该 Project，starter 直接属于对应 Group；不支持嵌套 Group、普通顶层 Actions 或额外 Action。

`projectType` 只使用 schema 允许的 `parallel` 或 `sequential`。除 schema 明确允许且用户明确要求的字段外，不添加 Note、Tag、日期、Flag、Estimate、重复、通知或其他业务字段。固定 Canary 的 2 Groups + 2 starters 是最小示例，不是把能力扩展为任意树。

## 5. 幂等与重试

每个新的创建意图生成一次 fresh UUID v4 `idempotencyKey`。完全相同意图的透明 retry/replay 必须复用完全相同的 payload、destination、名称、结构、可选字段和 key；不得为了绕过错误生成新 key。任何实质性改变都构成新意图，需重新确认并生成新 key。

`replayed=true` 表示同一 Ledger 意图的重放结果，不是第二次创建；收到后不得再调用。`mayHaveWritten` 和 `retrySafe` 只描述服务端状态，不能替代用户对重试的明确授权。

## 6. 结果处理

- `success`：只有此结果才能说明创建完成。报告 Project、Group、starter canonical IDs、verification、`replayed`、`partial` 和 warnings（如有）。
- `replayed=true`：说明返回同一幂等结果，不是重复对象；停止后续调用。
- `write_disabled`、`validation_error` / `invalid_arguments`：写入未完成；不要 fallback、删字段或自动重试。
- `conflict`、`folder_not_eligible`：写前目标检查未通过；不要自动更换 Folder、名称或 key。
- `partial_success`、`verification_failed`、`outcome_unknown`：可能已经写入或状态不完整；立即停止，不补建、不删除、不修改、不换 key。
- `process_failure`：必须结合返回的 `mayHaveWritten`、`retrySafe` 和 operation state 解释；即使 `mayHaveWritten=false`、`retrySafe=true`，也不能未经用户重新授权自动重试。

不要把所有错误都描述成“安全重试”，也不要用 `create_task` 补齐缺失节点。

## 7. 禁止行为

禁止自动创建 Folder/Tag，使用 name/path 或 fallback 绑定目标，根据 AI 分析自动写入，失败后补建或盲目重试，删除/修改已有 Project，把 Tool 描述成 generic batch API，声称支持 `create_tasks`，或追加 schema 不支持的日期、Tag、Note、Flag、Estimate、重复、通知等效果。Canary 对象也不由 AI 自动清理。

## 8. 最小示例流程

1. **只规划**：输出候选 Project 结构，不调用任何 mutation。
2. **明确创建**：取得已确认的 Folder canonical ID，展示最终树和对象数，生成 fresh key，再调用一次。
3. **用户改结构**：重新展示完整结构、重新确认并生成新 key。
4. **成功**：报告返回 IDs 和 verification；若 `replayed=true`，说明是同一结果。
5. **`folder_not_eligible` 且零写入**：报告目标检查失败并停止，不换 Folder/name/key。
6. **`partial_success` / `verification_failed` / `outcome_unknown`**：停止，保留原 key，等待人工调查。
7. **runtime gate 关闭**：报告 `write_disabled`，不绕过 gate。
8. **无法取得 destination identity**：停止，不提交 Folder name/path。

示例结构（仅示意，不含真实 ID 或 key）：

```text
已有 Folder
└── Project (parallel)
    ├── Action Group A (parallel)
    │   └── starter A
    └── Action Group B (parallel)
        └── starter B
```

示例 payload 必须从当前 schema 生成，不能复制历史文档中的伪字段或真实生产值。
