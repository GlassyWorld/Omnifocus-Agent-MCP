# `create_task` Tree V5 Phase 2 实施计划

> 本计划只实施 registration-unreachable、不可由生产注册路径到达、不得连接真实
> OmniFocus 的 Tree internals。Phase 2 完成后停止；公开 Schema、Tree gate、handler、
> deployment、Canary 和 Phase 3 均不在本计划内。

## 目标

在不改变 V4 production surface 的前提下，建立可由 deterministic fake 完整证明的单根
任务树执行内核：整树单锁、逐节点 durability、专用 `batchParent` provenance、strict
single-node primitive contract、bounded observation、分层 verifier、crash normalization、
abort safe boundary 与只读 replay。

## 架构

```text
immutable TreeExecutionPlan + v2 Ledger evidence
  -> CreateTaskTreeService（一次 withGlobalLock）
     -> VerifiedBatchParentPlacement derivation
     -> injected single-node primitive
     -> injected strict observation reader
     -> field/group/structure/final verifier
     -> durable batch classification
```

Phase 2 所有 OmniFocus 边界都通过显式依赖注入。single-node wrapper 没有默认
`SafeJxaExecutor`，service 没有 handler 或 registration consumer；测试只注入内存 fake。

## 全局约束

- `TREE_ABSOLUTE_DESIGN_NODE_LIMIT=20` 保持不变；候选 Canary 上限不进入公开 Schema。
- V4 version 1 record、key hash、fingerprint、lock path/权限/timeout/stale recovery 保持不变。
- 一次 service 执行只获取一次现有 `mutation.lock`，直到安全状态 fsync 完成。
- 任一 dispatch 后的 crash/replay 不得继续后续 mutation。
- Ledger、日志和测试诊断不得保存 name、note、Tag ID、destination identity 或 raw
  observation。
- 不建立 generic batch executor、generic placement resolver、generic mutation registry。
- 不修改 `src/tools/definitions/createTask.ts`、`src/serverRegistration.ts`、
  `src/serverInstructions.ts` 或任何 feature flag resolver。

---

## Task 1：冻结 Ledger 的中途停止与只读恢复

**文件**

- 修改：`src/domain/taskCreation/createTaskTreeLedger.ts`
- 修改：`src/domain/taskCreation/createTaskTreeReplay.ts`
- 修改：`src/domain/taskCreation/createTaskTreeLedger.test.ts`
- 修改：`src/domain/taskCreation/createTaskTreeReplay.test.ts`

**接口**

- `transitionBatch(..., "verification_failed")` 接受“已创建节点均有 Task ID、未 dispatch
  节点为 `not_attempted`”的形状，拒绝 `pending`、`mutation_dispatched`、
  `outcome_unknown` 或无 Task ID 的 created-stage 节点。
- `calculateReadOnlyTreeRecovery` 只接受已创建的 `verification_failed` 节点 observation。
- recovery 在 `not_attempted` 非空时最多返回 `partial_success`；只有完整计划均创建并达到
  required stage 时返回 `verified`。

**步骤**

- [x] 写入中途 `verification_failed + not_attempted`、非法 pending/unknown、完整与不完整
  recovery 的失败测试。
- [x] 最小修改 batch invariant、evidence aggregation 与 recovery decision。
- [x] 运行：`npx vitest run src/domain/taskCreation/createTaskTreeLedger.test.ts src/domain/taskCreation/createTaskTreeReplay.test.ts`。
- [x] 复核 persisted record 仍不包含正文和 destination identity。

## Task 2：专用 `batchParent` provenance

**文件**

- 新增：`src/domain/taskCreation/createTaskTreeProvenance.ts`
- 新增：`src/domain/taskCreation/createTaskTreeProvenance.test.ts`

**接口**

```ts
export interface VerifiedBatchParentPlacement {
  readonly kind: "batchParent";
  readonly parentTaskId: string;
  readonly parentNodeOrdinal: number;
  readonly parentNodeSemanticHash: string;
  readonly expectedProjectId: string | null;
}

export function deriveVerifiedBatchParentPlacement(input: {
  record: TreeTaskLedgerRecord;
  keyHash: string;
  payloadHash: string;
  plan: TreeExecutionPlan;
  childOrdinal: number;
  expectedProjectId: string | null;
}): VerifiedBatchParentPlacement;
```

**步骤**

- [x] 分别为 key、fingerprint、ordinal、topology、semantic hash、state、stage 和 Task ID
  mismatch 写拒绝测试。
- [x] 只允许 `field_verified | group_formed | structure_verified` 且 stage 一致的当前 batch
  Parent 派生 placement。
- [x] 验证返回对象冻结，且 API 不接受 public nodeId、name/path、primitive result 或 replay
  observation 作为 provenance。
- [x] 运行：`npx vitest run src/domain/taskCreation/createTaskTreeProvenance.test.ts`。

## Task 3：strict single-node primitive contract 与 fixed JXA

**文件**

- 新增：`src/domain/taskCreation/createTaskTreeNodePrimitive.ts`
- 新增：`src/domain/taskCreation/createTaskTreeNodePrimitive.test.ts`
- 新增：`src/utils/omnifocusScripts/createTaskTreeNode.js`

**接口**

```ts
export type TreeNodePlacement =
  | { kind: "externalInbox"; expectedProjectId: null }
  | { kind: "externalProject"; projectId: string; expectedProjectId: string }
  | { kind: "externalParent"; parentTaskId: string; expectedProjectId: string | null }
  | VerifiedBatchParentPlacement;

export interface TreeNodePrimitiveExecutor {
  execute(scriptPath: string, payload: unknown): Promise<unknown>;
}

export function createTaskTreeNode(
  request: TreeNodePrimitiveRequest,
  executor: TreeNodePrimitiveExecutor,
): Promise<TreeNodePrimitiveResult>;
```

**步骤**

- [x] 先覆盖 request/result unknown-key、malformed ID、placement context drift、Tag exact set
  与 trusted phase/reason 组合。
- [x] wrapper 只接受显式 executor；不 import/构造 `SafeJxaExecutor`。
- [x] fixed JXA 使用外层 payload file + JSON/Base64 inner data，用户文本不拼入 source；严格
  exact keys；constructor 前完成 destination/Parent/Project/Tag validation。
- [x] source 明确四种 placement，batch Parent 允许 leaf/group 但拒绝 project root、
  completed/dropped/unknown ancestry/project/folder context。
- [x] source 一次只执行一个 `new Task`，不读取 Ledger，不循环 nodes，不 cleanup/delete/
  retry/fallback。
- [x] 运行：`npx vitest run src/domain/taskCreation/createTaskTreeNodePrimitive.test.ts`；测试只用
  fake executor，不调用 `/usr/bin/osascript`。

## Task 4：bounded observation 与四层 verifier

**文件**

- 新增：`src/domain/taskCreation/createTaskTreeObservation.ts`
- 新增：`src/domain/taskCreation/createTaskTreeObservation.test.ts`
- 新增：`src/domain/taskCreation/createTaskTreeVerifier.ts`
- 新增：`src/domain/taskCreation/createTaskTreeVerifier.test.ts`

**接口**

```ts
export const treeTaskObservationSchema: z.ZodType<TreeTaskObservation>;

export interface TreeTaskObservationReader {
  read(taskId: string): Promise<
    | { success: true; observation: TreeTaskObservation }
    | { success: false; reason: string }
  >;
}

export function verifyTreeNodeFields(...): TreeVerificationResult;
export function verifyTreeGroupFormed(...): TreeVerificationResult;
export function verifyTreeParentStructure(...): TreeVerificationResult;
export function verifyFullCreatedTree(...): TreeFinalVerificationResult;
```

**步骤**

- [x] strict schema 覆盖 exact ID、bounded strings/arrays、UTC instant、unique Tag/child IDs、
  unknown field 和 malformed shape。
- [x] field verifier 精确比较 fields、Tag set、placement 和统一 Project context。
- [x] group verifier 证明 Parent kind、首个 child kind/edge；structure verifier 证明 exact
  planned direct-child ID set 与 sibling order。
- [x] final verifier 聚合所有节点，按 `node | parent_structure | tree` 返回 scope，只有唯一
  可归属节点时设置 `failedNodeId`，可返回 `affectedNodeIds`。
- [x] existing external Parent 不进入 direct-child exact-set 断言。
- [x] 运行：`npx vitest run src/domain/taskCreation/createTaskTreeObservation.test.ts src/domain/taskCreation/createTaskTreeVerifier.test.ts`。

## Task 5：crash normalization、abort control 与整锁 TreeService

**文件**

- 新增：`src/domain/taskCreation/createTaskTreeCrashRecovery.ts`
- 新增：`src/domain/taskCreation/createTaskTreeCrashRecovery.test.ts`
- 新增：`src/domain/taskCreation/createTaskTreeService.ts`
- 新增：`src/domain/taskCreation/createTaskTreeService.test.ts`

**接口**

```ts
export function classifyTreeCrashRecovery(
  record: TreeTaskLedgerRecord,
): TreeCrashRecoveryDecision;

export class CreateTaskTreeService {
  constructor(dependencies: CreateTaskTreeServiceDependencies);
  execute(request: CreateTaskTreeExecutionRequest): Promise<CreateTaskTreeInternalResult>;
}
```

`CreateTaskTreeServiceDependencies` 只包含 v2 Ledger、显式 primitive、observation reader、
clock、abort signal 和测试 checkpoint hook；不得包含 MCP handler、production executor 或
name/path resolver。

**步骤**

- [x] 用 failure-injection hook 覆盖 dispatch 无结果、primitive success 后 checkpoint 前、
  task_created 后 readback 前、field_verified 后下一节点前、all-created 后 final 前、verified
  fsync 后 response loss。
- [x] `execute` 最外层只调用一次 `ledger.withGlobalLock`；claim/reserve、每个 node checkpoint、
  readback、final batch transition 都在同一 callback 内。
- [x] existing `writing` record 只做 crash normalization/read-only recovery，永不进入 primitive
  loop；仅 all-pending reserved 或合法 retryable prewrite 可进入 mutation。
- [x] abort 在首 dispatch 前返回零写入；dispatch 后忽略取消直至当前 primitive-result 与
  已知 Task ID readback checkpoint fsync 完成，再把后续转 `not_attempted`。
- [x] mid-tree read unavailable 落 `verification_failed`；verified prefix + remaining plan 落
  `partial_success`；unknown primitive 落 `outcome_unknown`。
- [x] 首个 child 未创建时返回 `stranded_group_stub` evidence，不自动修复。
- [x] 运行：`npx vitest run src/domain/taskCreation/createTaskTreeCrashRecovery.test.ts src/domain/taskCreation/createTaskTreeService.test.ts`。

## Task 6：回归、隐私、证据与停止

**文件**

- 修改：`docs/PROJECT_STATUS.md`
- 新增：`docs/design/create-task/PHASE2_CREATE_TASK_TREE_V5_EVIDENCE.md`
- 必要时修改：Tree/V4 regression test 文件，但不得修改 production handler/registration。

**步骤**

- [x] 增加 static regression，精确证明 `create_task` public input properties、Tool 集合、Tool
  description、Server Instructions 与 Tree flag 均未改变。
- [x] 扫描 Tree Ledger、error/log fixtures，证明不含 name、note、Tag ID、destination ID、
  raw observation。
- [x] 运行 targeted Phase 2 tests 并记录文件数/测试项数。
- [x] 运行 `npm run build`、`npm test`、`git diff --check`。
- [x] 用 `git diff -- src/tools/definitions/createTask.ts src/serverRegistration.ts src/serverInstructions.ts`
  证明 surface 文件无差异；用测试 fake call count 证明没有真实 OmniFocus read/mutation。
- [x] 更新 Phase 2 evidence 与 `PROJECT_STATUS`，记录未决 Phase 3 风险并停止。

## 自检

- 本计划覆盖附件列出的全部 crash persistence boundary、abort boundary、provenance mismatch、
  Project drift、Tag mutual exclusion、observation strictness、四层 verifier、stranded stub、
  replay、隐私和 V4 regression。
- 每个新增模块只有一个职责；single-node primitive 与 TreeService 均未泛化。
- 计划没有 Phase 3/public Schema/feature flag/部署/真实 OmniFocus 步骤。
- 所有步骤均有明确文件、接口与验证命令，不含未决占位项。
