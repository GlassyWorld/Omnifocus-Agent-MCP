# `create_task` Tree V5 Phase 1 Implementation Plan

> **执行方式：** 本轮由当前 agent 按任务顺序直接实施并在每个边界运行 targeted tests。用户未要求 commit，因此本计划不包含自动提交。

**目标：** 在不发布 Tree public contract、不实现 TreeService/JXA 的前提下，完成纯 Domain、Tree Ledger version 2、共享文件锁和 V4/V5 原子 key claim 基础。

**架构：** Tree 输入先经过 strict internal schema，再生成 canonical payload 和 immutable parent-first execution plan；Tree Ledger 只持久化脱敏证据。V4 Ledger 与 Tree Ledger 复用提取后的 `GlobalCreateTaskMutationLock`，并在持锁期间由专用双 namespace guard 完成检查与 reservation。

**技术栈：** TypeScript、Zod 3、Node.js `fs/promises`、SHA-256、Vitest。

## 全局约束

- 不修改 production `create_task` public input/output Schema、Tool description、Server Instructions 或注册 surface。
- 不新增 Tree feature flag，不实现 TreeService 或任何 JXA primitive。
- V4 persisted version 1、key hash、payload fingerprint、lock path/权限/timeout/stale recovery 保持不变。
- `TREE_ABSOLUTE_DESIGN_NODE_LIMIT=20` 与 `TREE_PHASE0_CANDIDATE_CANARY_NODE_LIMIT=5` 只作为内部常量。
- Tree record 不保存 name、note、原始 nodeId、Tag ID、destination ID 或 path。
- 不执行真实 OmniFocus read/mutation，不部署，不进入 Phase 2。

## 文件结构

- `src/domain/taskCreation/createTaskTreeConstants.ts`：集中保存 Phase 1 规模与 fingerprint version 常量。
- `src/domain/taskCreation/createTaskTreeSchemas.ts`：registration-unreachable strict internal schema 与类型。
- `src/domain/taskCreation/createTaskTreeTopology.ts`：nodeId、parent-first、depth、sibling order 和 immutable plan。
- `src/domain/taskCreation/createTaskTreeCanonicalizer.ts`：defaults、UTC date、Tag 排序、canonical payload 与 semantic fingerprint。
- `src/domain/taskCreation/createTaskTreeLedger.ts`：version 2 record、transition guards、atomic persistence 和 evidence aggregation。
- `src/domain/taskCreation/createTaskTreeReplay.ts`：纯 read-only verification recovery 计算。
- `src/domain/taskCreation/globalCreateTaskMutationLock.ts`：从 V4 Ledger 原样提取 shared filesystem lock。
- `src/domain/taskCreation/createTaskNamespaceClaim.ts`：仅限 V4/V5 的双 namespace inspection、claim decision 与隐私安全错误。
- `src/domain/taskCreation/createTaskLedger.ts`：改为复用 shared lock，并在 V4 reservation 前调用 guard；version 1 wire record 不变。

---

### Task 1：ADR 最终修订

**文件：**

- 修改：`docs/architecture/decisions/ADR-007-controlled-create-task-tree-v5.md`

- [x] 将双 namespace collision 改为 `ledger_invariant_failed.namespace_collision`。
- [x] 冻结节点 `verification_failed` 的 `lastVerifiedStage` 和 read-only recovery 闭环。

### Task 2：Tree strict Domain 与 immutable plan

**文件：**

- 新增：`src/domain/taskCreation/createTaskTreeConstants.ts`
- 新增：`src/domain/taskCreation/createTaskTreeSchemas.ts`
- 新增：`src/domain/taskCreation/createTaskTreeTopology.ts`
- 新增测试：对应 `*.test.ts`

**接口：**

- `createTaskTreeInputSchema.parse(raw)` 返回只包含 V5 tree branch 的 strict internal input。
- `buildTreeExecutionPlan(input)` 返回递归冻结的 `Readonly<TreeExecutionPlan>`。
- plan node 固定包含 `ordinal`、`parentOrdinal`、`depth`、`siblingOrdinal`、`expectedChildOrdinals` 与 derived `expectedKind`。

- [x] 先写 nodeId、唯一性、大小写、forward reference、orphan、cycle、depth、20 节点和 sibling order 失败测试。
- [x] 实现 strict schema 与 topology validator。
- [x] 验证 plan 不重排 public parent-first/sibling order，且返回对象不可修改。

### Task 3：Canonical payload 与 fingerprint

**文件：**

- 新增：`src/domain/taskCreation/createTaskTreeCanonicalizer.ts`
- 新增测试：`src/domain/taskCreation/createTaskTreeCanonicalizer.test.ts`

**接口：**

- `canonicalizeCreateTaskTreeInput(input)` 返回 canonical root/nodes，日期为 UTC instant、defaults 显式化、每节点 Tag IDs code-unit sort。
- `fingerprintCreateTaskTreePlan(plan)` 使用独立 versioned namespace 计算 SHA-256。
- `hashTreeNodeId(nodeId)` 和 `hashTreeNodeSemantics(node)` 仅为 Ledger 生成脱敏 hashes。

- [x] 先写日期/default/Tag sort 与等价 payload hash 稳定测试。
- [x] 实现 canonicalizer 和 versioned fingerprint。
- [x] 证明 nodeId、ordinal、topology、sibling order、destination 和每个节点字段变化都会改变 fingerprint。

### Task 4：Shared lock 与 namespace claim

**文件：**

- 新增：`src/domain/taskCreation/globalCreateTaskMutationLock.ts`
- 新增：`src/domain/taskCreation/createTaskNamespaceClaim.ts`
- 修改：`src/domain/taskCreation/createTaskLedger.ts`
- 修改/新增测试：`createTaskLedger.test.ts`、`createTaskNamespaceClaim.test.ts`

**接口：**

- `GlobalCreateTaskMutationLock.withLock(operation)` 保持现有 lock 行为。
- `inspectCreateTaskNamespaces(stateDirectory, keyHash)` 严格读取 version 1/2 record。
- V4 `CreateTaskLedger.reserve` 在同一 `withGlobalLock` 临界区内检查两个 namespace 并决定 existing/reserve/conflict/invariant。

- [x] 用现有 V4 tests 锁定 path、0600、timeout 和 stale recovery。
- [x] 提取 lock，不改变 V4 constructor/service 调用方式。
- [x] 覆盖 none/V4-only/V5-only/both/corrupt/version/checksum 和 V4/V5 并发。
- [x] 验证 collision error 不包含原始 key 或任何 payload identity。

### Task 5：Tree Ledger version 2 与 transition guards

**文件：**

- 新增：`src/domain/taskCreation/createTaskTreeLedger.ts`
- 新增测试：`src/domain/taskCreation/createTaskTreeLedger.test.ts`

**接口：**

- `CreateTaskTreeLedger.reserve(keyHash, payloadHash, nodeEvidence)` 在 shared lock 内原子 claim。
- `transitionBatch`、`transitionNode` 只接受 ADR 冻结边；
  `retryPrewriteNode(keyHash, payloadHash, ordinal)` 原子验证同 fingerprint 和全部 retry guards。
- `read` 验证 version、checksum、key、state、stage 和 evidence invariants。
- `aggregateTreeLedgerEvidence(record)` 计算 mayHaveWritten、unknown、最终证据等级和 replay eligibility。

- [x] 写全量合法/非法 batch 与 node transition tests。
- [x] 实现 version 2 atomic temp-write/fsync/rename/directory-fsync。
- [x] 覆盖 retryable prewrite 全部 guard、checksum、unknown version、permissions 与隐私。

### Task 6：Read-only replay recovery

**文件：**

- 新增：`src/domain/taskCreation/createTaskTreeReplay.ts`
- 新增测试：`src/domain/taskCreation/createTaskTreeReplay.test.ts`

**接口：**

- `calculateReadOnlyTreeRecovery(record, observations)` 只产生合法 Ledger transitions，不接收 primitive callback。
- unavailable 保持 node/batch `verification_failed`；deterministic mismatch 产生 node `verification_mismatch` 和 batch `partial_success`；完整证据仅在 leaf/parent 全部达到要求后产生 batch `verified`。

- [x] 写 field/group/structure/mismatch/unavailable 和 mixed-node recovery tests。
- [x] 实现纯函数并证明它不能请求或描述任何 mutation。
- [x] 验证 batch 不会在节点仍为 `verification_failed` 时变为 `verified`。

### Task 7：V4 regression、Phase 1 证据与停止

**文件：**

- 修改：`docs/design/create-task/PHASE0_CREATE_TASK_TREE_V5_EVIDENCE.md`，标记 superseded collision 语义。
- 新增：`docs/design/create-task/PHASE1_CREATE_TASK_TREE_V5_EVIDENCE.md`

- [x] 运行所有 targeted tests。
- [x] 运行 `npm run build`、`npm test`、`git diff --check`。
- [x] 比较生产 `createTask.ts`、registration、Tool descriptions、Server Instructions 与 JXA primitive 路径，证明未修改。
- [x] 扫描 Tree records/fixtures，证明不含任务正文或目标 identity。
- [x] 记录未决风险并停止，不进入 Phase 2。
