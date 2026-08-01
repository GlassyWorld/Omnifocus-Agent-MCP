# Design Area

本目录保存设计边界、已接受决策和验收入口。设计文档可以解释原因和演进过程，但当前行为仍以代码、注册测试、行为测试和 Accepted ADR 为准。

## Current state

- `create_task` 当前为 V4 public contract，支持 Inbox、exact Active Project、既有 Active Tag assignment，以及 freshly-read exact eligible ordinary Action Group parent placement。
- ordinary Action Group parent placement 已在冻结 Phase 4 边界内启用。
- leaf Action parent placement、Project Root 作为 ordinary parent、名称/path/fuzzy resolution、fallback 和 existing-task reparent 仍不支持。
- `create_project_skeleton` 已实现为独立的 gated mutation capability；它不是 `create_task` V4 schema 的扩展，也不是默认无条件能力。
- `personal-production` 默认注册 5 个 read tools 与 `create_task`，共 6 个 Tool；Skeleton registration gate 开启后增加第 7 个 Tool。
- `personal-production` 当前不注册 MCP Resources 或 Prompts；`upstream-full` 的兼容性 Resources 是另一 profile 的注册事实。

完整 Skeleton 调用规范见 [`CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md`](../integration/CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md)。

## Historical milestones

历史阶段保留用于追溯，不代表当前状态：

- V3 记录了 Tag assignment 进入 `create_task` 后、Phase 4 public contract 发布前的阶段事实。
- Phase 4 早期设计和验收曾将 ordinary parent placement 标记为暂缓；后续 accepted amendment、V4 发布、Canary 和正式 enablement 已将其限定启用。
- S5A/S5B/S5C 记录了 Skeleton 从独立设计、注册、Canary 到受控 enablement 的演进；它们不是当前分支或部署状态的替代来源。

不要从旧阶段文档中的“唯一 mutation”“六 Tool”或“Phase 4 暂缓”表述推断当前能力。

## Deferred capabilities

当前仍不属于 `personal-production` surface：

- leaf Action parent placement；
- edit、move、reparent、complete、delete existing task；
- batch mutation、repeat、notifications；
- automatic Tag creation 或 Tag CRUD；
- generic CRUD framework、generic mutation executor 和 arbitrary topology。

ordinary Action Group parent placement 不应继续列入 deferred。

## Design navigation

- [`personal-production`](./personal-production/README.md)：Profile 设计原则、当前 mutation 边界和能力矩阵。
- [`create_task` V4 development status](./create-task/README.md)：阶段证据、V4 能力和历史验收索引。
- [`PHASE4_PARENT_TASK_PLACEMENT_DESIGN.md`](./create-task/PHASE4_PARENT_TASK_PLACEMENT_DESIGN.md)：Parent placement 的设计与冻结边界。
- [`ADR-006`](../architecture/decisions/ADR-006-controlled-create-task-v1.md)：`create_task` 总体契约及 accepted amendments；阅读时必须区分历史正文与 current-state summary。
- [`CREATE_PROJECT_SKELETON_CONVERGENCE_DESIGN.md`](./CREATE_PROJECT_SKELETON_CONVERGENCE_DESIGN.md)：Skeleton 的历史设计记录，当前 gate 和 public contract 以代码、注册测试和专用调用指南为准。
- [`PROJECT_STATUS.md`](../PROJECT_STATUS.md) 与 [`SOURCE_MAP.md`](../SOURCE_MAP.md)：当前状态摘要和事实来源导航。

## Design rules

未来设计必须继续区分：

```text
OmniFocus / Domain facts
AI inference or recommendation
user-authorized mutation intent
confirmed mutation result and audit evidence
```

任何新增或扩展 mutation 都必须先经过独立设计评审，并保持 bounded production surface、canonical identity、server-side enforcement、fail-closed、幂等/replay、写后 verification 和清晰的不确定写入语义。
