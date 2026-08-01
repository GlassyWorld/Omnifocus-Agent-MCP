# 项目当前状态

> 状态日期：2026-08-01
> 本文件记录当前项目状态、已实现能力、当前约束、已知偏差和下一步工作，作为 Codex 和维护者的当前状态导航页。
> 代码、注册测试和已接受 ADR 对实际行为具有更高权威性；本文件是有日期的状态摘要，不是不可变设计规范。

## 当前 checkout 与验证快照

以下信息是本次只读核对快照（2026-08-01）；本次未执行联网 `fetch`：

- 当前分支：`main`
- 当前 `HEAD`：`008b41e79bd2a415eda112d6c08dc36bcbe9800b`
- 本地 `origin/main` remote-tracking ref：`8aa593fc49c3a9e28b10d9917d3d65c78a8f6755`
- 本次核对中，当前 `HEAD` 与本地 `origin/main` 不同。
- `origin/main` 只表示本地已有的 remote-tracking ref，不表示本次已联网核验远端最新状态。

上述分支、引用和 commit 仅记录本次验证上下文，不构成长期固定的 production checkout、当前基线或能力定义。需要实时确认时，应使用 git 命令和运行时检查；能力仍以代码、注册测试及适用的已接受 ADR 为准。

## 当前生产 Profile 与能力模型

- 当前生产 Profile：`personal-production`
- 默认注册 5 个 read tools 与 `create_task`，共 6 个 Tool。
- `create_project_skeleton` 已在代码中实现，但仅当
  `OMNIFOCUS_CREATE_PROJECT_SKELETON_ENABLED === "true"` 时注册；该 gate 开启后，Tool 总数为 7。
- `create_project_skeleton` 的实际写入还受共享 `OMNIFOCUS_CREATE_TASK_ENABLED === "true"` mutation gate、handler 校验、Ledger、lock 和 verification 约束。Tool 被注册不等于任意部署已经开启写入。
- `personal-production` 不暴露 Resources；具体注册集合以
  `src/serverRegistration.ts` 和 `src/serverRegistration.test.ts` 为准。
- Skeleton 的完整 schema 和调用示例见
  [`CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md`](./integration/CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md)。

当前仓库代码不等于某个实际客户端或生产运行时的已加载状态。Tunnel、LaunchAgent、loaded flags 和真实 OmniFocus 状态必须单独实时验证。

## 历史里程碑、实验线与暂停工作

### 已完成里程碑（历史阶段）

- `create_task` Phase 1 Inbox
- Phase 2B Project placement
- Phase T1 Tag discovery
- Phase T2 Tag assignment
- Phase 4 Parent Task placement production enablement
- S5A `create_project_skeleton` Tool registration
- S5B production Connector/Tunnel Canary 与同 key idempotent replay
- S5B same-folder Project conflict reader native collection 修复与 production deployment
- S5C production enablement、仓库盘点与文档 reconciliation

S5A、S5B、S5C 和 Phase 4 是已完成的历史阶段名称；它们不代表当前分支名、当前 checkout 或所有部署的实时状态。

### 实验线

- 当前规范实验入口是四个本地 annotated tags：
  `experiment/tree-v5-phase3`（`632612804bc381d5146f79bc947cb4aa1f11f018`）、
  `experiment/create-task-v5-phase3r-schema-compatibility`（`0ff590952839fd271df8dc99b70cbe7d895c7364`）、
  `experiment/project-p2-runtime-r2`（`38801a42e5dfb77e55ba6e292e498dfe9667b90b`）和
  `experiment/project-p3-prep`（`c425b00061cae276a727ef7c6c95a67d2175b0c2`）。
- Project-R、Project P2-PREP、dependency-R、Phase 4 与 Phase 5 Prep 是
  `experiment/project-p3-prep` 祖先链上的固定历史节点；通过精确 commit SHA 定位，不再由 branch
  作为规范入口，也不构成 active development。
- 唯一保留的 `archive/*` branch 是
  `archive/local-main-before-convergence-20260728-6326128`。它保存仓库收敛前 local `main`
  的审计语义；虽然与 `experiment/tree-v5-phase3` 指向同一 commit，本轮不以 Tree 实验 tag
  替代这项独立语义。
- 这些本地 tags、固定 SHA 与审计 branch 都不是 `origin/main`，不是生产部署授权，也不改变本文件所述生产 surface。
- 入口、checkpoint 和重新开启条件见 [`TREE_V5_EXPERIMENT_ARCHIVE.md`](./history/TREE_V5_EXPERIMENT_ARCHIVE.md)。

### 暂停或未授权工作

在新的用户价值决策前，不实施：P3 six-Tool generation receipts、receipt hash chain、HMAC Tool-input fingerprints、Tunnel-generation forensic binding、P5-specific runtime、Phase 6-P 或 generic arbitrary-topology Canary engine。

重新开启必须先说明具体日常需求、使用频率、现有单任务创建能力为何不足、维护成本、生产安全边界与最小实现范围。

## 当前 Profile 选择

Profile 选择逻辑由代码定义，修改文档前必须重新确认。

当前代码事实：

- `src/config/serverProfile.ts` 定义 `resolveServerProfile`
- unset、空字符串或纯空白 `OMNIFOCUS_MCP_PROFILE` 当前解析为 `personal-production`
- 当前支持的 Profile 为：
  - `personal-production`
  - `upstream-full`
- `src/serverRegistration.ts` 负责根据选定 Profile 注册对应 Tool 和 Resource

## 当前生产 Tool surface

当前生产 Profile 为 `personal-production`。

Read tools：

- `get_task`
- `get_project`
- `get_completed_since`
- `get_lean_snapshot`
- `search_tags`

默认 mutation tool：

- `create_task`

条件 mutation tool：

- `create_project_skeleton`（独立 Skeleton gate 开启时）

当前 mutation tools 都是 request-scoped、显式授权、受 server-side gate、strict schema、Ledger、shared
mutation lock、exact readback 与 verifier 保护的有限能力；不存在 generic batch CRUD。

Resources：

- 无

当前注册事实应优先通过以下文件确认：

- `src/serverRegistration.ts`
- `src/serverRegistration.test.ts`

## 已实现能力

Domain read 能力：

- Task reading
- Project reading
- Completed history
- Lean Snapshot
- Tag discovery

受控创建能力：

- Inbox task creation
- exact Active Project placement
- existing Active Tag assignment by canonical ID
- ordinary parent placement where parent kind is Action Group
- `create_project_skeleton` 固定 Project Skeleton 创建能力；该能力受独立 registration gate 和共享 mutation gate 控制，详细调用契约见专用指南。

`create_task` 当前支持的任务字段包括：

- 任务名称
- 备注 / note
- planned / due / defer 时间
- flagged
- estimated minutes
- destination
- optional tag IDs
- idempotency key

安全机制：

- strict public schema
- 显式 destination
- Project / Parent / Tag 均使用 canonical ID
- runtime feature gates
- idempotency key
- Ledger / replay semantics
- mutation lock
- exact readback verification
- `mayHaveWritten` 错误语义
- fail-closed disabled response

## 当前 `create_task` 边界

允许范围，仅限用户明确请求创建一个 OmniFocus Task 时：

- 在 Inbox 创建一个 Task
- 在一个 exact Active Project 中创建一个 Task
- 在一个 freshly-read exact eligible ordinary Action Group 下创建一个 Task
- 可选添加 1-5 个 freshly-discovered existing Active Tag canonical IDs
- 可选写入备注 / note
- 可选写入 plannedDate、dueDate、deferDate、flagged、estimatedMinutes

不允许范围：

- 使用 Project name 或 path 作为 mutation identity
- 使用 Parent name 或 path 作为 mutation identity
- fuzzy matching
- 目标不明确时 fallback 到 Inbox 或 Project
- parent placement under leaf Action
- Project Root 作为 Parent placement 目标
- 自动创建 Tag
- 静默省略用户要求的 Tag
- 编辑已有 Task
- 移动或 reparent 已有 Task
- complete / delete
- repeat / notifications
- batch CRUD
- generic mutation executor

## 当前仓库协作约束

- 根目录 `AGENTS.md` 已纳入版本控制，是当前仓库级 Codex / Agent 协作约束的一部分。
- 开始修改前必须读取并遵守 `AGENTS.md`，同时按其要求读取本文件、`docs/SOURCE_MAP.md` 和相关事实来源。
- `AGENTS.md` 承载长期稳定的工作护栏，不替代代码、测试、Tool schema、ADR 或当前状态核对。
- “Codex 协作规则固化”不再是“创建 `AGENTS.md`”这一未来规划；后续若有工作，只应具体描述为规则维护、审查或必要的范围修订。

当前没有已批准的进行中开发阶段。未来 Phase 或 S6 规划只有在获得明确范围和设计评审后，才应写入当前工作状态。

## 明确暂缓或未授权

以下能力当前不属于 `personal-production` 已授权 mutation surface：

- Full Snapshot MCP
- 独立 `ActionView` / `get_action`
- generic mutation gateway
- edit existing task mutation
- delete existing task mutation
- complete existing task mutation
- move existing task mutation
- parent placement under leaf Action
- batch CRUD
- repeat / notifications
- 自动 Tag 创建或 Tag CRUD
- AI 根据分析结果自动写回 OmniFocus

`create_project_skeleton` 不改变以上边界；它只在一个已有、符合资格的 Folder 下创建固定
Project Skeleton，不创建 Folder，不支持 `create_tasks`、任意拓扑、Project 编辑、移动、完成或删除。

## 修改代码前必须阅读

修改生产能力前，至少阅读：

- `AGENTS.md`
- 本文件
- `docs/SOURCE_MAP.md`
- 相关 ADR
- 相关设计文档
- 相关测试

涉及 MCP surface 变化时，必须检查：

- `src/serverRegistration.ts`
- `src/serverRegistration.test.ts`

涉及 `create_task` 变化时，必须检查：

- `src/domain/taskCreation/**`
- Ledger / idempotency 相关测试
- verification 相关测试
- public schema / protocol registration 测试
- 对应设计与验收文档

## 默认验证流程

普通代码或文档同步完成后，默认验证：

```bash
npm run build
npm test
git diff --check
```

真实 OmniFocus integration、生产 canary、LaunchAgent / Tunnel 修改或任何实际 mutation 验收，必须单独获得明确授权。

## 更新规则

以下情况需要更新本文件：

- `personal-production` tool/resource surface 变化
- `create_task` public contract 变化
- 某个 Phase 从设计进入已验收实现
- 生产 enablement 或 rollback 改变当前能力
- 默认 Profile 或 profile selection 逻辑变化
- `AGENTS.md` 的适用范围、长期协作护栏或必读文件规则变化
- gated capability 的注册条件、共享 mutation gate 或实际能力边界变化

不要在本文件中放入详细 Phase 历史。详细证据应保留在 ADR、设计文档、验收记录和工程日志中。
分支、`HEAD`、remote-tracking ref 和运行时 loaded flags 不作为本文件的永久维护字段；需要这些事实时，应重新执行 git 或运行时核对，并将具体 commit 仅作为带日期的验证快照记录。
