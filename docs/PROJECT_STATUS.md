# 项目当前状态

> 状态日期：2026-07-30
> 本文件用途：记录当前仓库事实与能力边界，作为 Codex 和维护者的当前状态导航页。
> 本文件不替代代码、测试、ADR、设计文档或验收记录。

## 真实状态判断顺序

当文档之间出现冲突时，按以下顺序判断：

1. 当前代码与测试
2. 已接受 ADR 及其 amendment / 冻结契约
3. 最新验收记录
4. 当前状态文档
5. 设计文档
6. 历史草案、工程日志和过往讨论

不要直接把旧 Phase 文档中的限制理解为当前能力。旧文档可能描述的是当时的阶段边界，而不是当前生产状态。

## 生产线、实验线与暂停工作

### Production line

- 当前 production checkout 为 `codex/create-project-skeleton-s5b-production-deployment`，S5C 文档收敛后 HEAD 为
  `7313d1cfd189f75dcb465f172d91dc505424eb1d`；`origin/main` 仍是已发布的 V4 收敛基线，未被本阶段修改。
- 当前 production `personal-production` surface 是五个 read Tools 加两个受控 mutation Tools：
  `create_task` 与 `create_project_skeleton`，共 7 个 Tool；Resources 与 Prompts 均 absent。
- `create_project_skeleton` 已通过正式 Connector/Tunnel/production Server Canary：首次调用与同 key
  replay 均 success，replay 返回同一组 canonical identities，固定结构为 1 Project、2 个 parallel
  Action Groups 与 2 个 starter Actions（共 5 个对象，上限 11）。
- 当前 production runtime 的 `OMNIFOCUS_CREATE_TASK_ENABLED=true` 与
  `OMNIFOCUS_CREATE_PROJECT_SKELETON_ENABLED=true` 均已加载；实际 loaded flags、Tunnel 和
  OmniFocus 状态仍必须单独实时验证。
- S5C 已完成：production gate 已开启，状态、AI 调用规范、README/导航、ADR、Tunnel runbook 与
  历史语境标记已按当前 7-Tool surface 收敛；完整 Skeleton 合同见
  [`CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md`](./integration/CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md)。
- 本文件描述代码/测试事实；Tunnel、LaunchAgent、loaded flags 和真实 OmniFocus 状态必须单独实时验证。

### Experimental line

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

### Paused work

在新的用户价值决策前，不实施：P3 six-Tool generation receipts、receipt hash chain、HMAC Tool-input fingerprints、Tunnel-generation forensic binding、P5-specific runtime、Phase 6-P 或 generic arbitrary-topology Canary engine。

重新开启必须先说明具体日常需求、使用频率、V4 单任务创建为何不足、维护成本、生产安全边界与最小实现范围。

## 当前 Profile 选择

Profile 选择逻辑由代码定义，修改文档前必须重新确认。

当前代码事实：

- `src/config/serverProfile.ts` 定义 `resolveServerProfile`
- unset、空字符串或纯空白 `OMNIFOCUS_MCP_PROFILE` 当前解析为 `personal-production`
- 当前支持的 Profile 为：
  - `personal-production`
  - `upstream-full`
- `src/serverRegistration.ts` 负责根据选定 Profile 注册对应 Tool 和 Resource

## 当前生产 Profile

当前生产 Profile：

```text
personal-production
```

当前 MCP surface：

Read tools：

- `get_task`
- `get_project`
- `get_completed_since`
- `get_lean_snapshot`
- `search_tags`

Mutation tools：

- `create_task`
- `create_project_skeleton`

当前两个 mutation Tool 都是 request-scoped、显式授权、受 server-side gate、strict schema、Ledger、
shared mutation lock、exact readback 与 verifier 保护的有限能力；不存在 generic batch CRUD。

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

## 当前 Phase 状态

已完成：

- `create_task` Phase 1 Inbox
- Phase 2B Project placement
- Phase T1 Tag discovery
- Phase T2 Tag assignment
- Phase 4 Parent Task placement production enablement
- S5A `create_project_skeleton` Tool registration
- S5B production Connector/Tunnel Canary 与同 key idempotent replay
- S5B same-folder Project conflict reader native collection 修复与 production deployment

当前进行中：

- 无（S5C production enablement、仓库盘点与文档 reconciliation 已完成）

明确阶段状态：

- S5A — COMPLETE
- S5B — COMPLETE
- S5C — COMPLETE
- S6 — NOT STARTED

可作为后续规划，但未作为当前仓库约束：

- Codex 协作规则固化
- `AGENTS.md`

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

不要在本文件中放入详细 Phase 历史。详细证据应保留在 ADR、设计文档、验收记录和工程日志中。
