# `create_task` Tree V5 Phase 2 实现证据

## 结论

Phase 2 已在批准边界内完成，可以提交 Phase 3 前的独立设计/安全评审；本结论不授权
进入 Phase 3。

本轮实现 registration-unreachable 的整树单锁 TreeService、专用 `batchParent`
provenance、single-node primitive contract 与 fixed JXA source、strict bounded
observation、四层 verifier、crash normalization、abort safe boundary 和 read-only replay。
所有测试只使用 deterministic fake primitive/reader；没有执行真实 OmniFocus read 或
mutation，没有部署、Reload、Tunnel、App Refresh 或 Canary。

## ADR 与计划冻结

ADR-007 与 Phase 2 计划已同步以下最终语义：

- 一次 TreeService 从 namespace claim/reservation 到安全 batch state 只持有一次现有
  `mutation.lock`；
- 任一 dispatch 后的 crash/replay 都不能继续创建后续节点；
- 中途 `verification_failed` 可以包含 `not_attempted`，恢复完整已创建前缀后仍只能是
  `partial_success`；
- cancel 在 dispatch 后必须先完成当前 primitive-result 与已知 Task ID readback
  checkpoint；
- `batchParent` 只能从当前 v2 Ledger + key/fingerprint + frozen plan + semantic hash +
  verified state/task ID 派生；
- fixed primitive 不读 Ledger、不循环 nodes、不 cleanup/delete/retry/fallback；
- observation 只在内存中存在，初次 Parent structure 使用 exact direct-child set + order。

计划见
[`PHASE2_CREATE_TASK_TREE_V5_IMPLEMENTATION_PLAN.md`](./PHASE2_CREATE_TASK_TREE_V5_IMPLEMENTATION_PLAN.md)。

## 新增文件

| 文件 | 职责 |
|---|---|
| `src/domain/taskCreation/createTaskTreeProvenance.ts` | 派生并标记不可伪造的 `VerifiedBatchParentPlacement` |
| `src/domain/taskCreation/createTaskTreeNodePrimitive.ts` | strict single-node request/result wrapper；只接受显式 executor |
| `src/utils/omnifocusScripts/createTaskTreeNode.js` | JSON/Base64 fixed source；四种 placement 与 adjacent validation |
| `src/domain/taskCreation/createTaskTreeObservation.ts` | strict bounded、内存-only observation contract |
| `src/domain/taskCreation/createTaskTreeVerifier.ts` | field/group/structure/final verifier |
| `src/domain/taskCreation/createTaskTreeCrashRecovery.ts` | 纯 crash state classification |
| `src/domain/taskCreation/createTaskTreeService.ts` | 整树单锁逐节点编排、abort、aggregation 与 read-only recovery |
| `src/domain/taskCreation/createTaskTreeProvenance.test.ts` | provenance 各维 mismatch 与 capability 防伪 |
| `src/domain/taskCreation/createTaskTreeNodePrimitive.test.ts` | strict phase/result、context drift、Tag 与 fixed source 静态证明 |
| `src/domain/taskCreation/createTaskTreeObservation.test.ts` | observation strictness、bounds 与 malformed input |
| `src/domain/taskCreation/createTaskTreeVerifier.test.ts` | 四层 verifier、exact set/order 与 failure scope |
| `src/domain/taskCreation/createTaskTreeCrashRecovery.test.ts` | crash recovery decision matrix |
| `src/domain/taskCreation/createTaskTreeService.test.ts` | 整锁、全部 crash boundary、abort、replay 与 failure injection harness |
| `src/domain/taskCreation/createTaskTreePhase2Isolation.test.ts` | public Schema/registration/instructions/flag 隔离证明 |

## 修改文件

| 文件 | Phase 2 修改 |
|---|---|
| `docs/architecture/decisions/ADR-007-controlled-create-task-tree-v5.md` | 冻结 Phase 2 锁、crash、abort、provenance、primitive 与 observation 语义 |
| `src/domain/taskCreation/createTaskTreeLedger.ts` | 允许安全的 mid-tree `verification_failed + not_attempted`；支持 batch-scope mismatch |
| `src/domain/taskCreation/createTaskNamespaceClaim.ts` | v2 persisted invariant 同步中途 verification shape |
| `src/domain/taskCreation/createTaskTreeReplay.ts` | 不完整计划只能 read-only 恢复为 partial，完整计划才可 verified |
| 对应 Ledger/replay tests | 覆盖合法/非法中途状态及完整性门槛 |
| `docs/PROJECT_STATUS.md` | 记录 Phase 2 已完成但仍未发布 Tree public contract |

此前已接受的 Phase 0/1 文件与 V4 shared-lock/cross-namespace 修改继续保留；本轮未改动
用户无关的 `docs/integration/OMNIFOCUS_TASK_ANALYSIS_GUIDE.md`。

## TreeService 执行顺序

```text
withGlobalLock（唯一一次）
  -> read Tree namespace
  -> reserve（内部按 records/ -> tree-records/ 检查 collision）
  -> zero-write preflight
  -> batch writing
  -> 对每个 parent-first node：
       mutation_dispatched + fsync
       single-node primitive
       primitive-result checkpoint + fsync
       task_created + Task ID + fsync（如已知）
       strict observation readback
       field_verified + fsync
       Parent group_formed / structure_verified + fsync
       abort safe-boundary check
  -> final full-tree reads/verifier
  -> verified / verification_failed / partial_success / outcome_unknown + fsync
  -> release mutation.lock
```

测试在 reservation、writing、dispatch、primitive return、task_created、field_verified、
final verifier 与 verified checkpoint 实际读取 `mutation.lock`，证明锁始终存在；service
返回后证明 lock file 已释放。节点间没有 `withGlobalLock` 调用。

## Crash 与 abort recovery

| Durable evidence | Recovery | 是否可继续 mutation |
|---|---|---|
| `reserved` + all pending | 同 key 可重新进入 | 是，已证明零写入 |
| `retryable_validation_error` + allowlisted zero-write | guarded retry | 是 |
| `writing` + all pending | `terminal_prewrite_error` | 否；明确零写入 |
| `mutation_dispatched` 无可信 result | current `outcome_unknown`，remaining `not_attempted` | 否 |
| primitive success 后、`task_created` fsync 前 crash | 同上 | 否 |
| `task_created` 已 fsync | 标准化为 `verification_failed` 后只读恢复 | 否 |
| `field_verified` prefix + pending | `partial_success`，remaining `not_attempted` | 否 |
| all-created、final 未完成 | 只读 verification recovery | 否 |
| `verified` 已 fsync、response loss | verified replay | 否 |

第一 dispatch 前 abort 保持零写入。若 abort 在 batch=`writing` 但尚未 dispatch 的极小窗口
到达，则持久化为零写入 `terminal_prewrite_error`。dispatch 后 signal 不会中断当前
primitive/checkpoint；当前节点完成可信落盘与尽力 readback 后，后续节点转
`not_attempted`。

## `batchParent` provenance

`deriveVerifiedBatchParentPlacement` 同时验证：

- record 是当前 `writing` batch；
- record key hash 与当前 key 相同；
- record payload hash、调用 fingerprint 与 frozen plan fingerprint 相同；
- child ordinal、`parentOrdinal`、parent hash 和 child/parent semantic hash 与 plan 相同；
- Parent state 为 `field_verified | group_formed | structure_verified`；
- `lastVerifiedStage` 与 state 一致；
- durable Task ID 存在且 bounded；
- `expectedProjectId` bounded。

返回 placement 在模块私有 `WeakSet` 中注册并冻结。字段相同的 object spread、structured
clone、public payload、primitive result 或 replay observation 都不能通过
`isVerifiedBatchParentPlacement`，因此不能作为 batch mutation capability。

Project context 固定为：Inbox=`null`、Project=canonical Project ID、existing Parent=fresh
facts 的 Project ID 或 `null`，descendants 全部继承同一值。primitive wrapper 与 field
verifier 都会把 context drift 分类为确定性 failure。

## Single-node primitive contract

wrapper 具有以下边界：

- 无默认 executor，不 import 或构造 `SafeJxaExecutor`；
- request/result 使用 strict exact-key runtime schema；
- malformed/throw/timeout-like exception 保守转为 `phase=unknown`；
- prewrite 只接受冻结 category/reason 组合，Task ID 必须缺失；
- success 必须有 canonical Task ID、exact actual parent/project context 和 exact immediate
  Tag ID set；
- forged `batchParent` 在调用 executor 前以 prewrite schema failure 拒绝。

fixed source 的所有 user text、Tag ID 和 destination ID 只经 JSON payload file 读取并转为
Base64 data；inner executable template 只有一个固定 placeholder。source 在唯一 constructor
boundary 前完成 payload、Project、existing/batch Parent、ancestor、Folder、Tag identity、
Active ancestry 与每节点 mutual exclusion validation。source 不读 Ledger，不遍历 tree
nodes，不包含 cleanup、delete、retry 或 fallback。

Phase 2 build 会按仓库既有 `copy-files` 规则把该 source 复制进 `dist`，但没有任何
production import/handler/registration/default executor 可以调用它。

## Observation 与 verifier

`TreeTaskObservation` 只表达：

- bounded exact Task ID；
- `action | action_group | project_root`；
- `inInbox/projectId/parentId`；
- bounded canonical fields；
- unique immediate Tag IDs；
- ordered unique direct child IDs。

root、placement、fields 全部 `additionalProperties=false`；日期必须是 canonical UTC instant。
Tag set 在 parse 后排序，direct child 顺序原样保留。observation 不进入 Ledger、audit、
error 或 service result。

四层 verifier：

1. field：exact Task ID、fields、date tolerance、Tag set、placement 与 Project context；
2. group：Parent kind、首个已创建 child edge 与 Project context；
3. structure：初次 exact planned direct-child ID set，再验证 sibling order；
4. final：所有节点 field/kind/leaf empty-child 与所有新 Parent structure。

existing external Parent 的既有 child set 不属于 plan nodes，因此不会进入 structure exact-set
断言。verified replay 遇到额外 child/current-state drift 只返回 warning，不改写成功
tombstone。

## Failure classification

| 事实 | Batch/result |
|---|---|
| deterministic prewrite、零历史写入、allowlist | `retryable_validation_error` |
| deterministic prewrite、零历史写入、非 allowlist | `terminal_prewrite_error` |
| deterministic prewrite、已有 created prefix | `partial_success` |
| primitive throw/unknown/malformed result | `outcome_unknown` |
| 已持久化 Task ID、readback 暂不可用 | `verification_failed` |
| field/Tag/placement/kind/edge/set/order mismatch | `partial_success` |
| final reader unavailable | `verification_failed` |
| final deterministic mismatch | `partial_success` |
| verified response loss | verified replay |

internal result 支持 `failureScope=node | parent_structure | tree`、optional `failedOrdinal` 与
`affectedOrdinals`。tree-scope aggregate mismatch 不会虚构 node-level
`verification_mismatch` 或 `failedOrdinal`。

## 测试证据

Phase 2/Tree targeted：

```text
npx vitest run src/domain/taskCreation/createTaskTree*.test.ts
Test Files  11 passed (11)
Tests       119 passed (119)
```

全量回归快照：

```text
npm test
Test Files  82 passed (82)
Tests       1090 passed (1090)
```

另已通过：

- `node --check src/utils/omnifocusScripts/createTaskTreeNode.js`；
- `npm run build`；
- MCP registration 精确 Tool/Schema tests；
- V4 key hash/fingerprint snapshots、version 1 tombstone/atomic write/permissions/stale lock、
  namespace concurrency 与 V4 service regression。

最终交付验证已再次执行 build、全量 tests 与 `git diff --check`，计数与上述记录一致。

## 隐私与隔离检查

- v2 record 仍只保存 hash、ordinal、state/stage、Task ID、result code 与 timestamps；
- TreeService result 只返回 ordinal/state/Task ID 与稳定 code/warning；
- provenance error 不包含 Parent Task ID、正文、Tag 或 destination；
- verifier mismatch 只返回稳定 result code 与 ordinal，不返回 expected/actual private value；
- raw observation 只存在于当前调用内存；
- production source 未 import Phase 2 service/primitive；
- production `create_task` input 不含 `tree`，output 不含 `createdTree`；
- `personal-production` Tool 集合仍为 5 read + `create_task`；
- 未新增 `OMNIFOCUS_CREATE_TASK_TREE_ENABLED` 或其他 Tree flag；
- 没有启动 `/usr/bin/osascript`、OmniFocus、Tunnel、LaunchAgent 或真实 query runner。

## Phase 3 前未决风险

- optional strict `tree`/`createdTree` 的 production MCP Schema 与 relation-aware handler 尚未
  实现；Phase 0 证据不能替代 Phase 3 的 fail-closed surface review；
- Tree gate 名称、gate 顺序、disabled error/audit mapping 仍需 Phase 3 冻结；
- fixed JXA 只做语法/静态/fake contract 验证，尚未在真实 OmniFocus 对象模型上执行；
- actual ChatGPT/Tunnel disconnect 与 timeout 行为留到 Phase 4 禁写验收；
- 正式生产节点上限仍须 Phase 5 受控 Canary 后冻结，Phase 0 候选值 5 不是生产发布值；
- public partial report 从 internal ordinal 映射回用户提供 `nodeId` 时的隐私/audit allowlist
  需在 Phase 3 wire contract 中单独评审。

Phase 2 到此停止。不得自行进入 Phase 3、公开 Schema、真实 OmniFocus、部署或 Canary。
