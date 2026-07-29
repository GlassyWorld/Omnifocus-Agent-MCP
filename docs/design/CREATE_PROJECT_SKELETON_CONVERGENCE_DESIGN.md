# CREATE_PROJECT_SKELETON-S0：create_task 边界清理与最小项目骨架设计

状态：`CREATE_PROJECT_SKELETON_DESIGN_COMPLETE`

本报告是 S0 只读设计 checkpoint。它只描述实施边界，不实现
`create_project_skeleton`，也不改变现有生产 Tool 契约。

## 1. Executive Decision

结论如下：

1. 新增独立的 `create_project_skeleton`，不扩展 `create_task`。
2. Skeleton 采用固定拓扑：一个 Project、1–5 个 Action Group，每个 Group 恰好一个 starter Action，最多 11 个对象。
3. `create_task` 永久保持“单个 Task 写入 Inbox、既有 Project 或既有 eligible Action Group”的边界；生产版不需要预先重构。
4. 采用专用 `ProjectSkeletonService` 编排，复用已验证的安全 primitive、canonical identity、精确 readback、共享 mutation lock 和文件 Ledger 原子写入语义；不恢复完整 Tree engine。
5. 采用一个按 operation 记录的 Skeleton Ledger，包含 Project、Group、starter 的固定 slot 状态；不得把一次 Skeleton 当成数据库原子事务。
6. 输出成功对象的 Project、Group 和 starter canonical ID；不确定对象不冒充已验证对象，日志和 audit 不记录原始 ID。
7. 首版只支持名称、Folder canonical ID、显式 Project type、Group/starter 名称、可选 starter note 和 idempotency key；不支持日期、flag、estimate、Tag 或任意 metadata。
8. 真实验证采用新的 S0–S6 主线，不再引入 P3 Tool Evidence、Tunnel generation receipt、六 Tool counter 或 P5 runtime。

## 2. Verified Repository State

### 2.1 基线和工作区

现场核验结果：

| 事实 | 结果 |
|---|---|
| repository | `GlassyWorld/Omnifocus-Agent-MCP` |
| `origin/main` | `b72ddfdfeb0624295a9c55068ab174ff8a7cddbb` |
| 远端默认分支 | `main`，GitHub API 返回同一 SHA |
| 设计分支 | `codex/create-project-skeleton-convergence-design` |
| 设计 worktree | `/private/tmp/omnifocus-mcp-create-project-skeleton-design` |
| 设计 worktree 基线 | `b72ddfdfeb0624295a9c55068ab174ff8a7cddbb` |

已核验的保护 refs：

| ref | commit |
|---|---|
| `archive/tree-v5-phase3` | `632612804bc381d5146f79bc947cb4aa1f11f018` |
| `archive/project-r` | `12c65c668f4362519092e3c2631f7da95126edab` |
| `archive/project-p2-prep` | `21aea126810833b31f0e0e519fab08212eeda675` |
| `archive/dependency-r` | `7493e5235ee805ad69543057962819439458e560` |
| `archive/project-p2-runtime-r2` | `38801a42e5dfb77e55ba6e292e498dfe9667b90b` |
| `archive/project-p3-prep` | `c425b00061cae276a727ef7c6c95a67d2175b0c2` |

`git fetch --prune origin` 在本沙箱不能写 `.git/FETCH_HEAD`，因此命令本身未成功；这不是基线漂移。基线由本地 `origin/main`、工作树 HEAD、GitHub API commit/ref 交叉核验。没有进行 merge、rebase 或自动适配。

生产 checkout 中原有的未跟踪 `docs/integration/OMNIFOCUS_TASK_ANALYSIS_GUIDE.md` 未被触碰；设计 worktree 从 `origin/main` 独立建立。

### 2.2 当前生产 Tool surface

`personal-production` 当前只有：

- Read：`get_task`、`get_project`、`get_completed_since`、`get_lean_snapshot`、`search_tags`
- Mutation：`create_task`
- Resources：无
- Prompts：无

`src/server.ts` 解析 profile、构造 `McpServer`、注入 instructions 并调用注册函数；`src/serverRegistration.ts` 的 registry 只把上述六个 Tool 路由到 `personal-production`。`registerResourcesForProfile` 只为 `upstream-full` 注册 resources。

### 2.3 生产 Tree 事实

`git diff --name-status origin/main..archive/tree-v5-phase3` 显示 Tree 代码只存在于 archive 线，生产 `origin/main` 没有 Tree schema、Tree service、Tree Ledger 或 Tree registration 残留。因此本阶段的明确结论是：

> **No production Tree cleanup required**

不能为了产生“清理成果”而虚构生产重构。

## 3. Current `create_task` Architecture

### 3.1 现场确认的调用链

| 层 | 文件/类型或函数 | 职责 | 生产可达 | 安全边界 | Skeleton 复用 |
|---|---|---|---|---|---|
| server | `src/server.ts` | 解析 profile、构造 MCP server、注入 instructions、连接 stdio | 是 | profile 隔离、无真实写入自动开启 | 保持不变 |
| registration | `src/serverRegistration.ts` | registry、profile allowlist、Tool input/output schema 注册 | 是 | production surface | S6 增加独立注册项 |
| instructions | `src/serverInstructions.ts` | 引导 AI 先读、精确 ID、单 Task、显式授权 | 是 | 不是强制安全边界 | S6 新增 Skeleton 指引 |
| Tool adapter | `src/tools/definitions/createTask.ts` | strict schema、effective key、gates、服务选择、privacy-safe audit、MCP response | 是 | 请求级授权、gate、不得 fallback | 新 Tool 独立 adapter |
| schema/canonicalizer | `src/domain/taskCreation/createParentTaskSchemas.ts`、`createTaskTagSchemas.ts`、`createTaskSchemas.ts`、对应 canonicalizer | 解析 V4、规范化、payload fingerprint | 是 | strict public contract、canonical identity | 复用原则，不直接共享 public schema |
| destination | `src/domain/taskCreation/projectDestination.ts`、parent destination/facts reader | exact Project/ordinary Action Group 验证、active/ancestor/parent 关系 | 是 | 无模糊名、无 fallback、fresh read | 复用语义；Folder 需新 adapter |
| service | `src/domain/taskCreation/createTaskService.ts`、`createParentTaskService.ts`、`createTaggedTaskService.ts` | 单 Task 编排、preflight、写入、readback、验证、replay | 是 | 单对象、partial/unknown 语义 | 不复用为 Skeleton 编排器 |
| ledger/lock | `src/domain/taskCreation/createTaskLedger.ts` | key/payload hash、reserve、状态迁移、checksum、atomic file、shared global lock | 是 | idempotency、tombstone、并发互斥 | 复用稳定原子/锁 primitive |
| JXA boundary | `src/tools/primitives/createInboxTask.ts`、`createTaskInProject.ts`、`createTaskUnderParent.ts` | SafeJxaExecutor、严格 primitive result、无 shell fallback | 是 | 写入边界 | 复用底层模式；新增 Project primitive |
| readback | `src/tools/primitives/getTask.ts`、`readCreatedTaskForVerification.ts`、parent facts reader | canonical object readback | 是 | write 后必须 exact read | 复用 mapper/readback 模式 |
| verifier | `src/domain/taskCreation/createTaskVerifier.ts` 及 parent verifier | name/note/kind/Project/parent/flag/date/estimate 精确核验 | 是 | placement correctness | 复用断言风格；Skeleton 新 verifier |
| audit/response | `createTask.ts` audit sink、`CreateTaskOperationError` | privacy-safe hash audit、`mayHaveWritten`/`retrySafe` response | 是 | 不暴露 payload/secret | 复用语义，不复用旧 Canary evidence |

### 3.2 当前能力矩阵

| 能力 | 当前支持 | 入口字段 | Feature gate | 验证方式 | Ledger 语义 |
|---|---|---|---|---|---|
| Inbox 创建 | 是 | `destination.kind = inbox` | global create gate | primitive result + exact Task readback | 单 key、单 Task 状态 |
| 既有 Project placement | 是 | `destination.projectId` | global + project gate | canonical Project fresh read、top-level placement verifier | 单 key、单 Task 状态 |
| 既有 Action Group placement | 是 | `destination.parentTaskId` | global + parent gate | fresh parent facts、ordinary Action Group、exact parent readback | 单 key、单 Task 状态 |
| Tag assignment | 是 | `tagIds`（既有 Active Tag canonical IDs） | global + tag gate | fresh search/ancestor/mutual exclusion + readback | 单 key、单 Task 状态 |
| Tree 创建 | 否 | 无 Tree 字段 | 无 | 不适用 | 不适用 |
| Project 创建 | 否 | 无字段 | 无 | 不适用 | 不适用 |

生产 public schema 是 strict V4：必填 `name`、`destination`、UUID `idempotencyKey`；只接受一个 Task 的目的地联合体。不存在 `tree`、`nodes`、`parentNodeId`、任意拓扑或 Project 创建字段。`create_task` 仍严格是单 Task Tool。

### 3.3 安全不变量

当前 V4 机制必须保留：strict schema、canonical IDs、no fuzzy/no fallback、global mutation gate、Project/Parent/Tag placement gates、request-scoped authorization、idempotency Ledger、tombstone、shared mutation lock、exact readback、placement verifier、`mayHaveWritten`/`retrySafe`、privacy-safe audit。

## 4. `create_task` Boundary Cleanup

### 4.1 永久保留

| 机制 | 保留原因 | Skeleton 是否直接复用 | 是否需共享抽象 |
|---|---|---|---|
| strict schema | 防止未授权能力通过额外字段进入 | 否，独立 schema | 是，保持 strict 约定 |
| canonical IDs | 名称和路径不具备唯一、稳定写入语义 | 是 | 是 |
| no fuzzy/no fallback | 防止写入错误 Project/Folder | 是 | 是 |
| global mutation gate | kill switch 与生产防护 | 是，共享全局 gate | 是 |
| Project placement gate | 防止未经批准的既有 Project 写入 | create_task 保留；Skeleton 有独立 gate | 可共享 gate 读取模式 |
| Parent placement gate | 防止误把 leaf/Project root 当 parent | create_task 保留；Skeleton 内部允许固定 Project Root→Group 路径 | 不扩大 public parent 语义 |
| Tag gate | 既有 Tag 赋值需要独立控制 | create_task 保留 | Skeleton 首版不开放 Tag |
| request-scoped authorization | 每个用户意图都需明确授权 | 是，一次授权覆盖一个 Skeleton operation | 是 |
| idempotency Ledger | 防止重复写入、支持安全 replay/recovery | 是，换 operation record | 是 |
| tombstone | 记录已写入对象及 replay window | 是 | 是 |
| shared mutation lock | 防止 mutation 交错 | 是，共享现有 lock | 是 |
| exact readback | 写入成功不能等同于字段正确 | 是 | 是 |
| placement verification | 证明对象落在精确位置 | 是 | 是 |
| `mayHaveWritten`/`retrySafe` | 不确定结果时避免盲目重试 | 是 | 是 |
| privacy-safe audit | 可审计但不泄露内容/ID | 是 | 是 |

### 4.2 从 `create_task` 排除

以下内容不能加入生产 `create_task`：Tree 字段、Project 创建字段、批量节点输入、任意拓扑、节点级 public recovery 控制、Canary permit、Tunnel generation receipt、六 Tool 调用 counter、P3/P5 特有状态。`create_task` public Schema 不扩展，仍只处理一个 Task。

### 4.3 是否需要预先内部重构

现场代码已经把 destination resolution、Ledger、lock、readback、verifier 和 audit 分成可读模块；没有证据表明存在必须在 Skeleton 前完成的重复 wrapper 或不可达生产 helper。Tree-only wrapper 不在生产 main。

建议：

- **必须修改：** S0 不修改任何 runtime；S6 只新增独立 Tool registration/instructions。
- **建议修改：** 实施期间若测试证明 `CreateTaskLedger` 的 atomic file/lock 可抽取，做最小、带测试的 utility 提取；否则直接在 Skeleton Ledger 中复用同一低层模式。
- **无需修改：** 当前 `create_task` runtime、public schema、JXA primitive 和 V4 verifier 不需预先重构。
- **禁止加入：** “统一所有 mutation”的万能框架、Tree schema 合并、P3/P5 evidence runtime。

## 5. Tree Experiment Asset Assessment

### 5.1 实验规模和位置

实验均存在于 archive refs，不在生产 main：

| ref | 相对 origin/main 的变化 | 主要内容 |
|---|---:|---|
| `archive/tree-v5-phase3` | 68 files, +11,388/-447 | Tree schema/validator、`createTaskTreeService`、Tree Ledger、namespace/claim、node state、readback/recovery、Tree primitive、专用注册/测试 |
| `archive/project-r` | 105 files, +14,729/-451 | Project facts/reader、Project preflight/read contract、Tree canary guard/permit/artifact |
| `archive/project-p2-prep` | 126 files, +16,798/-451 | Project binding、topology verifier、recovery、permit/runbook |
| `archive/project-p2-runtime-r2` | 150 files, +19,591/-442 | P2 runtime/server/storage、Project TreeService factory、启动授权/smoke |
| `archive/project-p3-prep` | 185 files, +22,092/-441 | P3 runtime/server/config、sibling-order verifier、binding/permit/recovery |

历史归档状态为 `PAUSE_AND_ARCHIVE`。P3 在真实 Project 读取前停止，未写入；后续不得把历史 canary 材料视为当前生产事实。

### 5.2 分类

| 资产 | 分类 | 决策 |
|---|---|---|
| canonical identity、exact read/no fallback | `REUSE_SEMANTICS` | 作为 Skeleton 的安全不变量 |
| Folder/Project eligibility facts | `REUSE_SEMANTICS` | 重新设计窄 Folder adapter |
| node pending/written/verified/uncertain 的思想 | `REUSE_SEMANTICS` | 缩减为固定 slot 状态 |
| exact placement/final structure verifier 思路 | `REUSE_SEMANTICS` | 重写固定 Skeleton verifier |
| SafeJxaExecutor、严格 primitive result、Task mapper/readback | `REUSE_CODE_WITH_REFACTOR` | 复用稳定低层代码或抽取最小 helper |
| `CreateTaskLedger` checksum/atomic file/shared lock | `REUSE_CODE_WITH_REFACTOR` | 复用低层语义，不照搬 Tree Ledger |
| Tree validator、TreeService、Tree namespace/claim | `REIMPLEMENT_SMALLER` / `DO_NOT_IMPLEMENT` | 固定 schema/orchestrator 重写；不恢复任意树 |
| Project TreeService、P2/P3 runtime/server | `EXPERIMENT_ONLY` | 只作历史证据，不复制到生产 |
| artifact/config/binding/permit、专用 canary server | `EXPERIMENT_ONLY` | S5 不采用其 evidence gate |
| sibling order verifier | `REIMPLEMENT_SMALLER` | 仅作为功能正确性检查，非安全门禁 |
| receipt hash chain、HMAC input fingerprint、Tunnel generation receipt、六 Tool counter | `DO_NOT_IMPLEMENT` | 低价值且不属于本产品安全边界 |
| P5 runtime、Phase 6-P、完整 5×5 Action 初始化 | `DO_NOT_IMPLEMENT` | 与冻结产品范围冲突 |

不得删除 archive refs、修改实验历史或从 archive 直接复制 runtime。

## 6. Product Scope

首版用户目标：AI 先分析项目需求，只提出必要的 1–5 个 Action Groups，每组一个真实、明确、可执行的 starter Action；用户确认完整骨架后，一次授权创建；随后细化继续调用当前 `create_task`。

固定拓扑：

```text
Project
├── Action Group 1
│   └── starter Action
├── ...
└── Action Group 5
    └── starter Action
```

禁止空 Group、占位 Action、Group 嵌套、Project 顶层普通 Action、任意 `parentNodeId` 图、跨 Project 节点、创建后自动 move/reparent、一次生成完整 25 个 Actions。5 是硬上限，不是填满目标；不能给出有意义 starter 的 Group 不得创建。

## 7. Public Tool Contract

### 7.1 输入 schema 草案

```ts
const createProjectSkeletonInput = z.object({
  name: z.string().trim().min(1).max(500),
  destination: z.object({
    kind: z.literal("folder"),
    folderId: canonicalIdSchema,
  }).strict(),
  projectType: z.enum(["parallel", "sequential"]),
  groups: z.array(z.object({
    name: z.string().trim().min(1).max(500),
    starterAction: z.object({
      name: z.string().trim().min(1).max(500),
      note: z.string().max(20_000).optional(),
    }).strict(),
  }).strict()).min(1).max(5),
  idempotencyKey: z.string().uuid(),
}).strict();
```

Domain validation additionally rejects duplicate Group names, whitespace-only/obvious placeholder names, starter name equal to its Group name when that is non-actionable, and any topology outside the fixed shape. “Meaningful”不能只由硬编码中文词表决定：结构性拒绝由 server-side domain 完成，语言/业务语义由 AI Instructions 和用户确认完成；不以启发式冒充绝对安全证明。

首版不加入 Project note、Project tags、starter tags、defer/due date、flag、estimated minutes、autodone 或其他 metadata。保留 `starterAction.note` 是因为现有单 Task 已有 note 能力，且 starter 可能需要一句可执行上下文；它不改变拓扑和目标位置。

### 7.2 输出 schema 草案

成功时返回：

```ts
{
  success: true,
  operation: { idempotencyKey, replayed: boolean },
  project: {
    id: string, name: string, folderId: string,
    projectType: "parallel" | "sequential", verified: true
  },
  groups: Array<{
    index: number, id: string, name: string, verified: true,
    starterAction: { id: string, name: string, verified: true }
  }>,
  partial: false,
  mayHaveWritten: false,
  retrySafe: true,
}
```

失败或部分完成时返回稳定 error code、`mayHaveWritten`、`retrySafe`、已确认的 operation progress 和仅限 verified 对象的 canonical IDs。未知结果不得返回未经确认的 ID 为成功对象。结构化响应返回 Project/Group/starter canonical ID，是后续 `create_task(destination.kind = parent)` 使用 Group ID 的必要条件；原始 ID 不写入普通日志和 audit，audit 只保留 hash、状态和时间。

### 7.3 A/B 方案选择

| 维度 | A. 扩展 `create_task` | B. 新增 `create_project_skeleton` |
|---|---|---|
| Schema | 将单 Task schema 变成多拓扑联合体 | 固定、窄、易拒绝未知字段 |
| 授权 | 一个 Task 与多对象初始化混在一起 | 明确一次 Skeleton 授权 |
| 失败 | 既有单对象语义被污染 | 独立 partial/uncertain 语义 |
| Ledger | 单 key 需兼容 Project+多 Task | operation + 固定 slots |
| 测试 | 组合爆炸、回归面大 | 专用矩阵、V4 回归不变 |
| 兼容 | 改变既有客户端语义 | 新能力向后兼容 |
| AI 选择 | 容易误用为普通单 Task | Tool 意图更准确 |
| 长期维护 | 边界持续膨胀 | 编排独立、低耦合 |

选择 B。

## 8. Domain Model

内部只允许固定的 operation definition：Project slot、Group slots `0..n-1`、starter slots `0..n-1`。没有通用 node ID、parent graph、namespace、claim 或递归 child collection。

输入 canonicalization 顺序：trim 名称 → 校验 UUID/canonical IDs → 校验 Group 数量和唯一性 → 计算语义 payload fingerprint。Project type 必须显式输入，不推断默认值。对象容量在 domain 中固定为 `1 + groups + groups <= 11`，5 只是容量上限，不应让 AI 为填满上限增加 Group。

## 9. Project Creation Semantics

Project 创建是本阶段唯一真正新增的写入能力，必须与 Folder identity 分开验证：

1. 读取并解析请求给出的 canonical Folder ID；Folder 不存在、非 Folder、inactive/on hold、或祖先 dropped 时拒绝。
2. 在该 Folder 内做 exact Project name conflict 检查；同名是冲突，不是幂等命中。
3. 使用 canonical Folder ID 创建，不按 Folder 名称/path 模糊查找，不回退顶层，不按 Project 名称认领既有对象。
4. 保存 operation-scoped creation receipt（至少 Project canonical ID、payload hash、阶段状态），立即 exact readback 验证名称、类型、status、Folder identity。
5. Project 成功而后续 Group/starter 失败时保留 partial 状态，不删除、不盲目从头重试；相同 key 只能进入恢复/验证路径。

现有 upstream `addProject` 不能直接复用：它使用 name/path lookup、root fallback、shell AppleScript，并带有自动 Tag/日期等超出首版边界的能力。Skeleton 必须新建 canonical-ID、严格结果的 Project primitive。

## 10. Ledger and Idempotency

选择 **单一 Skeleton operation Ledger**，而不是逐节点直接复用 `create_task` Ledger，也不恢复精简 Tree Ledger 的 namespace/任意 topology 字段。一个记录包含：key hash、payload hash、创建时间、目标 Folder hash、Project ID（若已知）、固定 slot 状态和最终结果。

状态集合：

```text
operation: reserved | running | partial | verified | failed | uncertain
slot: pending | written | verified | failed | uncertain
```

写入顺序为：reserve → Project written/verified → Group[i] written/verified → starter[i] written/verified → final verified。每次状态变更均使用 checksum、atomic temp+rename 和私有权限；可复用 `CreateTaskLedger` 的低层实现或抽取最小共享 utility。

幂等规则：

- 同 key、同语义 payload：已 verified 时只 exact readback replay；partial/uncertain 时只进入有证据的恢复/验证流程。
- 同 key、不同 payload：立即 `idempotency_conflict`。
- pre-write failure 可按 Ledger 标记 `retrySafe`；任何可能写入但未验证的状态都不得盲目重试。
- 不承诺数据库式原子事务；一次用户授权包含多个顺序写入，可能部分完成。

这同时覆盖 Project 重复风险、节点重复风险、partial recovery 和审计可读性，并保持 V4 的 tombstone/no-blind-retry 语义。

## 11. Locking and Concurrency

Skeleton 必须与 `create_task` 共享当前 global mutation lock。锁范围覆盖一次完整 Skeleton operation（preflight 后的 Project、所有 Group/starter、最终 readback），而不是每个节点短暂释放；这样可以防止 Skeleton 与 create_task 写入交错，也防止两个 Skeleton 并发。

锁在 `finally` 释放；进程崩溃时由 Ledger 留下 running/uncertain 记录，下一次只能恢复或报告，不能凭 stale lock 推断没有写入。继续使用现有 stale lock 恢复规则，不引入分布式锁或新的 Project 锁系统。若未来需要 Project 级锁，必须由现场并发证据驱动，非 S0 目标。

## 12. Verification and Recovery

### 12.1 节点级验证

每次创建后立即 exact readback：类型为 Project/Action Group/Action，名称精确匹配，canonical parent 正确，Project/Folder 正确，Project type/status 正确；没有 name/path fallback。

### 12.2 最终结构验证

最终 verifier 确认：Project 在目标 Folder；Group 数量和名称集合与输入一致；顺序若被 OmniFocus 保留则验证，否则明确只作为功能证据而非安全门禁；每个 Group 恰好一个指定 starter；没有额外创建节点。sibling order 不是安全边界，错误顺序是 verifier/test 证据，不升级为 P3-style hard gate。

### 12.3 结果分层

安全边界是 strict schema、canonical identity、gate、lock、Ledger 和 exact readback；功能正确性是节点/最终 verifier；测试证据来自 fake/local E2E；用户人工确认用于真实 Canary 的结构确认。当前 Tunnel generation 下 `get_project` 次数、其他 read Tool 必须为 0、六 Tool receipt、客户端 retry 取证均不再是生产硬门禁。

## 13. Security Boundaries

最小 gates：现有 global create gate、新增 `create_project_skeleton` kill switch、新增 Project creation kill switch。建议一个结构化 capability config 表达 `enabled`、`maxGroups=5`、`maxObjects=11`、允许的 Project type；仍保留独立 kill switch 语义。Folder allowlist 如需要只能叠加在 canonical Folder facts 之上，不能替代 canonical identity。

Instructions 只做 AI 行为引导：先分析需求、提出必要 1–5 Groups、每组一个真实 starter、向用户展示骨架、明确授权后调用、成功后停止自动扩展、partial 先报告。Instructions 不是安全边界；Schema 和 server-side domain validation 才是边界。

## 14. File-Level Implementation Plan

以下是后续实施计划，S0 不修改这些 runtime 文件：

| 文件 | 动作 | 职责 | 生产可达 | 复用来源 |
|---|---|---|---|---|
| `src/tools/definitions/createProjectSkeleton.ts` | 新建 | strict input/output、gate、service adapter、audit/response | S6 | create_task adapter 语义 |
| `src/domain/projectSkeleton/createProjectSkeletonSchemas.ts` | 新建 | 固定输入/输出 schema | S6 | V4 strict schema 约定 |
| `src/domain/projectSkeleton/createProjectSkeletonCanonicalizer.ts` | 新建 | trim、唯一性、fingerprint | S6 | V4 canonicalizer 语义 |
| `src/domain/projectSkeleton/createProjectSkeletonService.ts` | 新建 | Project→Group→starter 顺序编排 | S6 | 新写；不复制 TreeService |
| `src/domain/projectSkeleton/createProjectSkeletonLedger.ts` | 新建或最小抽取 | operation/slot 状态、checksum、replay | S6 | `CreateTaskLedger` 低层模式 |
| `src/domain/projectSkeleton/projectSkeletonVerifier.ts` | 新建 | 节点级及最终固定结构验证 | S6 | V4 verifier 断言风格 |
| `src/domain/projectSkeleton/*Errors.ts` | 新建 | partial/uncertain/domain error codes | S6 | `CreateTaskOperationError` 语义 |
| `src/domain/folder/folderFactsAdapter.ts` | 新建 | canonical Folder facts/eligibility | S6 | existing facts/read adapter 语义 |
| `src/tools/primitives/createProjectInFolder.ts` | 新建 | SafeJxaExecutor + strict Project result | S6 | SafeJxaExecutor 模式 |
| `src/tools/primitives/createTaskGroupInProject.ts` | 新建 | 仅 Skeleton 内部创建 Group | S6 | `createTaskUnderParent` 低层模式 |
| `src/tools/primitives/createStarterActionUnderGroup.ts` | 新建或内部复用 | 创建 starter Action | S6 | `createTaskUnderParent` |
| `src/tools/primitives/readProjectSkeletonForVerification.ts` | 新建 | 固定结构 readback | S6 | `getTask`/Project reader |
| `src/config/createProjectSkeletonFeatureFlag.ts` | 新建 | Skeleton kill switch/capability config | S6 | existing feature flags |
| `src/serverRegistration.ts` | 修改 | S6 注册新 Tool | S6 | 当前 profile registry |
| `src/serverInstructions.ts` | 修改 | S6 交互指引 | S6 | production instructions |
| `src/**/__tests__/*` | 新建/扩展 | fake schema/domain/ledger/verifier/concurrency/contract tests | S1–S6 | 现有 test harness |
| `docs/design/*`、`docs/runbooks/*` | 新建 | acceptance、Canary、恢复文档 | S0/S6 | 本报告与 V4 文档 |

保持不变：`src/tools/definitions/createTask.ts`、`src/domain/taskCreation/**`、当前 JXA primitive、现有生产注册项。不得从 archive 直接复制专用 server、permit、binding、artifact 或 Canary harness。

## 15. Test Plan

### 15.1 Schema

拒绝 0/6 Groups、空 Group 名称、空 starter 名称、重复 Group 名称、未知字段、多个 starter、`parentNodeId`/Tree 字段、日期/tag/flag/estimate/autodone 字段、无效 Folder ID、缺失 projectType、缺失/非 UUID idempotencyKey。验证 strict `additionalProperties=false`。

### 15.2 Domain 和 primitive

覆盖 canonical Folder 解析、Folder 不存在、类型错误、inactive/dropped ancestor、Project type、name trim/冲突、最大 11 对象、固定拓扑、空/明显 placeholder Group、无 fallback。Fake primitive 测试 SafeJxaExecutor payload、严格结果解析、Project Folder readback 和禁止自动 Tag。

### 15.3 Idempotency 与恢复

覆盖首次成功、同 key 同 payload replay、同 key 不同 payload conflict、Project/Group/starter 各阶段 timeout、部分成功恢复、uncertain write、tombstone、不得从头重复创建。恢复必须根据 operation Ledger 和 exact readback 决定，不按名称认领。

### 15.4 并发与 verifier

覆盖 Skeleton vs Skeleton、Skeleton vs create_task、正常/异常锁释放、进程异常退出/stale lock；verifier 覆盖正确结构、错误 Folder、缺失/额外 Group、错误 parent、错误顺序、缺失/额外 starter、同名干扰节点。

### 15.5 Registration contract

实施完成后确认 production surface 恰为五个 Read Tools、`create_task`、`create_project_skeleton`，Resources/Prompts 仍 absent。S0 不修改 registration，只写契约测试计划。

## 16. Canary and Rollout Plan

不延续 P2/P3 编号惯性：

| 阶段 | 范围 | 证据/门槛 |
|---|---|---|
| S0 | 本设计冻结 | 本报告、静态核验、无 runtime 变更 |
| S1 | Project primitive、Folder facts、fake tests | strict result、canonical Folder、无 fallback |
| S2 | 1 Project + 1 Group + 1 starter，本地 fake E2E | Ledger/readback/recovery 基线 |
| S3 | 2 Groups × 1 starter，本地 E2E | 固定拓扑、顺序与 partial 证据 |
| S4 | 1–5 Groups 容量、recovery、并发 | max 11、无重复、锁释放 |
| S5 | 独立真实 Canary | 单独用户授权、专用空/明确 Folder、一次 mutation、精确 readback、Ledger/audit 检查、用户人工确认、无自动 retry |
| S6 | production registration 与文档发布 | 新 Tool surface、kill switch、回滚/恢复说明 |

S5 必须在获明确授权后实时核验生产状态；不连接 Tunnel、不读 Keychain、不采用六 Tool counter、Tunnel-generation receipt、HMAC fingerprint 或 receipt hash chain。部分完成先报告并按 Ledger 恢复；不得盲目重试。可在 S5 失败时恢复 V4 或保持新 gate 关闭，正式启用需用户确认。

## 17. Retention / Reuse / Reimplementation Map

| 资产 | 当前所在 | 决策 | 原因 | 实施阶段 |
|---|---|---|---|---|
| V4 `create_task` | `origin/main` | KEEP | 单 Task 生产能力和安全不变量 | 全程 |
| create_task Tree 字段 | archive | DO_NOT_MERGE | 破坏单 Task 边界 | 永不实现 |
| Tree validator/TreeService | archive | ARCHIVE / REIMPLEMENT_SMALLER | 任意拓扑过度复杂 | S2–S4 只重写固定校验 |
| Tree Ledger | archive | ARCHIVE / REUSE_SEMANTICS | namespace/claim 不需要；slot 状态有参考价值 | S1–S4 |
| P2/P3 runtime、registration | archive | ARCHIVE | 专用实验运行时，未生产可达 | 永不复制 |
| sibling verifier | archive | REIMPLEMENT_SMALLER | 仅功能证据，不是安全门禁 | S3–S4 |
| receipt/counter/generation evidence | 未实现/历史设计 | DO_NOT_IMPLEMENT | 低价值、无法证明 mutation 交付 | 永不实现 |
| Project creation primitive | 待设计 | NEW | Skeleton 必需 | S1 |
| fixed Skeleton verifier | 待设计 | NEW/ADAPT | 固定 Project/Group/starter 结构 | S2–S4 |

## 18. Risks

| 风险 | 缓解 |
|---|---|
| Project 创建成功、后续节点失败 | operation Ledger、partial response、exact readback、停止盲重试 |
| Folder canonical ID stale | 写前 fresh facts、active/ancestor 检查、无 fallback |
| 同名 Project 干扰 | exact target-folder conflict；同名不视为幂等 |
| starter 语义空泛 | 结构校验 + AI instructions + 用户确认；不声称语言启发式是绝对安全门禁 |
| 并发交错 | 复用 shared global mutation lock |
| 旧 Tree 复杂度回流 | 独立 service、固定 slots、明确 DO_NOT_IMPLEMENT 清单 |
| 输出泄露隐私 | canonical IDs 仅 structured response；audit/log hash-only |
| OmniFocus API/JXA 行为差异 | S1 fake primitive、S2–S4 local E2E、每节点和最终 readback |

## 19. Open Decisions

以下最多五项需要在进入 S1 前由用户确认；其余采用本报告默认值：

1. v1 是否保留 `starterAction.note`？默认：保留，Project note 不保留。
2. Folder 是否需要额外 allowlist？默认：只要求 canonical ID + fresh eligible facts；若生产策略要求，再增加显式 allowlist。
3. 成功输出是否返回 Project、Group、starter canonical IDs？默认：返回 verified IDs，audit 不记录原值。
4. Project + 所有 Group/starter 是否视为一次用户操作？默认：是，一次明确授权、顺序写入、允许 partial。
5. `parallel`/`sequential` 是否必须显式输入？默认：必须显式输入，不推断。

## 20. Final Recommendation

实施顺序应是 S1→S4 的 fake/local evidence，之后才申请一次独立 S5 真实 Canary，最后 S6 注册和发布。S0 不修改 `create_task`，不修改 Schema，不实现 Project primitive，不恢复任何 P3/P5 runtime。

最终生产最小 Tool surface：

```text
get_task
get_project
get_completed_since
get_lean_snapshot
search_tags
create_task
create_project_skeleton
```

Resources 和 Prompts 保持 absent。后续普通 Action 扩展一律回到现有 `create_task`；Skeleton 不是通用 Tree engine，也不是完整项目拆解器。

### S0 安全确认

- `src/**` 未修改
- `package.json`、`package-lock.json` 未修改
- 未部署
- 未连接 Tunnel
- 未读取 Keychain
- 未访问 OmniFocus
- 未执行 `osascript`/JXA
- 未执行真实 MCP 调用
- 未创建 Project 或 Task
- 未 push
- 未恢复 P3/P5

本 checkpoint 只包含本设计文档及其本地 git commit。
