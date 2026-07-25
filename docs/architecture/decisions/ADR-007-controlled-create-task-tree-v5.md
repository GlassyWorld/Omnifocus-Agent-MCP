# ADR-007：受控 `create_task` V5 单根任务树创建

## 状态

有条件接受；Phase 0、Phase 1、registration-unreachable Phase 2 与 fail-closed public
contract Phase 3 已完成，等待 Phase 4 的独立明确批准。

本 ADR 已完成 Phase 0 风险验证与 Phase 1 纯 Domain/Ledger 基础。证据分别见
[`PHASE0_CREATE_TASK_TREE_V5_EVIDENCE.md`](../../design/create-task/PHASE0_CREATE_TASK_TREE_V5_EVIDENCE.md)
和
[`PHASE1_CREATE_TASK_TREE_V5_EVIDENCE.md`](../../design/create-task/PHASE1_CREATE_TASK_TREE_V5_EVIDENCE.md)。
Phase 2 证据见
[`PHASE2_CREATE_TASK_TREE_V5_EVIDENCE.md`](../../design/create-task/PHASE2_CREATE_TASK_TREE_V5_EVIDENCE.md)。
Phase 3 证据见
[`PHASE3_CREATE_TASK_TREE_V5_EVIDENCE.md`](../../design/create-task/PHASE3_CREATE_TASK_TREE_V5_EVIDENCE.md)。
Phase 2 只授权 registration-unreachable、不可由生产注册路径到达、不得连接真实
OmniFocus 的 Tree internals。该批准不授权公开 Schema 变更、真实 OmniFocus mutation、
生产部署、feature flag 启用、Canary 或 Phase 3。

Phase 3 只授权代码层 public contract 与本地 wire 验证。任何真实客户端、Tunnel、部署或
OmniFocus 验收仍须再次获得明确批准。

## 背景

当前 `personal-production` 只暴露一个 mutation Tool：`create_task`。当前生产实现为
V4，能够在用户明确授权后创建一个 Task，destination 可以是 Inbox、一个 exact
Active Project，或一个 freshly-read exact eligible ordinary Action Group；同时支持
1–5 个既有 Active Tag canonical IDs。

V4 已建立以下安全边界：

- strict public schema；
- 显式 destination；
- Project、Parent 和 Tag 使用 canonical ID；
- global、Project、Parent、Tag runtime feature gates；
- semantic canonicalization 与 fingerprint；
- 持久化 Ledger、24 小时 replay window 和永久 tombstone；
- 全局 mutation lock；
- 固定、受限、无 shell 拼接的 JXA primitive；
- 写后 exact readback verification；
- `mayHaveWritten`、`retrySafe`、`partial_success` 和 fail-closed 错误语义；
- 隐私受限的 audit 和日志。

新的个人使用需求是：AI 在一次明确授权的 Tool 调用中创建多个 Task，并能够形成
Action Group 层级。该能力不能通过 `upstream-full` 的 legacy `batch_add_items`
进入 `personal-production`，因为 legacy batch contract 不具备 V4 已冻结的目标绑定、
幂等、逐项持久化、精确回读和 fail-closed 语义。

树创建比单任务创建增加了新的风险：

- 用户确认的树可能与最终 Tool payload 不一致；
- 一个调用包含多个不可回滚的 OmniFocus writes；
- Action Group 只有在至少一个 child 存在后才成为事实；
- 调用中断时，可能已有部分节点写入；
- 多节点 JXA、Ledger fsync 和 readback 可能超过客户端或 Tunnel 时限；
- replay 必须逐节点保留已知事实，不能因一个节点失败丢失整个批次证据；
- V4 与 V5 必须共享同一全局 mutation lock，不能并发写 OmniFocus；
- public schema 必须在 MCP SDK 1.29 和实际客户端上可见、严格且可调用。

因此，V5 不能被视为普通 batch 扩展，而必须作为 `create_task` 内部一个新的、受控的
单根任务树分支设计。

## 决策摘要

`create_task` 保持唯一 mutation Tool。V5 首次发布只增加“一次创建一棵单根任务树”
的能力，不新增通用 batch Tool，不改变 `upstream-full`，也不扩大到 CRUD。

主要决定如下：

| 设计项 | 决定 |
|---|---|
| Tool | 继续使用 `create_task` |
| V4 兼容性 | `tree` 缺失时继续执行现有 V4 单任务契约 |
| V5 首期结构 | 一次只创建一棵单根树，不支持 forest |
| 根节点位置 | 全树共享一个外部 destination |
| 内部关系 | 只能引用本批次 `nodeId`，不能公开传入内部 parent Task ID |
| Action Group | 由实际 child 拓扑推导，不由 public `kind` 声明 |
| 执行方式 | Node 服务层按 parent-first 顺序逐节点编排；一次 JXA 只创建一个节点 |
| durability | 每个节点在关键阶段单独持久化并 fsync |
| 失败策略 | 已创建节点保留，不自动回滚，不用同一 key 继续补写 |
| Ledger | V4 records 保持 version 1；Tree 使用独立 version 2 records |
| 并发 | V4 与 V5 共用唯一全局 mutation lock |
| 生产开关 | 新增独立 Tree gate，默认关闭 |
| prepare/commit | 首期不实现，但保留专用、非通用的升级接缝 |

## 目标

- 用户明确授权一棵最终任务树后，单次调用能够创建多个新 Task；
- 根节点可以放入 Inbox、一个 exact Active Project，或一个 freshly-read eligible
  existing Action Group；
- 本批次创建的节点可以成为本批次后续节点的 Parent；
- 每个计划中拥有 child 的节点最终必须被验证为 Action Group；
- 每个计划中没有 child 的节点最终必须被验证为 leaf Action；
- 节点字段、Tag、parent edge、Action Group 形成和 sibling order 均可精确验证；
- 调用中断或部分失败时，保留逐节点已知证据并阻止重复写入；
- V4 tombstone、wire contract 和生产行为在 Tree gate 关闭时保持不变；
- 为未来 prepared authorization 保留稳定 canonical payload、execution plan 和
  fingerprint 接缝。

## 非目标

V5 首期不支持：

- 多根 forest；
- 每个节点使用不同外部 destination；
- 空 Action Group；
- 将 existing leaf Action 隐式转换为 Action Group；
- existing Task 的 edit、move、reparent、complete 或 delete；
- Project、Folder 或 Tag 创建与编辑；
- repeat、notifications；
- name、path、fuzzy 或 natural-language mutation resolver；
- destination 失败后 fallback 到 Inbox 或 Project；
- 自动回滚或补偿性删除；
- generic batch CRUD；
- generic mutation executor；
- generic prepare token；
- dormant prepare/commit runtime 或未生效 public 字段。

## 公开输入契约

### V4 兼容形状

V5 首期不采用根级 V4/V5 `z.discriminatedUnion`。当前 MCP SDK 1.29 曾出现
refined/effects schema 发布为空对象的问题，而根级 union 的 `tools/list`、客户端表单
和 structured output 行为尚未证明。

公开输入继续以 V4 strict root object 为基础，并增加一个 optional `tree` 对象：

```ts
{
  name: string;
  note?: string;
  plannedDate?: string;
  dueDate?: string;
  deferDate?: string;
  flagged?: boolean;
  estimatedMinutes?: number;
  destination:
    | { kind: "inbox" }
    | { kind: "project"; projectId: string }
    | { kind: "parentTask"; parentTaskId: string };
  tagIds?: string[];
  idempotencyKey: string;
  tree?: {
    rootNodeId: string;
    nodes: CreateTaskTreeNode[];
  };
}
```

分支语义：

- `tree` 缺失：严格按现有 V4 单任务路径执行，成功输出不得出现 `createdTree`；
- `tree` 存在：V4 根字段描述根节点，`rootNodeId` 是根节点的批次关联 ID，
  `nodes` 只包含根以外的节点，成功输出必须出现 `createdTree`。

公开 raw shape 可以表达 optional superset；handler 内部必须使用 relation-aware parser
再次验证分支关系。不能为了兼容 Schema 发布而放宽 runtime strictness。

### 节点契约

```ts
interface CreateTaskTreeNode {
  nodeId: string;
  parentNodeId: string;
  name: string;
  note?: string;
  plannedDate?: string;
  dueDate?: string;
  deferDate?: string;
  flagged?: boolean;
  estimatedMinutes?: number;
  tagIds?: string[];
}
```

节点不接受 `destination`、OmniFocus parent Task ID、`kind`、`idempotencyKey`、
Project name、Parent name、path、prepared token 或其他 mutation 字段。

### `nodeId` 与拓扑

`rootNodeId` 和 `nodeId` 必须满足：

```text
长度 1–64
仅允许 ASCII 字母、数字、-、_、.、:
正则：^[A-Za-z0-9._:-]{1,64}$
```

其他规则：

- root 和全部 node 的 ID 必须唯一，大小写敏感；
- `nodeId` 进入 fingerprint；
- Ledger 不保存原文，只保存 `nodeIdHash`；
- 相同 key、不同 node ID 必须返回 `idempotency_conflict`；
- `nodes` 必须已经是 parent-first；
- `parentNodeId` 只能引用 root 或数组中更早出现的节点；
- 每个非根节点恰好拥有一个 Parent；
- public 数组顺序是实际 mutation 顺序；
- 同一 Parent 下的 public 相对顺序是要求的 sibling order；
- canonicalizer 不重排 sibling。

### Public `nodeId` 映射边界

初次执行和 replay 的 public `nodeId` 只能来自本次请求经 strict parser、canonicalizer
和 topology validator 产生的 `TreeExecutionPlan`。实现必须使用独立、纯内存的映射边界：

```ts
mapTreeEvidenceToPublicReport({
  plan,
  evidence,
});
```

调用该边界前必须已经证明当前 plan fingerprint 与 Tree record 的 `payloadHash` 相同。
映射只按 frozen canonical ordinal 关联，禁止根据 Task name、Task ID、hash 或数组位置之外
的推断重新关联节点。

- Tree Ledger 继续只保存 `nodeIdHash`，不保存原始 `nodeId`；
- same key、same fingerprint 的初次结果和 replay 可以由 ordinal 映射回本次请求的
  public `nodeId`；
- same key、different fingerprint 时，不得用当前请求 `nodeId` 解释旧 record；
- namespace collision、record corruption、unknown version、checksum 或 transition invariant
  failure 等无法证明 payload identity 的错误不得返回 public `nodeId`；
- replay window 过期继续只返回最小 ordinal/status evidence，不恢复 public `nodeId`；
- Ledger、audit 和日志均不得记录原始 `nodeId`；audit 和日志也不得记录 `nodeIdHash`。

### Action Group 语义

public payload 不声明 Task kind：

- 被至少一个节点引用为 Parent 的节点，预期最终为 Action Group；
- 没有任何 child 的节点，预期最终为 leaf Action；
- 根节点因为 V5 tree 至少包含一个 child，所以预期最终为 Action Group；
- 空 Action Group 不进入首期契约。

一个预期 Action Group 刚被创建时仍可能是 leaf Action。只有首个 child 精确创建并回读
后，才能证明它已形成 Action Group；只有全部预期直接 children 和相对顺序均得到验证
后，才能证明其完整结构。

## 规模边界

实现使用三个互不混淆的规模常量：

```ts
TREE_ABSOLUTE_DESIGN_NODE_LIMIT = 20;
TREE_PHASE0_CANDIDATE_CANARY_NODE_LIMIT = 5;
TREE_PUBLIC_DISABLED_CONTRACT_NODE_LIMIT = 5;
```

其中绝对设计上限覆盖内部 Domain 与 fake harness；Phase 0 候选值只记录本地风险验证
结论；Phase 3 public disabled contract 固定为总节点数 2–5，因此公开
`tree.nodes` 为 `min=1`、`max=4`。

Phase 0 以以下值作为绝对设计边界：

- 总节点数 2–20，包含根节点；
- 最大深度 5，根节点深度为 1；
- 每个节点最多 5 个 unique Tag IDs；
- 全树最多 20 个 unique Tag IDs；
- 全树最多 50 个 Tag references；
- 全树 note 总字符数最多 50,000；
- canonical JSON UTF-8 最多 96 KiB；
- 单节点 name、note、日期、estimate 和 Unicode 约束继续使用 V4 契约。

20 是安全设计上限，不自动成为正式生产上限。Phase 3 发布的 5 只是 gate 默认关闭时
的 public contract 上限；Phase 5 再根据真实受控 Canary 冻结正式生产上限，结果可以
是 5 或更低。任何未来提高到 6–20 的决定，都必须重新运行 Schema、客户端、Tunnel、
延迟和 Canary 评审。

如果生产上限低于绝对上限，public Schema、runtime parser、Tool description 和测试必须
使用同一个实际值，不能只在说明文字中收窄。

## Canonical Payload 与 Execution Plan

public args 必须在任何 Ledger reservation 或 mutation 前转换为两个独立内部对象：

```ts
CanonicalCreateTaskTreePayload
TreeExecutionPlan
```

固定流程：

```text
public args
  -> strict branch parse
  -> canonicalize fields and dates
  -> validate topology, order and limits
  -> build immutable TreeExecutionPlan
  -> fingerprint plan
  -> execute plan
```

`CreateTaskTreeService` 不得在写入循环中重新解释 public args。执行只消费已经冻结的
`TreeExecutionPlan`。

fingerprint namespace 必须与 V2/V3/V4 已存在 namespace 隔离，并至少覆盖：

- schema/fingerprint version；
- root fields 和 `rootNodeId`；
- 每个 node 的 ID、字段和 canonical ordinal；
- parent topology；
- sibling order；
- external destination kind 与 canonical ID；
- sorted unique Tag IDs；
- canonical UTC date instants。

warning、display name/path、fresh read snapshot、runtime latency 和 task ID 不进入
fingerprint。

## 分层架构

V5 继续遵守 Domain-first 路径：

```text
MCP Handler
  -> Strict Tree Schema
  -> Canonicalizer / Topology Validator
  -> Immutable TreeExecutionPlan
  -> CreateTaskTreeService
  -> Tree Ledger + Shared Mutation Lock
  -> Fixed Single-Node Tree Primitive
  -> Exact Readback Adapter / Domain Mapper
  -> Tree Verifier
  -> MCP Result
```

建议职责边界：

- Tree Schema：公开与内部类型、限制、成功和错误类型；
- Canonicalizer：字段默认值、日期、Tag 排序、ordinal 和 fingerprint；
- Topology Validator：唯一性、parent-first、深度、edge 和 sibling order；
- Tree Ledger：version 2 records、逐节点持久化和 replay；
- Tree Service：预验证、逐节点编排、停止、聚合验证和 replay；
- Tree Verifier：field、Tag、placement、kind、edge 和 sibling order；
- Tree Primitive：一次只创建一个已计划节点；
- MCP Handler：strict parse、feature gates、分流和结果封装。

MCP handler 不承载树算法，JXA 不读取 Ledger，任何新模块都不能演化为 generic
mutation executor。

## 外部 Destination 与内部 `batchParent`

根节点使用唯一 external destination：

```ts
type TreeRootDestination =
  | { kind: "inbox" }
  | { kind: "project"; projectId: string }
  | { kind: "parentTask"; parentTaskId: string };
```

内部单节点 primitive 可以接收由 TreeService 构造的 placement：

```ts
type TreeNodePlacement =
  | { kind: "externalInbox" }
  | { kind: "externalProject"; projectId: string }
  | { kind: "externalParent"; parentTaskId: string }
  | {
      kind: "batchParent";
      parentTaskId: string;
      parentNodeOrdinal: number;
      expectedProjectId: string | null;
};
```

Phase 2 将 `batchParent` 冻结为不能由普通 placement object 冒充的专用 provenance
结果：

```ts
type VerifiedBatchParentPlacement = {
  readonly kind: "batchParent";
  readonly parentTaskId: string;
  readonly parentNodeOrdinal: number;
  readonly parentNodeSemanticHash: string;
  readonly expectedProjectId: string | null;
};
```

`batchParent` 不是 public contract。其 provenance 由 Node 服务层保证：

- `parentTaskId` 只来自当前 Tree Ledger 的 task map；
- 对应 ordinal 已经达到 `field_verified`；
- `parentNodeOrdinal` 与冻结拓扑一致；
- public payload 无法直接提供或覆盖该 OmniFocus Task ID。

专用 derivation function 必须同时校验当前 version 2 record、当前 key hash、当前 payload
fingerprint、冻结的 `TreeExecutionPlan`、child 的 `parentOrdinal`、Parent 的 node semantic
hash、已持久化 Task ID、节点至少 `field_verified`，以及 state 与
`lastVerifiedStage` 一致。public payload、primitive 临时返回、name/path lookup、其他
batch task map 和 replay current-state 均不是有效 provenance 来源。

全树 Project context 统一为：Inbox 根为 `null`；Project 根为 canonical Project ID；
existing Parent 根为 fresh facts 中的 Project ID 或 `null`；所有本批次 descendants 必须
保持同一值。Project context drift 是确定性失败，不允许 fallback。

JXA 只负责验证当前 OmniFocus facts：

- exact canonical ID roundtrip；
- 对象不是 Project Root；
- 当前没有 completed 或 dropped；
- Parent chain、containing Project 和 Folder 当前仍 eligible；
- 当前 containing Project ID 仍与 `expectedProjectId` 一致；
- Parent 当前可以是 leaf 或 Action Group；
- child 创建后返回的 parent ID 与请求一致。

JXA 无法独立证明一个 ID 是否由本批次创建，因为它不读取可信 Tree Ledger。文档、
代码和测试不得把 batch provenance 错误归因于 JXA。

existing external Parent 继续只允许 freshly-read eligible ordinary Action Group。允许
本批次 leaf 成为 `batchParent` 不授权 existing leaf Action parent placement。

## Tag 预验证与逐节点约束

全树 unique Tag 预验证只用于减少重复读取，并且只冻结以下事实：

- canonical identity 精确匹配；
- requested Tag 当前为 Active；
- 完整 ancestor chain 可读且全部为 Active。

全树预验证不得把不同节点的 Tag 合并为一个 assignment set，也不得跨节点执行 mutual
exclusion 判断。互斥只约束同一个 Task 的 direct Tag set；两个不同节点分别使用同一
exclusive group 下的不同 Tag 是合法的。

每个节点在 adjacent prewrite 和 post-write verification 中必须独立执行：

- 该节点 `tagIds` 唯一且数量符合限制；
- 该节点 requested Tag set 内没有 mutually exclusive combination；
- mutation 前再次验证 identity、Active state 和 ancestry；
- 写后 exact Tag ID set 与该节点请求完全一致；
- 一个节点 Tag 验证失败不得静默创建无 Tag 节点。

全树 unique Tag cache 只是一项当前调用内的读取优化，不是授权 token，不进入 replay
授权，也不能替代逐节点 adjacent validation。

## Feature Gates

新增独立 `OMNIFOCUS_CREATE_TASK_TREE_ENABLED`，默认缺失或非精确 `true` 时为关闭。

handler gate 顺序：

1. global `OMNIFOCUS_CREATE_TASK_ENABLED`；
2. Tree gate；
3. root destination 对应的 Project 或 Parent gate；
4. 任一节点包含 Tag 时的 Tag gate；
5. 才允许进入 shared lock、Ledger、read、JXA 或 OmniFocus。

Tree gate 关闭时必须返回固定：

```text
write_disabled.tree_creation_disabled
mayHaveWritten=false
retrySafe=false
```

并证明没有创建 Tree Ledger、没有加锁、没有执行 readback、没有调用 JXA、没有访问
OmniFocus mutation path。

## Shared Mutation Lock 与 Tree Ledger

V4 records 保持原格式和目录；Tree 使用独立 records namespace，但共享同一个 lock：

```text
create-task-v1/
├── records/          # V4 persisted version: 1
├── tree-records/     # V5 persisted version: 2
└── mutation.lock     # V4 与 V5 共享
```

实现时可以提取 `GlobalCreateTaskMutationLock`，但必须保持现有 lock path、权限、超时、
stale recovery 和异常语义，并用 V4 regression tests 证明行为未漂移。

V4 与 V5 必须使用同一个、与 branch 无关的 idempotency key hash。任何 reservation
必须在 shared mutation lock 内同时检查 `records/` 与 `tree-records/`：

```text
两个 namespace 均不存在该 key
  -> 允许在目标 namespace reservation

仅目标 namespace 存在该 key
  -> 按该 branch 的 fingerprint、state 和 replay 规则处理

仅另一 namespace 存在该 key
  -> idempotency_conflict
  -> retrySafe=false
  -> 不在目标 namespace 创建 record

两个 namespace 同时存在该 key
  -> code=ledger_invariant_failed
  -> reason=namespace_collision
  -> mayHaveWritten=true
  -> retrySafe=false
  -> 不执行任何 mutation
  -> 不创建、删除、合并或修复任何 record
```

`ledger_invariant_failed.namespace_collision` 是独立的 Ledger invariant error，不能复用
`write_disabled`。该状态可能对应历史写入，客户端不得把它解释为“本次没有创建，因此
不存在历史写入”。error response 不返回 payload、Task name、Tag、destination identity
或原始 idempotency key；audit 只允许记录稳定脱敏 result code
`ledger_invariant_failed.namespace_collision`。

跨 namespace `idempotency_conflict` 的 `mayHaveWritten` 必须根据已存在 record 的状态
保守计算：只有明确的纯写前状态可以为 `false`，其他状态均为 `true`。这项 guard 必须
同时包围未来 V4 和 V5 reservation；只在 TreeLedger 内检查 `records/` 不足以阻止并发
V4 reservation。

Tree record 只允许保存：

- batch key hash、payload hash、batch state；
- canonical ordinal；
- `nodeIdHash`、`parentNodeIdHash`、node semantic hash；
- node state、`lastVerifiedStage`、task ID、result code；
- created/updated timestamps、replay deadline；
- record version 和 checksum。

不得保存 name、note、原始 node ID、Tag ID、destination ID、Project/Parent/Folder name
或 path、完整 payload。

每次状态转换继续使用临时文件、file fsync、atomic rename 和 directory fsync。Tree
Ledger 损坏、版本未知、checksum 不匹配或状态转换非法时必须 fail closed。

一次 `CreateTaskTreeService` 执行从 cross-namespace claim/reservation 开始，到 batch 的
`verified`、`verification_failed`、`partial_success`、`outcome_unknown` 或零写入 prewrite
状态可靠落盘为止，只获取并持有一次现有 `mutation.lock`。节点之间不得释放锁；客户端
disconnect/abort 也不得使当前节点跳过 Ledger fsync。

## 执行主链

```text
strict branch parse
  -> canonicalization / topology / limits
  -> global / tree / destination / tag gates
  -> acquire shared global mutation lock
  -> check records/ and tree-records/ for key collision
  -> reserve version 2 Tree Ledger
  -> prevalidate external destination
  -> prevalidate full unique Tag identity / Active state / ancestry
  -> deterministic public parent-first traversal

for each node:
  node.mutation_dispatched + fsync
    -> fixed single-node JXA
    -> trusted prewrite failure: node.prewrite_failed + fsync
    -> unknown result: node.outcome_unknown + fsync
    -> task returned: node.task_created + taskId + fsync
  -> exact field / Tag / parent readback
  -> node.field_verified + fsync
  -> if first verified child: parent.group_formed + fsync

after all planned direct children of each Parent are settled:
  -> verify all expected direct edges and sibling order
  -> parent.structure_verified + fsync

final full-tree verification:
  -> verify every node field, Tag, placement and expected kind
  -> verify every edge and sibling order
  -> verify each new Parent direct child ID set exactly equals the planned batch child ID set
  -> batch verified, verification_failed or deterministic partial report
```

如果某节点失败或不确定，立即停止；后续 `pending` 节点转换为 `not_attempted`。

任意节点已经进入 `mutation_dispatched` 后，进程恢复或同 key replay 都不得继续创建剩余
节点。只有以下两个已证明零写入的形状可以重新进入 mutation：

- batch=`reserved` 且全部节点仍为 `pending`；
- batch=`retryable_validation_error`，fingerprint 相同、reason 位于 allowlist、零 Task
  ID 且零 `outcome_unknown`。

恢复分类冻结为：

- `mutation_dispatched` 且没有可信 primitive result：当前节点转
  `outcome_unknown`，其余节点转 `not_attempted`；
- `task_created` 已持久化 Task ID：只执行 readback/verifier，不再调用 primitive；
- 已有 `field_verified` 前缀且仍有 `pending`：剩余转 `not_attempted`，batch 转
  `partial_success`；
- 全部节点均已创建但 final verifier 未完成：进入只读 verification recovery；
- `verified` 已 fsync 但响应丢失：执行 verified replay。

## 节点与批次状态机

### 节点状态

```text
pending
  -> mutation_dispatched
  -> not_attempted

mutation_dispatched
  -> prewrite_failed
  -> task_created
  -> outcome_unknown

task_created
  -> field_verified
  -> verification_failed

field_verified
  -> group_formed          # 只适用于至少一个 child 已验证的预期 Parent
  -> verification_failed

group_formed
  -> structure_verified    # 全部预期 direct children 和顺序已验证
  -> verification_failed

structure_verified
  -> verification_failed

verification_failed
  -> field_verified        # 字段、Tag 和 placement 已重新证明
  -> group_formed          # 首个 child、kind 和 edge 已重新证明
  -> structure_verified    # 全部 direct children 和 sibling order 已重新证明
  -> verification_mismatch # 已得到确定性 mismatch

prewrite_failed
  -> mutation_dispatched   # 仅受限、零写入、allowlisted 的同 key retry
```

leaf Action 最终保持 `field_verified`，并在 full-tree verification 中证明没有意外 child。
`group_formed` 只证明至少一条 child edge 和 Action Group kind，不代表完整结构。

节点进入 `verification_failed` 时不得丢失此前已经持久化的证据等级。version 2 node
record 必须保存：

```ts
lastVerifiedStage:
  | "task_created"
  | "field_verified"
  | "group_formed"
  | null;
```

`structure_verified` 发生 transient final verification failure 时，节点 state 可以进入
`verification_failed`，并以 `lastVerifiedStage="group_formed"` 配合已经持久化的结构
evidence 表明恢复起点；不得虚构更高证据等级。read-only replay 按当前事实重新提升：

- 字段、Tag 和 placement 重新验证成功后进入 `field_verified`；
- 首个 child、Action Group kind 和 exact edge 重新证明后进入 `group_formed`；
- 全部计划 direct children、exact child set 与 sibling order 重新证明后进入
  `structure_verified`；
- 得到确定性 mismatch 时进入 `verification_mismatch`，批次进入 `partial_success`；
- readback 或 verifier 仍不可用时保持 `verification_failed` 和原
  `lastVerifiedStage`；
- replay 只执行 readback/verifier，绝不调用 primitive；
- batch 不得转换为 `verified`，除非所有节点均处于其拓扑要求的最终证据等级；不能让
  节点停留在没有解释的 `verification_failed`。

`prewrite_failed` 表示单节点 JXA 已被调用，但可信 structured result 证明该节点没有
写入：

```text
mayHaveWritten=false
```

如果此前没有任何节点写入，批次可以返回对应 prewrite error；临时、可信且明确
`mayHaveWritten=false` 的首节点失败可以保留同 key retry，确定性失败进入 terminal
prewrite state。如果此前已经有节点完成，批次进入 `partial_success`，后续节点停止，
相同 key 不得继续补写。

`prewrite_failed -> mutation_dispatched` 只允许同时满足以下条件：

- batch state 为 `retryable_validation_error`；
- 本次 canonical fingerprint 与 record 中 fingerprint 完全相同；
- 所有节点均没有 `taskId`；
- 零节点达到 `task_created`、`field_verified`、`group_formed` 或
  `structure_verified`；
- 零节点处于 `outcome_unknown`；
- 上次失败 reason 属于冻结的 retryable allowlist。

首期 retryable allowlist 仅包含明确的瞬时读取类别：

```text
query_failed
lookup_failed
parent_unreadable
property_unreadable
```

`not_found`、inactive、completed、dropped、mutually exclusive、canonical mismatch、
schema drift、malformed ID、topology error 和 size error 均不允许通过此转换重试。

### 批次状态

```text
reserved
  -> retryable_validation_error
  -> terminal_prewrite_error
  -> writing

retryable_validation_error
  -> writing
  -> retryable_validation_error
  -> terminal_prewrite_error

writing
  -> retryable_validation_error   # 仅零写入且可信 prewrite failure
  -> terminal_prewrite_error      # 仅零写入且可信 terminal prewrite failure
  -> verified
  -> verification_failed
  -> partial_success
  -> outcome_unknown

verification_failed
  -> verified
  -> partial_success
```

规则：

- 第一项 mutation dispatch 前的临时 validation failure 可以允许同 key、同 payload 重试；
- 第一节点进入 `mutation_dispatched` 后，如果 primitive 可信返回 `prewrite_failed`、
  `mayHaveWritten=false`，且 Tree Ledger 证明没有任何节点达到 `task_created`、
  `field_verified` 或 `outcome_unknown`，临时原因仍可转换为
  `retryable_validation_error`，允许同 key、同 payload 重试；
- 如果已有任何节点达到 `task_created` 或更后状态，或存在 `outcome_unknown`，相同 key
  永不执行剩余节点，只能 replay；
- `verification_failed` 表示所有已 dispatch 节点的 mutation outcome 均已知，且已知 Task
  ID 的 transient readback 或 final aggregate verifier 尚不能给出完整结论；它可以带有
  后续 `not_attempted` 节点，但不允许继续写入；
- `verification_failed` replay 只能对已创建节点执行 readback/verifier。只有全部计划节点
  都已创建且证据完整时才能转为 `verified`；存在任一 `not_attempted` 时，即使所有已创建
  节点恢复验证成功，也只能转为 `partial_success`；确定性 mismatch 同样转
  `partial_success`；
- batch 转为 `verified` 前，所有 leaf 必须达到 `field_verified`，所有预期 Parent 必须
  达到 `structure_verified`，且不存在 `verification_failed` 或
  `verification_mismatch` 节点；
- `verified`、`partial_success` 和 `outcome_unknown` 都是永久写入终态；
- 相同 key、不同 fingerprint 始终为 `idempotency_conflict`；
- 任何 `mayHaveWritten=true` 结果都禁止自动 retry。

## Action Group 延迟验证与 stranded stub

预期 Parent 创建后、首个 child 创建前，仍是 leaf Action。此时只能声明其字段已经验证，
不能声明 Action Group 已形成。

证据等级：

```text
field_verified
  -> 该 Task 自身字段、Tag 和 placement 已验证

group_formed
  -> 首个 child 已验证
  -> Parent 当前 kind 为 action_group
  -> 至少一条预期 child edge 正确

structure_verified
  -> 全部预期 direct children 均已验证
  -> 同批次 sibling order 正确
  -> Parent 最终 kind 为 action_group
```

如果 group stub 已创建，但首个 child 返回 `prewrite_failed`、`verification_failed` 或
`outcome_unknown`：

- stub 可能仍为 leaf Action；
- 返回 `stranded_group_stub` warning；
- 不自动删除、不自动补写；
- 相同 key 只 replay，不继续执行；
- 该 leaf 不能通过现有 external Parent contract 自动续写；
- 用户只能人工补 child、人工清理，或以新授权创建新的树并接受旧 leaf 残留。

只有已经达到 `group_formed`、并经 fresh `get_task` 再次确认仍 eligible 的节点，才可能
在未来新请求中作为 existing Parent 使用。

## 成功、部分成功与未知结果

### 完整成功

完整成功使用正常 structured result：

```ts
{
  success: true,
  created: CreatedTaskView, // 根节点，保持 V4 语义
  createdTree: {
    nodes: Array<{
      nodeId: string;
      task: CreatedTaskView & {
        kind: "action" | "action_group";
      };
    }>;
  },
  idempotency: {
    key: string;
    replayed: boolean;
    replayUntil: string;
  },
  warnings: CreateTaskTreeWarning[];
}
```

relation-aware output parser 必须保证：

```text
V4 input（tree 缺失） -> createdTree 必须缺失
V5 input（tree 存在） -> createdTree 必须存在
```

Phase 0 必须验证 optional `createdTree` raw superset 在 SDK、`tools/list`、MCP
structured output 和本地 SDK Client 中的表现；实际 ChatGPT/Tunnel 客户端验收分别留到
Phase 3/4。

### 确定性部分成功

部分成功不能使用 `success=true`。返回 MCP error，并保留完整已知报告：

```ts
{
  success: false,
  error: {
    code: "partial_success",
    reportComplete: true,
    mayHaveWritten: true,
    retrySafe: false,
    failureScope: "node" | "parent_structure" | "tree",
    failedNodeId?: string,
    knownNodes: TreeNodeCurrentState[],
    notAttemptedNodeIds: string[],
  }
}
```

定位规则：

- `failureScope=node`：字段、Tag、placement 或一个确定节点的 kind mismatch；
  `failedNodeId` required；
- `failureScope=parent_structure`：某个新 Parent 的 direct-child set、edge 或 sibling order
  mismatch；如果能唯一定位 Parent，`failedNodeId` 是该 Parent node ID，否则省略；
- `failureScope=tree`：跨 Parent aggregate、节点计数或无法归属单一节点的完整树验证
  mismatch；`failedNodeId` 通常省略。

不能为了填充 `failedNodeId` 而把 aggregate failure 错误归因于某个节点。

### 可恢复 Verification Failure

当每个已 dispatch primitive outcome 和 Task ID 都已知，但 transient readback 或 final
verifier 暂时无法产生完整可信结论时，批次进入 `verification_failed`。中途停止时允许
携带非空 `notAttemptedNodeIds`：

```ts
{
  success: false,
  error: {
    code: "verification_failed",
    reason: "readback_unavailable" | "final_verifier_unavailable",
    reportComplete: false,
    mayHaveWritten: true,
    retrySafe: false,
    failureScope: "node" | "parent_structure" | "tree",
    failedNodeId?: string,
    knownNodes: TreeNodeCurrentState[],
    notAttemptedNodeIds: string[],
  }
}
```

此状态与 `outcome_unknown` 不同：它已知哪些 Task 被创建，只是不知道当前 verification
结论。Replay 只能重新读取和验证已创建节点，绝不能重新调用 primitive；如果计划不完整，
恢复后的批次仍必须是 `partial_success`。

## 客户端取消与断开

- 第一节点 `mutation_dispatched` 前收到 abort，可以停止并保留零写入状态；
- 任意节点 dispatch 后，存活进程必须完成当前 primitive-result checkpoint；
- primitive 返回可信 Task ID 时必须先持久化 `task_created`，并尽力完成 readback
  checkpoint；
- 当前节点安全落盘后立即停止，不开始下一节点；
- 结果未知则落为 `outcome_unknown`；Task ID 已知但暂不可验证则落为
  `verification_failed`；已有确定已验证前缀且计划未完成则落为 `partial_success`；
- cancel/disconnect 不授权跳过 file fsync、directory fsync、自动 cleanup、delete、retry
  或 fallback。

## Phase 2 Single-Node Primitive 与 Observation Contract

Phase 2 可以实现一个专用 fixed single-node Tree primitive，但它必须保持 production
registration-unreachable，并且测试不得连接真实 OmniFocus。其 wrapper 没有默认真实
executor，只接受显式注入的测试 executor；JXA 不读写 Ledger，也不包含多节点循环、
cleanup、delete、retry 或 fallback。

primitive payload 使用 strict exact-key JSON，经 Base64 作为数据嵌入固定 source；用户
文本不得成为 executable source。placement 只有 external Inbox、external Project、
external Parent 和已验证 `batchParent` 四种。所有 deterministic destination/Tag validation
在 `new Task(...)` 前完成，逐节点执行 Tag identity、Active ancestry 与 mutual exclusion；
结果严格区分 `prewrite`、`postcreate`、`unknown`，成功返回 canonical Task ID、actual
parent/project context 和 immediate Tag ID set。

Tree verifier 不直接消费完整 public `TaskView`，而消费 fixed bounded、strict runtime
parse 的 `TreeTaskObservation`。该 observation 只在内存中存在，不进入 Ledger、audit 或
日志；不得用 name/path/fuzzy resolver 构造。它只表达 exact Task ID、kind、placement、
canonical fields、Tag IDs 和 direct child IDs。

Phase 2 verifier 分为 field、group-formed、per-parent structure 与 final full-tree 四层。
初次 structure verification 对每个本批次新建 Parent 要求 actual direct child ID set 与
计划 direct child ID set 精确相等，并额外验证 sibling order；existing external Parent
的既有 child set 不参与该断言。

### 未知结果

```ts
{
  success: false,
  error: {
    code: "outcome_unknown",
    reason: "outcome_unknown",
    reportComplete: false,
    mayHaveWritten: true,
    retrySafe: false,
    uncertainNodeId: string,
    knownNodes: TreeNodeCurrentState[],
    notAttemptedNodeIds: string[],
  }
}
```

error response、audit 和生产日志不得包含 Task name、note、Tag ID 或目标路径。只有在
当前 strict-parsed plan fingerprint 已与 record `payloadHash` 匹配后，面向调用者的错误
证据才能通过 ordinal 映射使用其本次提供的 `nodeId` 和已经创建的 Task ID；无法证明
payload identity 或 replay window 已过期时只能返回隐私安全的 ordinal/status evidence。

## Replay 与过期语义

Tree 继续使用 24 小时 replay window 和永久 tombstone。

### 24 小时内

- `verified`：逐节点 exact readback，返回当前状态和变化 warning；
- `verification_failed`：只重新执行逐节点 readback 和 final verifier；证据完整时转为
  `verified`，确定性 mismatch 时转为 `partial_success`，仍不可判定时保持原状态；
- `partial_success`：继续返回 partial error，不写入；
- `outcome_unknown`：继续返回 unknown error，不写入；
- 每个已知 task ID 独立读取；
- 某一节点 unavailable 不得丢失其他节点的 current-state evidence；
- 被删除节点标记 `unavailable`；
- 被移动或修改节点返回 current state，并附
  `replayed_current_state_changed` warning；
- stranded stub 继续如实标记，不把 leaf 宣称为 Action Group。

初次 full-tree verification 与成功后 replay 使用不同的 extra-child 规则：

- 初次 verification：每个本批次新建 Parent 的 actual direct child ID set 必须精确等于
  本批次计划 child ID set；缺失或额外 child 都是 `partial_success`；
- `verified` 后 replay：用户后来增加的额外 child 作为 current-state change 返回 warning，
  不改写原始成功 tombstone；计划 child 缺失、移动或顺序变化同样返回 current-state
  evidence 和 warning；
- existing external Parent 的完整既有 child set 不属于本批次 exact-set 断言，根节点只需
  验证自己的 external placement。

### Replay window 过期后

过期后返回：

```text
duplicate_request.replay_window_expired
mayHaveWritten=true
retrySafe=false
```

为帮助用户安全恢复，Tree 分支仍可返回 Ledger 中不含任务正文的最小节点证据：

- 原请求节点数；
- 每个 canonical ordinal 的 terminal state；
- 已知 task ID；
- unavailable/unknown 标记；
- 不返回 name、note、Tag 或 destination identity；
- 不承诺对过期节点执行 fresh readback。

永久 tombstone 的目的仍是阻止重复写入；过期证据不是恢复执行授权。

## 用户授权边界

V5 不改变 ADR-005：planning、analysis、recommendation 或 future intent 不构成 mutation
授权。

单阶段 V5 的授权规则：

- 用户直接提供完整树并明确要求创建：在调用前复述最终树、external destination 和
  每个 Tag 的完整 path；
- AI 生成、拆解、补充、改名、调整层级、顺序、日期或 Tag：必须先展示最终树，并获得
  用户对该版本树的明确确认；
- 用户确认后如果 canonical payload 发生任何语义变化，必须重新确认并使用新的
  idempotency key；
- “帮我规划”“帮我拆解”“建议我创建哪些任务”本身不授权写入；
- Tree 只承载行动结构，不自动把复盘、知识、长篇分析或 AI recommendation 写入
  Task note。

任何客户端 UI 无法让用户可靠检查完整树、destination 和每节点 Tag 时，单阶段 V5
不得正式启用，应转入未来 prepared authorization 设计。

## Phase 0 风险验证

Phase 0 已按冻结边界完成并获得接受：全程保持无真实 OmniFocus mutation、无生产部署、
无 public contract 发布、无 ChatGPT/Tunnel 实际验收。

### Schema Spike

至少验证：

- V4 root object 增加 optional strict `tree` 后的 `tools/list` JSON Schema；
- root、tree 和 node 的 `additionalProperties=false`；
- branch-specific runtime required/forbidden 关系；
- optional `createdTree` output superset；
- V4 complete、V5 complete、partial error 和 unknown error 的真实 MCP roundtrip；
- 使用 MCP SDK 1.29 `InMemoryTransport` 的本地 `tools/list` 与 `callTool`；
- 未知字段、缺少 tree relation 和超限 payload 在 mutation 前 fail closed。

如果 optional superset 无法可靠发布或提交，Phase 0 必须停止并修订 public contract，
不得通过弱化 runtime strictness 继续。

### Latency、Timeout、Disconnect 与 Replay Probe

使用无真实 mutation 的 deterministic fake primitive、本地 MCP SDK protocol harness
和虚拟时限注入，至少测量：

- 2、5、10、20 节点；
- Inbox、Project、existing Parent 三类 root destination；
- 无 Tag 与多 Tag；
- 正常完成；
- 在 `mutation_dispatched`、`task_created`、`field_verified` 和 final verification
  边界中断；
- 客户端中途断开后服务端是否继续执行；
- 相同 explicit key 的 replay 是否稳定；
- 本地 protocol roundtrip wall time、deterministic virtual execution cost 和超时边界。

Phase 0 不对 ChatGPT、Tunnel 或真实 JXA latency 作结论，只输出候选 Canary 节点上限、
本地证据和未决风险。正式生产节点上限只能在 Phase 5 真实受控 Canary 后冻结。
prepare/commit 不能替代该验证，因为 commit 阶段仍需执行全部 mutation。

### 顺序与状态证据

Phase 0 还必须通过 deterministic tests 或只读能力证据冻结：

- parent-first traversal 不改变 sibling order；
- `prewrite_failed` 的可信 structured result 组合；
- `group_formed` 与 `structure_verified` 的证据差异；
- V4/V5 shared lock 不允许并发；
- reservation 前跨 `records/` 与 `tree-records/` 的 key collision guard；
- 两个 namespace 同时存在同一 key 时 fail closed；
- Tree version 2 record 不影响 V4 version 1 tombstone；
- retryable `prewrite_failed -> mutation_dispatched` 的全部 guard；
- `verification_failed -> verified | partial_success` 的 read-only recovery；
- 逐节点 partial/unknown replay 不丢失其他节点证据。

## 分阶段演进门禁

### Phase 0：风险验证与契约修订

已完成并获得接受。未真实写入 OmniFocus。

### Phase 1：纯 Domain、Tree Ledger 与共享锁

已按独立授权完成 topology、canonicalization、fingerprint、immutable execution plan、
Tree Ledger version 2、共享锁、双 namespace key claim guard 和 read-only recovery
calculation。未发布 Tree MCP contract。

### Phase 2：不可达 Tree Internals

已完成并获得本地验证证据。实现整棵树单次持锁的逐节点 TreeService、专用 batchParent provenance、
单节点 fixed JXA primitive、strict observation、field/group/structure/final verifier、
crash normalization、abort safe boundary、failure aggregation 和 replay harness。所有
代码保持 registration-unreachable；没有生产 handler/registration/feature flag 入口，
不得执行真实 OmniFocus read/mutation。完成后必须停止并等待 Phase 3 明确批准。

### Phase 3：Fail-Closed Public Contract

已完成。在 Tree gate 默认关闭下实现代码层 optional `tree` contract、handler、gate、registration、
Tool description、Server Instructions 和本地 wire/registration tests。Phase 3 不部署，
不执行 Tunnel Reload、ChatGPT App Refresh、真实客户端调用或真实 OmniFocus read/mutation；
Tree gate 不得被启用。

### Phase 4：禁写客户端验收

证明 Tree gate 在 lock、Ledger、read、JXA 和 OmniFocus 之前拒绝，并证明所有 V4
调用保持当前行为。经单独批准后，完成真实部署、Tunnel/ChatGPT disabled contract、
Schema 展示、参数提交、UI、timeout boundary、audit allowlist 和零 mutation 验收；
Tree gate 继续保持关闭。

### Phase 5：隔离单次 Canary

必须单独获得真实 OmniFocus mutation 授权，且这是首次允许单次真实 Tree mutation
Canary 的阶段。使用最小、可人工识别和清理的树，覆盖：

- nested Action Group；
- sibling order；
- exact field、Tag、parent 和 kind readback；
- Ledger、audit、lock、无重复；
- 用户人工清理与 ID/name `not_found` 终检。

公开生产 Tree gate 在隔离 Canary 期间保持关闭。

Phase 5 根据真实 JXA、Ledger fsync、exact readback、客户端/Tunnel 时限和 replay
证据冻结正式生产节点上限。候选上限不得自动转为生产上限。

### Phase 6：正式启用

必须再次独立授权。只有代码、测试、客户端确认、Canary、部署与状态文档全部同步后，
才允许 enable Tree gate。

## V5 后续升级保留空间

本节只冻结架构接缝，不实现 dormant runtime，不向 public Schema 发布无作用字段。

原则：

```text
留缝，不预建；可升级，不泛化。
```

### Prepared Authorization

未来高保证模式可以增加专用 prepare/commit，但它用于绑定用户确认与 exact tree
payload，不提供事务原子性，也不消除 partial、unknown、TOCTOU 或 timeout。

未来 prepare 必须复用：

- `CanonicalCreateTaskTreePayload`；
- immutable `TreeExecutionPlan`；
- 同一个 versioned fingerprint；
- 同一个 commit execution path；
- commit 时 fresh destination/Tag revalidation；
- 逐节点 Ledger、readback 和失败语义。

未来约束：

```text
prepare payload hash === commit payload hash
```

不一致时返回：

```text
prepared_payload_mismatch
mayHaveWritten=false
retrySafe=false
```

并要求重新 prepare。

Preparation store 必须与 mutation Ledger 分离：

```text
create-task-v1/
├── records/
├── tree-records/
├── tree-preparations/   # 仅未来实现时创建
└── mutation.lock
```

prepare 不持有 mutation lock，不创建永久 mutation tombstone。store 只保存随机
`preparationId`、payload hash、schema/fingerprint version、production profile 和 bounded
expiry，不保存 Task name、note、Tag ID、destination ID 或完整树正文。

未来 commit 应重新提交完整树和 `preparationId`，服务端重新 canonicalize 后比较 hash。
不采用只提交 opaque token 并由服务端保存完整任务正文的方案。

如果未来向 wire contract 增加 authorization metadata，只允许位于 `tree` 子对象内，
且在真实实现前不得提前发布。例如未来可能是：

```ts
tree: {
  rootNodeId: string;
  nodes: CreateTaskTreeNode[];
  authorization: {
    kind: "prepared";
    preparationId: string;
  };
}
```

prepared authorization 必须绑定 `create_task`、tree branch、payload fingerprint、版本、
expiry 和 `personal-production` Profile，不能用于 Project、Tag、edit、move 或其他
mutation，不能演化为 generic prepare token。

考虑升级 prepare/commit 的证据条件：

- 客户端无法清晰展示完整树、destination 或每节点 Tag；
- 展示给用户的树与真实 Tool args 出现不一致；
- AI 经常生成或实质修改树；
- 中型树无法通过一次复述可靠检查；
- 移动端无法有效审阅嵌套结构；
- transparent retry 无法稳定保持 payload 和 key；
- 实际发生一次确认内容与创建内容不一致。

前两项是单阶段正式 enablement 的阻塞条件。

### Multi-Root Forest

V5 首期只允许单根树。未来如果出现真实、重复的“多个并列根节点一次创建”需求，可以
设计 V5 后续扩展，但必须单独评审：

- forest 的确认 UI；
- 每个 root 是否共享同一 external destination；
- root order；
- partial 恢复和逐 root replay；
- public Schema 发布能力；
- latency 上限。

不得通过允许 `parentNodeId` 缺失来静默把单根树变成 forest。

### 更大规模与异步执行

20 节点以上或超过同步调用实测时限的需求，不得通过简单提高上限实现。未来应先评审：

- 更小批次是否足够；
- 是否需要 prepared authorization；
- 是否需要独立、可查询状态的异步 job contract；
- 断开连接后用户如何获取状态；
- job 是否仍能保持 request-scoped、非 generic mutation 边界。

本 ADR 不预建 job store、polling Tool 或 background executor。

### 仍需独立设计的能力

以下能力即使与树创建相邻，也不因 V5 获得授权：

- empty Action Group；
- existing leaf Action 转为 Action Group；
- existing Task reparent；
- 多 external destinations；
- repeat、notifications；
- Tree edit、delete、complete；
- Project 或 Tag 创建；
- generic batch CRUD。

## 备选方案

### 新增 `create_task_tree` Tool

已拒绝作为首期方案。它会增加第二个 production mutation Tool、客户端路由和授权
歧义，并形成两套创建语义。只有未来证明单一 public contract 无法可靠发布时，才能在
新的 ADR 中重新评估。

### 复用 `batch_add_items`

已拒绝。legacy batch 不满足 V4 safety contract，也不因存在于 `upstream-full` 自动获得
进入 `personal-production` 的授权。

### 单次 JXA 创建整棵树

已拒绝。Node 服务无法在每个节点创建后持久化 task ID；中途断开会把多个节点同时变成
unknown。JXA 直接写 Ledger 又会破坏分层和完整性边界。

### 自动回滚已创建节点

已拒绝。回滚需要 delete mutation，会扩大 permitted mutation set；回滚自身也可能失败
并制造更复杂的不确定状态。

### 相同 key 自动继续未完成节点

已拒绝。用户无法可靠区分 replay 与新 write，且 unknown 节点可能已创建。相同 key 在
任何 mutation dispatch 后只用于 replay。

### 公开声明 `kind: action_group`

已拒绝。OmniFocus kind 由当前 children facts 决定；新 Parent 在首个 child 前仍是 leaf。
公开声明不能替代写后结构验证。

### 首期强制 prepare/commit

当前未选择。它能加强确认与 payload 的绑定，但不能提供原子性或消除 timeout、partial、
unknown 和 TOCTOU。首期先验证小型单阶段树的 UI 与 payload 一致性，同时保留专用升级
接缝。

### 将 `prepared` 加入 Tree Ledger

已拒绝。prepare 不发生 mutation，不应占用永久 tombstone 或 mutation lock；未来应使用
独立、最小化、无任务正文的 preparation store。

## 影响

正面影响：

- 在不增加 Tool 数量的情况下支持受控多任务和 Action Group 层级创建；
- 每次 JXA 的未知范围最多限制为一个节点；
- V4 records、public behavior 和 production gate 可以独立保持稳定；
- Action Group 状态与 OmniFocus 真实 children facts 一致；
- partial、unknown 和 replay 保留逐节点证据；
- 同一个全局锁防止 V4/V5 并发 mutation；
- canonical plan 和 fingerprint 为未来 prepared authorization 提供稳定接缝；
- 没有预建 generic token、generic executor 或 dormant mutation surface。

代价与权衡：

- 一个树请求需要多次 JXA、fsync 和 exact readback，延迟显著高于单任务；
- 已创建节点不自动回滚，可能留下 stranded leaf；
- public raw shape 是 V4/V5 superset，branch relation 需要 runtime parser 再保证；
- Tree Ledger、逐节点状态机和 replay 明显增加实现与测试复杂度；
- 单根限制不能覆盖多个并列根任务的一次性创建；
- 单阶段授权仍依赖客户端展示和用户确认与真实 payload 保持一致；
- 生产节点上限必须由实测决定，可能明显低于绝对上限 20。

## 未来复审条件

出现以下任一情况时，必须在扩大能力前重新评审：

- Phase 0 证明 optional `tree` 或 `createdTree` 无法可靠发布；
- 端到端 latency 或 disconnect 行为无法支持同步单调用；
- 客户端展示与真实 Tool args 无法可靠绑定；
- 同一 explicit key 无法在透明 retry 中稳定复用；
- 用户需要多根 forest、空 Action Group 或 existing leaf promotion；
- partial replay 无法逐节点恢复可信 evidence；
- shared lock 改造导致 V4 行为或 tombstone 兼容性漂移；
- 真实使用出现确认内容与创建内容不一致；
- 生产实际需要超过已验证规模边界。

任何复审都必须继续保持：显式用户授权、有限 mutation set、strict contract、canonical
identity、shared lock、durable idempotency、exact readback、fail-closed、隐私受限审计，
以及 `mayHaveWritten` / `retrySafe` 语义。

## 本 ADR 实施边界确认

截至 Phase 2 完成：

- 未修改 `create_task` public Schema；
- 未增加 Tree feature flag；
- 已实现但未发布 Tree Ledger version 2；未创建 preparation store；
- 已实现不可达 TreeService、fixed single-node primitive、strict observation/verifier、
  crash/abort/replay internals，但没有 production handler/registration/default executor；
- 未执行真实 OmniFocus read 或 mutation；
- 未部署、未 Reload、未运行 Canary；
- 当前生产能力仍为 V4 单任务创建。
