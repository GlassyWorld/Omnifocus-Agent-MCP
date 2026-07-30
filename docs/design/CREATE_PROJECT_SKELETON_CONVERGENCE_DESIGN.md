# CREATE_PROJECT_SKELETON-S0：create_task 边界清理与最小项目骨架设计

> 历史设计记录：S0–S5A 的设计与冻结判断保留不改写。S5B Connector/Tunnel Canary 与 S5C production enablement 已完成；当前状态与实际 gate 以 [`docs/PROJECT_STATUS.md`](../PROJECT_STATUS.md) 和注册测试为准。本文中的“gate 默认关闭”“尚未实现”等是对应设计阶段事实，不代表当前 production 状态。

状态：`CREATE_PROJECT_SKELETON_DESIGN_REVISION_COMPLETE`

Revision: `S0-R2 IMPLEMENTATION CONTRACT FINAL`

Implementation readiness: `READY FOR S1`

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
7. 首版只支持名称、Folder canonical ID、显式 Project type、Group/starter 名称和 idempotency key；不支持 note、日期、flag、estimate、Tag 或任意 metadata。
8. 真实验证采用 S0→S0-R1→S0-R2→S1→S2→S3→S4→S5A→S5B→S6；不再引入 P3 Tool Evidence、Tunnel generation receipt、六 Tool counter 或 P5 runtime。
9. S0-R2 已经冻结 Group 形成顺序、锁内最终 preflight、production candidate/Canary/publish 阶段边界，以及真实 Connector Canary 的人工与自动化职责。
10. 本修订已关闭进入 S1 前的实施合同问题；尚未授权任何 runtime 实现。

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
| registration | `src/serverRegistration.ts` | registry、profile allowlist、Tool input/output schema 注册 | 是 | production surface | S5A 注册独立 Tool，gate 默认关闭 |
| instructions | `src/serverInstructions.ts` | 引导 AI 先读、精确 ID、单 Task、显式授权 | 是 | 不是强制安全边界 | S5A 新增 Skeleton 指引 |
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
| Project placement gate | 防止未经批准的既有 Project 写入 | create_task 保留；Skeleton 由独立 Skeleton gate 保护 | 可共享 gate 读取模式 |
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

- **必须修改：** S0/S0-R1/S0-R2 不修改任何 runtime；S5A 才新增独立 Tool registration/instructions 和默认关闭的 Skeleton gate。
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
| artifact/config/binding/permit、专用 canary server | `EXPERIMENT_ONLY` | S5A/S5B 不采用其 evidence gate，也不新建独立 Canary server |
| sibling order verifier | `REIMPLEMENT_SMALLER` | 仅作为功能正确性检查，非安全门禁 |
| receipt hash chain、HMAC input fingerprint、Tunnel generation receipt、六 Tool counter | `DO_NOT_IMPLEMENT` | 低价值且不属于本产品安全边界 |
| P5 runtime、Phase 6-P、完整 5×5 Action 初始化 | `DO_NOT_IMPLEMENT` | 与冻结产品范围冲突 |

不得删除 archive refs、修改实验历史或从 archive 直接复制 runtime。

## 6. Product Scope

首版用户目标：AI 先分析项目需求，只提出必要的 1–5 个 Action Groups，每组一个 starter Action；用户确认完整骨架后，一次授权创建；随后细化继续调用当前 `create_task`。starter 是否具体、可执行以及 Group 是否必要属于 Instructions 和用户确认职责，不是 identity 或 placement 安全边界。

固定拓扑：

```text
Project
├── Action Group 1
│   └── starter Action
├── ...
└── Action Group 5
    └── starter Action
```

禁止空 Group、Group 嵌套、Project 顶层普通 Action、任意 `parentNodeId` 图、跨 Project 节点、创建后自动 move/reparent、一次初始化多个 Actions 到同一 Group、一次生成完整 25 个 Actions。5 是硬上限，不是填满目标；内容质量由 AI Instructions 和用户确认把关。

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
    }).strict(),
  }).strict()).min(1).max(5),
  idempotencyKey: z.string().uuid(),
}).strict();
```

Schema/domain 只负责 trim 后非空、长度、Group 数量 1–5、请求内 Group 名称唯一、固定拓扑、canonical IDs、容量上限和未知字段拒绝。starter 是否具体、可执行、必要或属于占位内容，由 AI Instructions 和用户确认负责；不得用中英文占位词表或自然语言启发式充当安全边界。

首版不加入 Project note、starter note、Project tags、starter tags、defer/due date、flag、estimated minutes、autodone 或其他 metadata。

### 7.2 输出 schema 草案

成功响应：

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
  partial: false
}
```

失败或部分响应：

```ts
{
  success: false,
  code: string,
  message: string,
  mayHaveWritten: boolean,
  retrySafe: boolean,
  progress?: {
    project?: VerifiedObjectReference,
    groups?: Array<VerifiedGroupProgress>
  }
}
```

这是判别联合：成功响应不返回 `mayHaveWritten` 或 `retrySafe`；失败/partial 响应只返回 exact-readback verified 的 canonical IDs。未知 candidate ID 不得作为成功对象输出。结构化响应返回 Project/Group/starter canonical ID，是后续 `create_task(destination.kind = parent)` 使用 Group ID 的必要条件；原始 ID 不写入普通日志和 audit，audit 只保留 hash、状态和时间。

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

内部只允许固定的 operation definition：Project slot、Group slots `0..n-1`、starter slots `0..n-1`。没有通用 node ID、parent graph、namespace、claim 或递归 child collection。首版常量冻结为 `MAX_GROUPS = 5`、`MAX_OBJECTS = 11`、`ACTION_GROUP_TYPE = parallel`。

输入 canonicalization 顺序：trim 名称 → 校验 UUID/canonical IDs → 校验 Group 数量和唯一性 → 计算语义 payload fingerprint。Project type 必须显式输入，不推断默认值。对象容量在 domain 中固定为 `1 + groups + groups <= 11`，5 只是容量上限，不应让 AI 为填满上限增加 Group。所有 Skeleton-created Group 的执行类型固定为 `parallel`，不新增 `groupType` 字段，也不隐式继承 Project type。

## 9. Project Creation Semantics

Project 创建是 Skeleton 唯一真正新增的对象类型，必须与 Folder identity 分开验证。对于全新 operation，锁外可做只读初筛，但决定是否写入的最后一次 Folder eligibility 和 exact same-folder Project name conflict 检查必须在 shared global mutation lock 内完成：

1. strict schema parse、request canonicalization、payload fingerprint、Skeleton Ledger lookup 和 existing operation 处理先于同名检查。
2. 全新 operation 获取 shared global mutation lock；锁内重新读取 canonical Folder ID 的 fresh facts。Folder 不存在、非 Folder、inactive/on hold 或祖先 dropped 时拒绝。
3. 锁内重新检查该 Folder 的 canonicalized exact Project name conflict；任何可读取的 exact 同名 Project 均是全新 operation 冲突，不是幂等命中。
4. 锁内 preflight 通过后才 reserve Skeleton Ledger，再使用 canonical Folder ID 创建；不按 Folder 名称/path 模糊查找，不回退顶层，不按 Project 名称认领既有对象。
5. 保存 operation-scoped creation receipt（至少 Project canonical ID、payload hash、阶段状态），立即 exact readback 验证名称、类型、active status、Folder identity 和 Project type。
6. Project 成功而后续 Group/starter 失败时保留 partial/uncertain 状态，不删除、不盲目从头重试；相同 key 只能进入恢复/验证路径。

锁内 preflight 失败且尚未 reserve/write 时返回 `retrySafe = true`。已 verified 的同 key replay 不会进入新 operation 同名检查，因此不会被它自己创建的 Project 误拒绝。

现有 upstream `addProject` 不能直接复用：它使用 name/path lookup、root fallback、shell AppleScript，并带有自动 Tag/日期等超出首版边界的能力。Skeleton 必须新建 canonical-ID、严格结果的 Project primitive。

## 10. Ledger and Idempotency

选择 **单一 Skeleton operation Ledger**，而不是逐节点直接复用 `create_task` Ledger，也不恢复精简 Tree Ledger 的 namespace/任意 topology 字段。Skeleton Ledger 是本地恢复状态存储，在 0600 权限、checksum 和 atomic write 保护下保存恢复必需的原始 canonical IDs：Project ID、Group IDs、starter IDs、slot 状态、payload hash、operation 状态。普通日志和 privacy-safe audit 只保存 hash、状态、错误分类和时间，不保存原始 ID。

状态集合：

```text
operation: reserved | running | partial | verified | failed | uncertain
project/starter slot: pending | written | verified | failed | uncertain
group slot: pending | candidate_written | verified_as_group | failed | uncertain
```

幂等检查顺序冻结为：strict schema parse → request canonicalization 与 payload fingerprint → 查询 Skeleton Ledger → 判断 idempotency key。只有全新 operation 才继续：可选锁外只读初筛 → 获取 shared global mutation lock → 锁内 Folder fresh facts → 锁内 exact same-folder Project name conflict preflight → reserve Ledger → 开始写入。不得在 Ledger lookup 之前执行同名 Project conflict 检查，也不得依赖锁外旧 facts 决定写入。

新 operation 的写入顺序为：reserve → Project written → Project verified → Group[i] `candidate_written` → starter[i] written → starter[i] verified → Group[i] `verified_as_group` → 全部 Groups 完成 → initial finalization verified。Group 候选 Task 写入后只允许验证 canonical Task ID、名称、目标 Project 和 Project 顶层 placement；此时它仍可以是普通 Task。只有 starter 写入并验证后，重新 exact-readback 该候选 Task，确认其已成为 Action Group、ancestry 正确且 execution type 为 `parallel`，才能标记 `verified_as_group`。`Group written` 不等于 `Group verified`。

每次状态变更均使用 checksum、atomic temp+rename 和私有权限；可复用 `CreateTaskLedger` 的低层实现或抽取最小共享 utility。

幂等规则：

- 同 key、同语义 payload：已 verified 时只 exact readback replay；partial/uncertain 时只进入有证据的恢复/验证流程。
- 同 key、不同 payload：立即 `idempotency_conflict`。
- pre-write failure 可按 Ledger 标记 `retrySafe`；任何可能写入但未验证的状态都不得盲目重试。
- Ledger 中的 canonical IDs 是恢复和 verified replay 的 identity anchor；不得按名称重新认领对象。
- 不承诺数据库式原子事务；一次用户授权包含多个顺序写入，可能部分完成。

这同时覆盖 Project 重复风险、节点重复风险、partial recovery 和审计可读性，并保持 V4 的 tombstone/no-blind-retry 语义。

## 11. Locking and Concurrency

Skeleton 必须与 `create_task` 共享当前 global mutation lock。锁范围覆盖决定写入的最终 preflight、reserve、Project、所有 Group/starter 和 final verification，而不是每个节点短暂释放。锁外初筛不可代替锁内 fresh facts/conflict 检查；这样既防止 Skeleton 与 `create_task` 写入交错，也使两个不同 key 的同 Folder/同名 Skeleton 中只有第一个能通过锁内 preflight。

锁在 `finally` 释放；进程崩溃时由 Ledger 留下 running/uncertain 记录，下一次只能恢复或报告，不能凭 stale lock 推断没有写入。继续使用现有 stale lock 恢复规则，不引入分布式锁或新的 Project 锁系统。若未来需要 Project 级锁，必须由现场并发证据驱动，非 S0 目标。

## 12. Verification and Recovery

### 12.1 节点级验证

每次创建后立即 exact readback，不以 primitive 回显代替读回，也没有 name/path fallback。Project 验证 canonical ID、名称、Folder、type 和 active status。Group 候选 Task 初次读回只验证 canonical ID、名称、Project 和顶层 placement，不要求其已经是 Action Group。starter 创建后验证 canonical ID、名称和 parent canonical ID，然后重读 Group 候选 Task，确认其已成为 Action Group、仍属于目标 Project、ancestry 正确且 execution type 为 `parallel`。

### 12.2 Initial finalization verification

本次 Skeleton operation 结束时验证：Project 位于指定 Folder；所有声明的 Groups 已创建并为 `parallel` Action Groups；所有声明的 starter Actions 已创建；每个 starter 属于对应 Group；服务只 dispatch 固定 Skeleton definition 声明的 slots；Ledger 中不存在未声明 slot；initial finalization 的即时 readback 未观察到意外节点；即时结构符合固定 Skeleton definition。此时可以验证每个 Group 恰好包含本次指定的 starter，但不声称后端能绝对证明其他并发来源从未创建对象。

### 12.3 Verified replay verification

相同 idempotency key、相同 payload 的已完成 operation 再次调用时，只验证 Ledger 中的 Project canonical identity 仍可读取、Ledger 中的 Groups 仍属于该 Project、Ledger 中的 starters 仍属于对应 Group，以及关键类型和 ancestry 未被破坏。Replay 不创建第二套 Project、Group 或 starter。

Replay 必须允许 Group 后来增加其他 Actions、Project 后来增加其他合法内容，以及用户修改非 identity、非 ancestry 的普通 metadata。首次成功响应中的 `name` 为请求名称且已通过 exact readback；verified replay 中返回当前 exact-readback 名称并设 `operation.replayed = true`。后续改名不得触发旧名搜索、替代对象创建或自动失败；名称变化可作为非关键 metadata 变化返回或记录。Replay identity anchor 是 Ledger 中的 canonical ID 与 ancestry，不是名称。Skeleton Ledger 证明本 operation 创建过哪些对象，不拥有 Project 后续全部内容。

### 12.4 Order and result semantics

sibling order 不是安全边界；但错误顺序仍属于 operation verification failure，不能报告 success，并应返回 `mayHaveWritten = true`、`retrySafe = false`，或仅允许同 key 进入恢复/验证。若底层无法稳定保证顺序，必须在 S1–S3 fake/local evidence 后冻结为强验证或明确不承诺，不能保留未决表述。

### 12.5 结果分层

安全边界是 strict schema、canonical identity、gate、lock、Ledger 和 exact readback；功能正确性是节点/最终 verifier；初次 finalization 与 verified replay 是不同验证模式；测试证据来自 fake/local E2E；用户人工确认用于真实 Canary 的结构确认。当前 Tunnel generation 下 `get_project` 次数、其他 read Tool 必须为 0、六 Tool receipt、客户端 retry 取证均不再是生产硬门禁。

## 13. Security Boundaries

首版只保留两个 gate：现有 global mutation gate 和 `create_project_skeleton` gate。Project creation 不再设置独立 gate，因为该 Tool 必然包含 Project 创建。`MAX_GROUPS = 5`、`MAX_OBJECTS = 11`、`ACTION_GROUP_TYPE = parallel` 是 schema/domain 常量，不是复杂运行时配置。首版不实施 Folder allowlist、Project-level lock、parent-level lock、动态 Project type allowlist 或 Canary 专用 gate 组合；若未来生产政策需要 Folder allowlist，另行作为增量决定。

Instructions 只做 AI 行为引导：先分析需求、提出必要 1–5 Groups、每组一个真实 starter、向用户展示骨架、明确授权后调用、成功后停止自动扩展、partial 先报告。Instructions 不是安全边界；Schema 和 server-side domain validation 才是边界。

## 14. File-Level Implementation Plan

以下是后续实施计划，S0 不修改这些 runtime 文件：

| 文件 | 动作 | 职责 | 阶段/生产可达 | 复用来源 |
|---|---|---|---|---|
| `src/domain/folder/folderFacts.ts` | 新建 | canonical Folder facts 与 eligibility domain | S1，Skeleton 后续可达 | existing destination facts 语义 |
| `src/domain/folder/folderFactsAdapter.ts` | 新建 | canonical Folder exact lookup、状态与 ancestor 校验 | S1，Skeleton 后续可达 | existing facts/read adapter 语义 |
| `src/domain/folder/sameFolderProjectNameConflict.ts` | 新建或按仓库命名调整 | 指定 Folder 内 canonicalized exact Project name conflict | S1，Skeleton 后续锁内调用 | Project reader/mapper 语义 |
| `src/tools/primitives/createProjectInFolder.ts` | 新建 | SafeJxaExecutor + strict Project result | S1，Skeleton 后续可达 | SafeJxaExecutor 模式 |
| `src/tools/primitives/readCreatedProjectForVerification.ts` | 新建或复用既有 exact Project reader | canonical Project ID anchored readback | S1，Skeleton 后续可达 | `get_project` mapper/reader |
| `src/domain/projectSkeleton/projectCreationVerifier.ts` | 新建 | Project ID/name/Folder/type/active status 核验 | S1，Skeleton 后续可达 | V4 verifier 断言风格 |
| `src/domain/projectSkeleton/createProjectSkeletonSchemas.ts` | 新建 | 固定输入/输出 schema | S2–S4，S5A 注册 | V4 strict schema 约定 |
| `src/domain/projectSkeleton/createProjectSkeletonCanonicalizer.ts` | 新建 | trim、唯一性、fingerprint | S2–S4，S5A 注册 | V4 canonicalizer 语义 |
| `src/domain/projectSkeleton/createProjectSkeletonService.ts` | 新建 | 锁内 preflight；Project→candidate→starter→verified Group 编排 | S2–S4，S5A 注册 | 新写；不复制 TreeService |
| `src/domain/projectSkeleton/createProjectSkeletonLedger.ts` | 新建或最小抽取 | operation/固定 slot 状态、checksum、replay | S2–S4，S5A 注册 | `CreateTaskLedger` 低层模式 |
| `src/domain/projectSkeleton/projectSkeletonVerifier.ts` | 新建 | 节点级、initial finalization、verified replay | S2–S4，S5A 注册 | V4 verifier 断言风格 |
| `src/domain/projectSkeleton/*Errors.ts` | 新建 | partial/uncertain/domain error codes | S2–S4，S5A 注册 | `CreateTaskOperationError` 语义 |
| `src/tools/primitives/createTaskInProject.ts` | 优先复用 | 创建 Group 候选 Task；此时不宣称 Action Group verified | S2–S4 | 现有严格 Task primitive |
| `src/tools/primitives/createTaskUnderParent.ts` | 优先复用 | 在候选 Task 下创建 starter；不调用完整 createTaskService | S2–S4 | 现有严格 parent primitive |
| `src/tools/primitives/readProjectSkeletonForVerification.ts` | 新建 | 固定结构 readback | S2–S4 | `getTask`/Project reader |
| `src/tools/definitions/createProjectSkeleton.ts` | 新建 | strict input/output、gate、service adapter、audit/response | S5A，gate 默认关闭 | create_task adapter 语义 |
| `src/config/createProjectSkeletonFeatureFlag.ts` | 新建 | Skeleton kill switch | S5A，默认关闭 | existing feature flags |
| `src/serverRegistration.ts` | 修改 | 注册 `create_project_skeleton` 并验证最终 Tool surface | S5A | 当前 profile registry |
| `src/serverInstructions.ts` | 修改 | Skeleton 人机交互与 partial 指引 | S5A | production instructions |
| `src/**/__tests__/*` | 新建/扩展 | fake schema/domain/ledger/verifier/concurrency/contract tests | S1–S5A | 现有 test harness |
| `docs/PROJECT_STATUS.md`、README、ADR、runbook | 修改/新建 | production 状态、正式启用和发布文档 | S6 | 本报告与 V4 文档 |
| 正式启用配置 | 修改 | 根据 S5B 结果开启已注册能力 | S6 | S5A 默认关闭 gate |

除非现场测试证明严格结果存在不可解决的缺口，否则不新增 Group/starter 专用 primitive。SkeletonService 只复用 primitive、低层 mapper/readback 和自己的业务 Ledger/orchestration；不得调用完整 createTaskService，避免嵌套 Ledger、lock、audit 和 request orchestration。若需调整现有 primitive，必须保证 `create_task` 行为和 public contract 零变化。保持不变：`src/tools/definitions/createTask.ts`、`src/domain/taskCreation/**`、现有生产注册项。不得从 archive 直接复制专用 server、permit、binding、artifact 或 Canary harness。

## 15. Test Plan

### 15.1 Schema

拒绝 0/6 Groups、空 Group 名称、空 starter 名称、重复 Group 名称、未知字段、多个 starter、`parentNodeId`/Tree 字段、日期/tag/flag/estimate/autodone 字段、无效 Folder ID、缺失 projectType、缺失/非 UUID idempotencyKey。验证 strict `additionalProperties=false`。

### 15.2 Domain 和 primitive

覆盖 canonical Folder 解析、Folder 不存在、类型错误、inactive/dropped ancestor、Project type、name trim/冲突、最大 11 对象、固定拓扑、无 fallback、Project sequential + parallel Groups、Project parallel + parallel Groups、Group 被改为 sequential 时 verification failure。Fake primitive 测试 SafeJxaExecutor payload、严格结果解析、Project Folder readback 和禁止自动 Tag；不把自然语言质量判断作为 domain gate。

### 15.3 Idempotency 与恢复

覆盖首次成功、同 key 同 payload replay、同 key 不同 payload conflict、Project/Group/starter 各阶段 timeout、部分成功恢复、uncertain write、tombstone、不得从头重复创建。新增场景：Skeleton 创建成功 → 之后向 Group 添加第二个 Action → 相同 key replay → 识别原 Skeleton 已验证 → 不创建任何新对象 → 不因额外合法 Action 失败。用户后续重命名 Project/Group/starter 后，同 key replay 以 Ledger canonical IDs 和 ancestry 读回当前名称，不按旧名称搜索、不创建替代对象。恢复必须根据 operation Ledger 和 exact readback 决定，不按名称认领。

必须覆盖 Group 候选 Task 已写入但 starter 失败：Group slot 只能是 `candidate_written`/failed/uncertain，不能标记 `verified_as_group`；operation 进入 partial 或 uncertain；同 key 恢复从该 slot 继续并复用候选 canonical ID，不得创建第二个 Group 候选。

Replay 验证只检查 Ledger 中的 Project/Group/starter identity、类型和 ancestry，不要求 Project 等于初始快照；初次 finalization 才检查本 operation 的即时固定结构。

Primitive compatibility 测试验证现有 `createTaskInProject` 和 `createTaskUnderParent` 能否在不调用完整 `createTaskService` 的情况下安全复用。只有证明存在严格结果缺口时，后续阶段才提出最小 primitive 扩展。

### 15.4 并发与 verifier

覆盖 Skeleton vs Skeleton、Skeleton vs create_task、正常/异常锁释放、进程异常退出/stale lock；verifier 覆盖正确结构、错误 Folder、缺失/额外 Group、错误 parent、错误顺序、缺失/额外 starter、同名干扰节点。

必须覆盖两个不同 key 同时请求同 Folder、同 canonicalized Project name：两者锁外都可观察到不存在，但第一个取得 global lock 后完成锁内 fresh preflight 和创建，第二个随后在锁内 fresh conflict 检查失败，最终只创建一个 Project。验证锁内 preflight 失败发生在 reserve/write 前并返回 `retrySafe = true`。

未来所有 mutation 的兼容目标是共享 global lock；S1 只实现和测试已有调用者 Skeleton vs create_task、Skeleton vs Skeleton，不为尚不存在的 batch Tool 创建测试 runtime。

### 15.5 Registration contract

实施完成后确认 production surface 恰为五个 Read Tools、`create_task`、`create_project_skeleton`，Resources/Prompts 仍 absent。S0/S0-R1/S0-R2 不修改 registration；S5A 才修改 registration 并运行精确集合契约测试。

## 16. Canary and Rollout Plan

不延续 P2/P3 编号惯性：

| 阶段 | 范围 | 证据/门槛 |
|---|---|---|
| S0 | 本设计冻结 | 本报告、静态核验、无 runtime 变更 |
| S0-R1 | replay、response、gate、Group type、batch compatibility 修订冻结 | 设计语义收敛；无 runtime 变更 |
| S0-R2 | Group 形成顺序、锁内 preflight、rollout/Canary 职责最终冻结 | `READY FOR S1`；无 runtime 变更 |
| S1 | Project primitive、Folder facts、fake tests | strict result、canonical Folder、无 fallback |
| S2 | 1 Project + 1 Group + 1 starter，本地 fake E2E | Ledger/readback/recovery 基线 |
| S3 | 2 Groups × 1 starter，本地 E2E | 固定拓扑、顺序与 partial 证据 |
| S4 | 1–5 Groups 容量、recovery、并发 | max 11、无重复、锁释放 |
| S5A | Production Candidate Integration | 修改 `serverRegistration.ts`/`serverInstructions.ts`；注册 `create_project_skeleton`；Skeleton gate 默认关闭；构建正式 production candidate runtime/artifact；验证最终 Tool surface；不执行真实写入 |
| S5B | Real Canary | 使用 S5A 构建的同一正式 runtime；单独授权下启用 gate；唯一一次真实请求；exact readback、Ledger/audit、用户现场结构确认；无自动 retry |
| S6 | Enable and Publish | 根据 S5B 结果决定正式启用；更新 PROJECT_STATUS、README、ADR、runbook；发布代码和文档；不重新实现或注册 Tool |

S5A 负责让 Tool 在最终正式 runtime 中注册但保持 gate 默认关闭；S5B 只在单独授权下验证 S5A 构建的同一套 runtime；S6 只负责基于 Canary 结果正式启用、更新生产文档和发布，不再次实现、注册或重写 Tool。

S5B 的人工与自动化职责冻结如下：

- **Codex 允许：** 构建与启动已批准的后端 runtime；读取非秘密服务状态和后端日志；读取本次 Canary 的 Ledger/audit 结果；执行后端验证脚本；在用户明确授权范围内恢复 gate 或 runtime。
- **Codex 禁止：** 自动操作 ChatGPT、浏览器或 iPhone；自动刷新 Connector；自动提交 ChatGPT 消息；读取、导出或打印 Keychain secret；修改 Tunnel 配置；创建新 Tunnel；扩大 mutation 授权；自动重试真实 Canary。
- **用户人工执行：** 按 runbook 启动或确认正式 Tunnel 路径；手工刷新 Connector/App；建立标准 Chat；手工附加 App；手工提交冻结的唯一 Canary 请求；人工确认 OmniFocus 最终结构。
- **后端 runtime：** 可以使用运行所必需的受限配置，但不得输出 Keychain secret，也不得把 secret 写入日志、Ledger 或报告。

“不读取 Keychain”指 Codex 不得读取、导出或展示 secret，不代表正式 runtime 不能通过已批准的受限机制取得运行所需凭证。真实请求如何到达正式 runtime 必须在 runbook 中可解释，但不恢复 P3 receipt 体系，也不再要求客户端 Tool 调用次数取证。部分完成先报告并按 Ledger 恢复，不得盲目重试；S5B 失败时可在授权范围内恢复 runtime/gate 或保持新 gate 关闭。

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
| Group 候选写入但 starter 失败 | `candidate_written` 与 `verified_as_group` 分离；同 key 从原 slot 恢复，不创建第二候选 |
| Folder canonical ID stale | 写前 fresh facts、active/ancestor 检查、无 fallback |
| 同名 Project 干扰 | Ledger lookup 先于冲突检查；全新 operation 在 global lock 内 fresh exact target-folder conflict；同名不视为幂等 |
| starter 语义空泛 | AI Instructions、用户确认和后续人工维护；不把内容质量升级为 identity/placement 安全门禁 |
| 并发交错与 TOCTOU | 复用 shared global mutation lock；决定写入的 final Folder/conflict preflight 在锁内重做 |
| 旧 Tree 复杂度回流 | 独立 service、固定 slots、明确 DO_NOT_IMPLEMENT 清单 |
| 输出泄露隐私 | canonical IDs 仅 structured response；audit/log hash-only |
| Skeleton replay 把后续 Actions 或改名误判为异常 | 分离 initial finalization 与 verified replay；replay 以 Ledger canonical ID/ancestry 为 anchor 并返回当前名称 |
| 同名 Project 使成功 replay 失败 | Ledger lookup 和 existing-operation 分流先于新 operation conflict preflight |
| OmniFocus API/JXA 行为差异 | S1 fake primitive、S2–S4 local E2E、每节点和最终 readback；未来 batch 需求通过独立 `create_tasks` 边界控制，不扩张 Skeleton |

## 19. Open Decisions

只保留一个需要实现证据的业务开放决策：

1. OmniFocus primitive/readback 是否能稳定证明 sibling order；若不能，S1–S3 必须冻结为明确“不承诺顺序”。

`VerifiedTaskWrite` 是否抽取不再是业务开放决策。实施期遵循 two-real-callers rule：没有第二个真实生产调用者时不抽取；出现第二个真实调用者且测试证明能减少重复时，才做最小 utility 抽取。

## 20. Final Recommendation

实施顺序应是 S1→S4 的 fake/local evidence，之后是 S5A Production Candidate Integration，再申请一次独立 S5B Real Canary，最后 S6 Enable and Publish。S0-R2 不修改 `create_task`，不修改 Schema，不实现 Project primitive，不恢复任何 P3/P5 runtime；它只是 S1 的最终实施合同。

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

### S0-R2 安全确认

- `src/**` 未修改
- `package.json`、`package-lock.json` 未修改
- 未实现 `create_project_skeleton`
- 未实现 `create_tasks`，未修改 `create_task`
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

## 21. Future Batch Action Compatibility

未来需求可定义为：一次用户授权，向同一个既有 Project 或既有 eligible Action Group 顺序创建多个普通 Actions。本节只冻结兼容边界，不实施该能力。

### 21.1 Recommended public boundary

`create_task` → 创建一个 Task。
`create_tasks` → 未来向同一既有 destination 创建 1–5 个 Actions。
`create_project_skeleton` → 创建 Project、1–5 个 Groups 和每组一个 starter。

未来批量能力优先设计为独立 `create_tasks`，而不是把现有 `create_task` 改为单对象/数组联合 Schema。这样可以保持单对象 Ledger/response 稳定，区分批量 partial recovery，降低 AI Tool 选择歧义，并避免 Skeleton 变成完整 Tree 工具。最终名称和 Schema 仍需未来独立设计阶段确认。

Tool evolution：当前生产为 5 个 Read Tools + `create_task`；Skeleton 完成后为 5 个 Read Tools + `create_task` + `create_project_skeleton`；未来批量需求被实际证明后才评审 5 个 Read Tools + `create_task` + `create_tasks` + `create_project_skeleton`。Resources 和 Prompts 始终保持 absent，除非未来另有独立决策。

### 21.2 Shared low-level capabilities

Skeleton、`create_task` 和未来 `create_tasks` 可以共享单Action写入 primitive、SafeJxaExecutor、canonical destination facts、exact Task readback、Task verification helper、global mutation lock、Ledger atomic file/checksum 低层 utility、privacy-safe audit 辅助函数和 VerifiedTaskWrite 内部结果语义。

建议的内部概念类型：

```ts
type VerifiedTaskWrite = {
  taskId: string;
  name: string;
  destination:
    | {
        kind: "inbox";
      }
    | {
        kind: "project";
        projectId: string;
      }
    | {
        kind: "parent";
        projectId: string;
        parentTaskId: string;
      };
  verified: true;
};
```

不确定结果必须与成功类型分离，例如 `mayHaveWritten: true`、`retrySafe: false` 和可选 candidateTaskId；这些只是未来内部设计方向。S1 不抽取该公共类型，实施期严格遵循 two-real-callers rule。

### 21.3 Must remain independent

Skeleton 与未来 batch Tool 不共享 public schema、operation Ledger record、business orchestrator、partial progress model、public response schema、feature gate 或 idempotency key namespace。不得提前建立兼容 Project、Group、Tree 和 Batch 的万能 Ledger。

### 21.4 Skeleton cannot expand

Skeleton Schema 不得新增 `additionalActions`、`actionsPerGroup`、`batchMode`、`expandAfterCreation`、`maxActions` 或 `tasks` 数组。每个 Group 仍恰好一个 starter；未来批量 Action 只向既有单一 destination 追加普通 Actions，不创建 Project/Group，不处理任意 Tree、多个 destination、不同 parent 或跨 Project 写入。

### 21.5 Compatibility points frozen

当前 Skeleton 为未来批量功能预留的只有：成功返回 verified Group canonical IDs、复用单Action primitive、共享 global mutation lock、replay 允许 Group 后来增加 Actions，以及固定且独立的 operation 边界。不做其他提前抽象。

本次不实现 `create_tasks`，也不修改 `create_task`、Skeleton Schema、Ledger 或 Tool registration。
