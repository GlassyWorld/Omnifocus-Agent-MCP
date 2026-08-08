# 来源地图

> 本文件用途：说明不同类型问题应优先去哪里验证。
> 本文件是证据导航，不是实时 checkout 状态页，也不替代代码、测试、ADR 或验收记录。

## 文件职责分层

- `AGENTS.md`：当前仓库级 Codex / Agent 协作约束，以及修改前的工作护栏。
- `docs/PROJECT_STATUS.md`：当前项目是什么状态。
- `docs/SOURCE_MAP.md`：遇到问题应去哪里找证据。
- `docs/v2/TOP_LEVEL_ARCHITECTURE.md`：OmniFocus-MCP v2 已冻结的顶层架构基线。
- Accepted ADR：为什么这样设计，以及哪些契约已经被接受或修订。
- `src/serverInstructions.ts` 与 `docs/integration/`：GPT 路由和 Tool 调用说明。
- Design docs / acceptance / audit snapshots：具体设计、阶段验收和历史追溯。
- Code + Tests：运行时行为、Tool schema 和注册集合的最终事实来源。

## 来源使用原则

按问题类型选择来源，而不是把所有文件当作同一种权威：

- 运行时行为、Tool schema、注册集合和 gate：先看代码与测试。
- Agent 如何修改仓库：读取 `AGENTS.md`；它约束协作方式，不替代运行时事实。
- v2 顶层系统组成、边界和依赖不变量：看已冻结的 `docs/v2/TOP_LEVEL_ARCHITECTURE.md`。
- 具体架构理由和专项冻结契约：看适用的已接受 ADR 及其 amendment。
- 当前项目状态摘要：看 `docs/PROJECT_STATUS.md`，并回到代码和测试核实关键能力。
- GPT 路由和调用流程：看 `src/serverInstructions.ts` 与当前集成指南。
- 历史阶段、设计过程和审计背景：看 design docs、acceptance docs 和历史快照；它们不自动代表当前能力。

发生冲突时，当前代码与测试优先判断实际行为；`AGENTS.md` 的仓库协作规则在其适用范围内优先于普通流程说明。

## 当前能力与历史导航

- **Current production capability**：`src/serverRegistration.ts`、`src/serverRegistration.test.ts`、相关 Tool definition、feature gate 和 `src/serverInstructions.ts`；`docs/PROJECT_STATUS.md` 提供带日期的状态摘要。
- 默认 `personal-production` 注册 5 个 read tools 和 `create_task`，共 6 个 Tool。
- `create_project_skeleton` 是 gated 第 7 个 Tool，仅当 `OMNIFOCUS_CREATE_PROJECT_SKELETON_ENABLED === "true"` 时注册；注册不等于某部署已开启共享 mutation gate 或实际写入。
- 分支、`HEAD` 和 remote-tracking ref 属于仓库运行时事实，应通过 git 命令核对；本文件不把某个 commit 永久定义为当前 checkout，也不假设本地 `origin/main` 是远端最新状态。
- **Architecture decisions**：ADR-001、ADR-005、ADR-006；ADR-006 的 V1 主体是历史设计，必须先读其 current-state summary/amendment。
- **v2 target architecture**：[`docs/v2/TOP_LEVEL_ARCHITECTURE.md`](./v2/TOP_LEVEL_ARCHITECTURE.md) 是已冻结的 Top-Level Architecture Baseline V1.0；它定义目标架构不变量，不代表当前生产系统已完成实现。
- **Historical acceptance**：`docs/design/create-task/` 的 Phase acceptance 文档，仅证明其记录日期的验收。
- **Experimental archive**：[`docs/history/TREE_V5_EXPERIMENT_ARCHIVE.md`](./history/TREE_V5_EXPERIMENT_ARCHIVE.md)、
  四个本地 `experiment/*` annotated tags、其中记录的固定 commit SHA，以及唯一保留的
  `archive/local-main-before-convergence-20260728-6326128` 审计 branch；不代表 production
  runtime，也不是部署授权。旧 `archive/*` branch 名称若出现在历史审计或设计记录中，只说明当时事实。

Architecture Audit、旧 Phase 设计和其他快照只用于历史追溯；需要当前 Tool 数量、schema、gate 或生产能力时，必须转向代码、注册测试和当前集成指南。

## 问题类型与权威来源

| 问题 | 优先查看 | 辅助来源 | 说明 |
|---|---|---|---|
| 当前 `personal-production` Tool 数量 | `src/serverRegistration.test.ts` | `src/serverRegistration.ts`、`docs/PROJECT_STATUS.md` | 注册测试是最快的精确验证入口。 |
| 当前 Resource 边界 | `src/serverRegistration.test.ts` | `src/serverRegistration.ts` | `personal-production` 当前不暴露 Resources。 |
| 仓库级 Agent 协作约束 | `AGENTS.md` | `docs/PROJECT_STATUS.md` | 修改仓库前读取；不替代代码、测试或 Tool schema。 |
| 新增、删除或修改 MCP Tool | `src/serverRegistration.ts` | `src/serverRegistration.test.ts`、相关 Tool definition | Tool surface 变化必须从 registration 和精确集合测试开始确认。 |
| 当前 Profile 选择逻辑 | `src/config/serverProfile.ts` | `src/config/serverProfile.test.ts` | 默认行为由 resolver 代码定义。 |
| v2 顶层架构边界与依赖方向 | `docs/v2/TOP_LEVEL_ARCHITECTURE.md` | `docs/v2/SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md`、适用的已接受 ADR | 顶层规范以冻结基线为准；信息全集用于完整语境与追溯。 |
| Domain-first 架构原则 | `docs/architecture/decisions/ADR-001-domain-first-architecture.md` | `docs/DEVELOPMENT.md`、`src/domain/**` | 不绕过 Adapter / Domain / Mapper 边界。 |
| AI 与 mutation 边界 | `docs/architecture/decisions/ADR-005-ai-boundary.md` | `src/serverInstructions.ts`、相关测试 | 分析、建议、计划不等于 mutation 授权。 |
| `create_task` 总体契约 | `src/tools/definitions/createTask.ts`、`src/serverRegistration.test.ts` | `docs/architecture/decisions/ADR-006-controlled-create-task-v1.md` + amendments | ADR-006 包含历史 V1 文本；当前 public contract 必须由代码/测试先行判断。 |
| `create_task` 当前 public schema | `src/tools/definitions/createTask.ts` | `src/domain/taskCreation/*Schemas.ts`、`src/serverRegistration.test.ts` | wire schema 必须保持 strict 且 client-visible。 |
| `create_task` runtime 行为 | `src/domain/taskCreation/` | Ledger、verifier、service、primitive tests | 保持 feature gates、Ledger、lock、verification、错误语义。 |
| `create_project_skeleton` 总体契约 | `src/tools/definitions/createProjectSkeleton.ts`、`src/serverRegistration.test.ts` | [`CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md`](./integration/CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md)、`src/domain/projectSkeleton/` | 当前调用契约以代码和专用指南为准；S5B acceptance 仅作历史验收记录。 |
| `create_project_skeleton` runtime 行为 | `src/domain/projectSkeleton/` | Ledger、verifier、service、primitive tests | 保持 Skeleton gate、same-folder conflict、mutation lock、readback verification 与 replay 语义。 |
| mutation error semantics | `src/domain/taskCreation/createTaskErrors.ts` | Ledger、verifier、service tests | 重点确认 `mayHaveWritten`、`retrySafe`、fail-closed、partial success 和 replay 语义。 |
| Tag discovery | `src/domain/tag/**` | `src/tools/definitions/searchTags.ts`、相关测试 | `search_tags` 是只读发现，不是写入授权。 |
| Parent placement | `src/domain/taskCreation/` 中 parent-related modules | Phase 4 design / acceptance docs | 当前仅允许 parent kind 为 Action Group 的 ordinary parent placement。Leaf Action parent placement is intentionally deferred and requires separate design review. |
| `upstream-full` 兼容能力 | `src/serverRegistration.ts` | `src/serverRegistration.test.ts` | `upstream-full` 更宽，不代表生产默认能力。 |
| 默认开发验证 | `docs/DEVELOPMENT.md` | `package.json`、`vitest.config.ts` | 默认验证是 build、unit tests、diff check。 |
| 真实 OmniFocus 验收 | 相关 Phase acceptance docs | integration tests、Tunnel/LaunchAgent 运维文档 | 真实写入、canary、部署操作必须单独授权。 |
| Tunnel / LaunchAgent 状态 | Tunnel 运维文档与实时检查 | acceptance docs | 运行时状态可能漂移，不能只靠仓库文档断言。 |

## 修改类型快速入口

### 新增或修改 MCP Tool

先阅读：

- `docs/PROJECT_STATUS.md`
- `AGENTS.md`
- `src/serverRegistration.ts`
- `src/serverRegistration.test.ts`
- 相关 Tool definition
- 相关 Domain / primitive / schema tests

注意：

- 不要从已有 primitive 推断可以进入 `personal-production`。
- 不要把 `upstream-full` 能力当作生产默认能力。
- Tool surface 变化必须更新精确注册测试。

### 修改 `create_task`

先阅读：

- `docs/PROJECT_STATUS.md`
- `AGENTS.md`
- `docs/architecture/decisions/ADR-006-controlled-create-task-v1.md` + accepted amendments
- `docs/design/create-task/README.md`
- `src/tools/definitions/createTask.ts`
- `src/domain/taskCreation/`
- Ledger / idempotency 相关测试
- verifier / readback verification 相关测试
- protocol / registration schema tests

注意：

- 保持 strict schema。
- 保持 feature gates、Ledger、mutation lock、exact readback verification。
- 保持 `mayHaveWritten`、`retrySafe`、fail-closed 和 replay 语义。
- 不引入 generic mutation executor。

### 修改生产能力边界

先阅读：

- `docs/PROJECT_STATUS.md`
- `AGENTS.md`
- `docs/SOURCE_MAP.md`
- 相关 ADR
- 相关 design / acceptance docs
- `src/serverRegistration.ts`
- `src/serverRegistration.test.ts`

注意：

- 生产能力变化必须能被代码、测试和当前状态文档共同证明。
- 不要只更新说明文档而不更新 registration tests。
- 不要只依赖客户端指令形成安全边界。

### 修改运行时部署或运维流程

先阅读：

- Tunnel / LaunchAgent 运维文档
- 相关 acceptance docs
- 当前 runtime 检查结果

注意：

- 运行时状态可能与仓库代码不同。
- 涉及真实 OmniFocus canary、生产 flag、LaunchAgent 或 Tunnel 修改时，必须单独获得明确授权。

### 修改 Domain read 语义

先阅读：

- 相关 ADR
- `docs/DEVELOPMENT.md`
- 对应 `src/domain/**`
- 对应 Tool definition
- adapter / mapper / schema / composer tests

注意：

- 不要让 MCP handler 承担核心业务语义。
- 不要因为输出缺字段而直接暴露 generic raw query。
- direct / effective / source 语义必须保持可测试。

## 当前关键事实摘要

截至 `docs/PROJECT_STATUS.md` 记录的状态日期：

- `personal-production` 是当前生产 Profile。
- `personal-production` 当前暴露五个 read tools。
- 默认 `personal-production` 暴露一个 mutation tool：`create_task`，共 6 个 Tool。
- `create_project_skeleton` 是独立 gate 开启后注册的第 7 个 Tool，也是当前受控 mutation capability；它不是无条件默认能力。
- Tool 注册、共享 mutation gate 和某个实际部署的 loaded flags 是三个不同事实，必须分别核对。
- `create_task` 支持在创建阶段写入 task note。
- `personal-production` 当前不暴露 Resources。
- 根目录 `AGENTS.md` 已存在并纳入版本控制，是当前仓库协作约束，不是未来规划。
- `upstream-full` 保留更宽的 upstream-compatible surface，但必须显式选择。
- Phase 4 Parent Task placement production enablement 已记录为完成。
- Parent placement 完成不授权 generic CRUD、名称解析、模糊匹配、fallback、edit、move、complete、delete、batch、repeat 或 notifications。

## 常见漂移风险

- ADR-006 同时包含 V1 历史设计和后续 amendment，不能只读旧段落判断当前能力。
- Phase design 文档可能记录的是当时阶段边界，不一定代表当前生产状态。
- 运行时 flag、Tunnel、LaunchAgent 状态可能不同于仓库代码，涉及生产状态时必须实时验证。
- `upstream-full` 中存在 mutation tools，但不能推断为 `personal-production` 能力。
- `search_tags` 返回的是发现事实，不是长期 mutation token。
- `create_task` 的目标和 Tag 必须在 mutation 前重新验证，不能依赖旧聊天、缓存或历史截图。

## 更新规则

以下情况需要更新本文件：

- 新增或替换某类问题的权威来源
- Tool / Resource / Profile 边界变化
- 某个旧文档被明确 supersede
- `docs/PROJECT_STATUS.md` 的结构或职责变化
- `AGENTS.md` 的适用范围、长期协作护栏或必读文件规则变化

保持本文件短小。详细证据应放在 ADR、设计文档、验收记录和工程日志中。
