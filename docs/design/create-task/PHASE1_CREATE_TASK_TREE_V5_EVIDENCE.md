# `create_task` Tree V5 Phase 1 实现证据

## 结论

Phase 1 已在授权边界内完成，可以提交 Phase 2 前的独立设计评审；本结论不授权进入
Phase 2。

本轮实现纯 Domain、Tree Ledger version 2、共享文件锁、V4/V5 双 namespace key
claim guard 和 read-only recovery calculation。没有修改 production `create_task` public
input/output Schema、Tool description、Server Instructions 或注册 surface；没有新增
Tree feature flag、TreeService 或 JXA；没有执行真实 OmniFocus read/mutation、部署、
Reload、Tunnel、App Refresh 或 Canary。

## ADR-007 最终修订

本轮冻结两项更正：

1. 双 namespace 同 key 不再复用 `write_disabled`，而是返回独立错误：

   ```text
   code=ledger_invariant_failed
   reason=namespace_collision
   mayHaveWritten=true
   retrySafe=false
   ```

   该错误不创建、删除、合并或修复 record，不返回 payload、任务正文、Tag、destination
   identity、原始 key 或 key hash。handler audit 的稳定 result code 为
   `ledger_invariant_failed.namespace_collision`。

2. node `verification_failed` 增加闭合的 read-only recovery：

   ```text
   verification_failed
     -> field_verified
     -> group_formed
     -> structure_verified
     -> verification_mismatch
   ```

   node record 持久化 `lastVerifiedStage`。只有所有 leaf 达到 `field_verified`、所有预期
   Parent 达到 `structure_verified`，并且不存在 failed/mismatch node 时，batch 才能进入
   `verified`。

## Domain 架构

Phase 1 内部数据流为：

```text
registration-unreachable strict Tree schema
  -> canonical root/node fields
  -> topology validation
  -> deeply frozen TreeExecutionPlan
  -> versioned semantic fingerprint
  -> privacy-safe Tree Ledger node evidence
```

模块职责：

| 文件 | 职责 |
|---|---|
| `createTaskTreeConstants.ts` | 集中定义绝对设计上限 20、Phase 0 候选 Canary 上限 5、深度/Tag/note/JSON 限制和 fingerprint namespaces |
| `createTaskTreeSchemas.ts` | registration-unreachable strict V5 internal schema；复用 V4 单节点字段语义但不发布 Tool contract |
| `createTaskTreeCanonicalizer.ts` | trim/default、UTC date instant、逐节点 Tag code-unit sort、fingerprint 与 Ledger hash evidence |
| `createTaskTreeTopology.ts` | nodeId、唯一性、parent-first、orphan/cycle、深度、ordinal、parentOrdinal、siblingOrdinal、expected kind 和 immutable plan |
| `createTaskTreeReplay.ts` | 只消费 Ledger evidence 和 verifier observations 的纯 read-only recovery decision |

`TreeExecutionPlan` 保留 public parent-first 顺序，不重排 sibling。fingerprint 使用独立
namespace `create_task:v5:tree:1`，覆盖 destination、nodeId、ordinal、topology、sibling
order、canonical fields、UTC dates 和 sorted Tag IDs。warning、Task ID、display path、
runtime latency 和 read snapshot 不进入 fingerprint。

内部规模常量明确分离：

```ts
TREE_ABSOLUTE_DESIGN_NODE_LIMIT = 20;
TREE_PHASE0_CANDIDATE_CANARY_NODE_LIMIT = 5;
```

strict internal validator 使用绝对设计上限 20；候选 Canary 值没有进入 production Tool
Schema，也没有被解释为生产上限。

## Tree Ledger version 2

Tree Ledger 目录保持为：

```text
create-task-v1/
├── records/          # V4 version 1，格式不变
├── tree-records/     # V5 version 2
└── mutation.lock     # V4/V5 shared
```

version 2 record 只持久化：

- key hash、semantic payload hash、batch state；
- node ordinal、parent ordinal、sibling ordinal、expected kind；
- nodeId hash、parentNodeId hash、node semantic hash；
- node state、`lastVerifiedStage`、Task ID、result code；
- timestamps、replay deadline、version 和 checksum。

不持久化 name、note、原始 nodeId、Tag ID、destination ID、Project/Parent/Folder name 或
path、完整 payload 或 `TreeExecutionPlan`。

写入继续使用 `0600` temporary file、file fsync、atomic rename、target `0600` 和 directory
fsync；state directory 与 `tree-records/` 为 `0700`。reader 会验证 version、checksum、
strict record keys、hash、node ordinal/parent hash、sibling ordinal、Task ID uniqueness、
state/stage 组合和 batch invariants。未知 version、checksum 错误、额外敏感字段或非法
state shape 均以 `ledger_invariant_failed` fail closed。

所有 batch/node 合法边均由显式 transition matrix 冻结；测试逐对验证完整矩阵，并对
以下附加 guard 单独覆盖：

- `verified` 必须具有完整 leaf/Parent evidence 和 replay deadline；
- batch `verification_failed` 必须所有 Task ID 已知且没有 outcome unknown；
- batch `outcome_unknown` 必须存在对应 unknown node；
- retryable prewrite 必须同 fingerprint、allowlisted reason、零 Task ID、零 unknown；
- `verification_failed -> partial_success` 必须已有 deterministic node mismatch；
- read-only recovery 只在 batch=`verification_failed` 下提升 node evidence。

## Shared lock 与 cross-namespace guard

`GlobalCreateTaskMutationLock` 从 V4 Ledger 原样提取以下行为：

- path 仍为 `<stateDirectory>/mutation.lock`；
- lock file `0600`；
- timeout 默认值、poll、stale lock 判定和 dead-PID recovery 不变；
- lock 竞争仍返回 `duplicate_request.in_progress`、`mayHaveWritten=false`；
- operation 结束后关闭并删除 lock。

lock 使用 async context assertion，V4/V5 `reserve` 在未持有该 shared lock 时会以
`ledger_invariant_failed.mutation_lock_not_held` 拒绝。context 在 lock release 前标记失效，
避免未等待的异步 continuation 在解锁后继续 claim。

每个 reservation 的临界区固定为：

```text
acquire mutation.lock
  -> read records/<keyHash>
  -> read tree-records/<keyHash>
  -> validate version/checksum/state
  -> decide same-branch / conflict / invariant / reserve
  -> atomic reserve when needed
release mutation.lock
```

不存在 check 与 reservation 之间的解锁窗口。测试覆盖：

- 两处均不存在；
- V4-only 与 V5-only；
- same branch same/different fingerprint；
- other branch 纯写前与可能写入状态；
- 两处同时存在；
- unknown version、corrupt checksum、illegal transition/shape；
- V4/V5 并发 reservation，最终只产生一个 record。

双 namespace invariant 不执行修复；测试比较前后文件仍存在，且 error/audit 中没有原始
key、key hash 或 payload identity。

## V4 compatibility 证据

V4 compatibility tests 冻结并证明：

- persisted record 顶层仍精确为 `version=1`、`record`、`checksum`；
- `records/` 和已有 tombstone 不迁移、不重写、不删除；
- `hashIdempotencyKey` 对固定输入的 SHA-256 snapshot 未变化；
- V2 Inbox/Project、V3 tagged、V4 Parent/Parent+Tag 四类 semantic fingerprint snapshot
  未变化；
- 无 Tree record 时，现有 V4 Inbox/Project/Tag/Parent service、replay、verification、
  protocol 和 registration tests 保持通过；
- lock path、`0600`、timeout error、serialization 和 stale dead-PID recovery 保持通过；
- `personal-production` 仍为精确五个 read Tool 加唯一 mutation Tool `create_task`，无
  Resources。

## 测试与验证

2026-07-25 本轮最终验证：

- Phase 1 + V4 targeted：25 个 test files、292 项测试通过；
- `npm test`：75 个 test files、1018 项测试通过；
- `npm run build`：退出码 0；
- `git diff --check`：退出码 0；
- 新建文件另以 `git diff --no-index --check` 检查，无 whitespace error。

所有 Ledger/lock tests 只使用 `mkdtemp` 临时目录；Domain tests 使用纯内存对象；MCP
tests 使用 fake service 或 `InMemoryTransport`。没有真实 OmniFocus、JXA、Tunnel 或网络
调用。

## 隐私与不可达性检查

静态依赖检查确认：

- `src/serverRegistration.ts`、`src/tools/definitions/createTask.ts` 和
  `src/serverInstructions.ts` 不 import 任何 `createTaskTree*` 模块；
- production Tool schema 仍不包含 `tree`，success output 仍不包含 `createdTree`；
- `src/tools/primitives/` 没有新增或修改 Tree/JXA primitive；
- 没有 `OMNIFOCUS_CREATE_TASK_TREE_ENABLED` 实现或配置；
- Phase 1 模块没有 `osascript`、OmniFocus executor、Tool registration 或 deployment
  dependency。

隐私测试从真实 version 2 fixture 检查 persisted JSON，并以带有效 checksum 的额外
`name` 字段做负向测试。record 中不出现任务名称、note、原始 nodeId、Tag ID、
destination ID 或 path；reader 会拒绝未冻结字段。

## Phase 2 前未决问题

进入 Phase 2 前仍需明确：

1. TreeService 如何把一次 read-only recovery decision 的多个 node transitions 和最终
   batch transition 按 crash-safe 顺序持久化；Phase 1 没有引入跨多次 fsync 的事务假象。
2. fixed single-node Tree primitive 的 exact prewrite/postwrite structured result，以及
   `batchParent` provenance 如何由 Ledger ordinal 和 task map 绑定。
3. field、Tag、kind、edge、direct-child set 和 sibling order verifier 的 observation 类型，
   以及 aggregate mismatch 如何映射 `failureScope`。
4. process crash 位于 JXA dispatch、Task ID persist、node verification 和 final batch
   transition 之间时，TreeService 应选择 unknown、partial 或 read-only recovery 的精确
   分支。
5. Phase 2 仍只能 registration-unreachable；真实 JXA/OmniFocus、ChatGPT/Tunnel、public
   Schema、feature flag、部署和 Canary 均需后续独立授权。

Phase 1 在此停止。
