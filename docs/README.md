# Project Documentation

本页是当前文档导航。若内容出现冲突，按“当前代码与测试 > Accepted ADR/冻结契约 > 最新验收 > 工程日志 > 旧草案/讨论”判断。

## 当前状态与来源

- [PROJECT_STATUS.md](./PROJECT_STATUS.md)：当前已完成、待设计和明确不在范围的能力。
- [SOURCE_MAP.md](./SOURCE_MAP.md)：关键结论到代码、测试、ADR 和历史来源的映射。
- [Tree V5 实验归档](./history/TREE_V5_EXPERIMENT_ARCHIVE.md)：已暂停的 Tree/P2/P3 研究、immutable experiment tags、固定 checkpoint SHA、收敛前审计 branch 与重新开启门槛。
- [DEVELOPMENT.md](./DEVELOPMENT.md)：Domain Tool 分层、Raw Contract、测试验收和发布纪律。
- [reorganization/](./reorganization/)：本次文件盘点、主题矩阵、冲突清单和实际整理方案。

## OmniFocus-MCP v2

- [v2 文档目录](./v2/README.md)：v2 已冻结产品需求与顶层架构、项目启动门禁，以及后续专项设计、计划和验收文档的统一入口。
- v2 目标不代表当前生产能力；当前行为仍以代码、注册测试、Accepted ADR、PROJECT_STATUS 和 SOURCE_MAP 为准。

## 当前架构

- [Architecture_Audit.md](./Architecture_Audit.md)：历史静态架构审计；当前 Tool surface 以 PROJECT_STATUS、注册测试和 Tool definitions 为准。
- [OmniFocus-Agent-MCP_Architecture_Audit_v1.md](./OmniFocus-Agent-MCP_Architecture_Audit_v1.md)：`v1.0-personalized` 历史审计快照。
- [ADR-001：Domain-First](./architecture/decisions/ADR-001-domain-first-architecture.md)
- [ADR-002：Direct Owner Semantics](./architecture/decisions/ADR-002-direct-owner-semantics.md)
- [ADR-003：Task/Action Boundary](./architecture/decisions/ADR-003-task-action-boundary.md)
- [ADR-004：Lean Snapshot Scope](./architecture/decisions/ADR-004-lean-snapshot-scope.md)
- [ADR-005：AI/Mutation Boundary](./architecture/decisions/ADR-005-ai-boundary.md)
- [ADR-006：Controlled create_task V1（含 V4 current-state summary）](./architecture/decisions/ADR-006-controlled-create-task-v1.md)

## 当前生产 Tool surface

| Tool | 当前契约/概览 | 工程历史 |
|---|---|---|
| `get_task` | [项目 README](../README.md#get_task) | [GET_TASK_ENGINEERING_LOG](../engineer_log/GET_TASK_ENGINEERING_LOG.md) |
| `get_project` | [项目 README](../README.md#get_project) | [GET_PROJECT_ENGINEERING_LOG](../engineer_log/GET_PROJECT_ENGINEERING_LOG.md) |
| `get_completed_since` | [项目 README](../README.md#get_completed_since) | [GET_COMPLETED_SINCE_ENGINEERING_LOG](../engineer_log/GET_COMPLETED_SINCE_ENGINEERING_LOG.md) |
| `get_lean_snapshot` | [项目 README](../README.md#get_lean_snapshot) | [engineer_log 阅读顺序](../engineer_log/README.md) |
| `search_tags` | [项目 README](../README.md#search_tags) | [Tag discovery acceptance](./design/create-task/PHASE_T1_TAG_DISCOVERY_ACCEPTANCE.md) |
| `create_task` | [项目 README](../README.md#current-production-surface) | [ADR-006 current-state summary](./architecture/decisions/ADR-006-controlled-create-task-v1.md) |
| `create_project_skeleton` | [AI 调用规范](./integration/CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md) | [Skeleton 设计与验收](./design/CREATE_PROJECT_SKELETON_CONVERGENCE_DESIGN.md) |

共享 Planned/Due/Defer、direct ownership 和截断语义以 [ADR-002](./architecture/decisions/ADR-002-direct-owner-semantics.md)、[ADR-004](./architecture/decisions/ADR-004-lean-snapshot-scope.md) 和 [日期语义演进](./history/evolution-summaries/date-semantics-evolution.md) 为入口。

## Profile 与后续设计

- 当前 Profile：`personal-production` 与 `upstream-full`，见 [PROJECT_STATUS](./PROJECT_STATUS.md#当前节点)。
- [`personal-production` 状态页](./design/personal-production/README.md)：当前精选生产能力与后续扩展边界。
- [`create_task` V4 状态页](./design/create-task/README.md)：当前 V4 的 Inbox/Project/Parent/既有 Active Tag 边界；详细 acceptance 是历史证据，不替代代码/测试。
- [设计区说明](./design/README.md)：进入设计阶段前必须保持的事实/授权边界。

## Query、App 与运维

- [`query_omnifocus` Reference](../QUERY_TOOL_REFERENCE.md) 与 [Examples](../QUERY_TOOL_EXAMPLES.md)：`upstream-full` generic read 能力。
- [GPT Tool Usage Guide](./integration/GPT_TOOL_USAGE_GUIDE.md)：完整 Tool routing 规范。
- [ChatGPT App Instructions](./integration/CHATGPT_APP_INSTRUCTIONS.md)：当前 `personal-production` 的压缩运行时指令。
- [Tunnel 日常维护与 Tool 发布手册](../tunnel/docs/OmniFocus-MCP-Tunnel日常维护与新增Tool操作手册.md)：当前唯一正式 Tunnel 运维入口。

## 历史和演进

- [工程日志索引](../engineer_log/README.md)
- [Domain Tool 演进](./history/evolution-summaries/domain-tool-evolution.md)
- [日期语义演进](./history/evolution-summaries/date-semantics-evolution.md)
- [Profile 与 AI 边界演进](./history/evolution-summaries/profile-and-ai-boundary-evolution.md)
- [`create_task` 与 Tag 方向](./history/evolution-summaries/create-task-and-tag-direction.md)
- [v1 个性化实现与验收历史](./history/personalization-v1-implementation-and-acceptance.md)

仓库内没有独立的外部仓库调研记录，也没有原始聊天导出；不要从本导航推断这些材料已被归档。

## 当前下一步

`personal-production` 当前精确为五个 Domain read Tools、`create_task` V4、受独立 gate 保护的 `create_project_skeleton`、零 Resources 和零 Prompts。明确授权的单个 Task 仍可进入 Inbox、exact Active Project 或 fresh exact eligible ordinary Action Group，并可选添加 1–5 个 freshly-validated 既有 Active Tag canonical IDs；Skeleton 只在已有符合资格 Folder 下创建固定 Project 结构。不得从 Profile 名称推断 Tag CRUD、generic batch、Folder 创建或 Tree 能力。完整 Skeleton 合同见 [AI 调用规范](./integration/CREATE_PROJECT_SKELETON_AI_CALL_GUIDE.md)。
