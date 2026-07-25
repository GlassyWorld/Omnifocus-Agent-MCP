# `create_task` Tree V5 Phase 0 风险验证证据

## 结论

Phase 0 本地风险验证通过，可以把 ADR-007 提交下一次独立评审；本结论不授权进入
Phase 1。

本轮只修订 ADR-007，并增加 registration-unreachable、mutation-incapable 的本地实验
代码与测试。未修改生产 `create_task`、`src/serverRegistration.ts`、生产 Tool surface、
feature flag 或部署配置；未连接、读取或写入真实 OmniFocus，也未经过 ChatGPT 或
Tunnel。

候选 Canary 上限冻结为 **5 个总节点**，包含根节点。该值只用于未来 Phase 5 的首轮
受控 Canary 设计，不是正式生产上限，也不授权 Canary。正式生产上限必须在 Phase 5
根据真实 JXA、Ledger fsync、exact readback、客户端/Tunnel timeout 和 replay 证据重新
冻结，并且不得超过 ADR 的 20 节点绝对上限。

## ADR 冻结结果

ADR-007 已明确冻结：

- V4 `records/` 与 V5 `tree-records/` 在同一 shared mutation lock 内执行 reservation 前
  双 namespace collision guard；另一 branch 已有同 key 时返回
  `idempotency_conflict`。2026-07-25 Phase 1 最终修订将双 namespace 同时存在的错误从
  Phase 0 候选语义更正为独立的
  `ledger_invariant_failed.namespace_collision`（`mayHaveWritten=true`）；
- `prewrite_failed -> mutation_dispatched` 只允许同 fingerprint、零已写入、零 unknown、
  batch=`retryable_validation_error` 且 reason 属于 allowlist 的同 key retry；
- batch `verification_failed` 只表示 mutation outcome 与 Task ID 均已知、但 readback 或
  final verifier 暂时不可用；replay 只读恢复到 `verified` 或确定性的
  `partial_success`；
- partial 定位为 `failureScope: node | parent_structure | tree`，仅 node scope 强制要求
  `failedNodeId`；
- 全树 unique Tag 预验证只处理 identity、Active 和 ancestry；mutual exclusion 与 exact
  Tag set 按节点独立验证；
- Phase 0 只使用本地 SDK/protocol 与 deterministic fake；ChatGPT/Tunnel 移至
  Phase 3/4，正式生产节点上限移至 Phase 5；
- 初次 full-tree verification 要求每个新 Parent 的直接 child ID set 与本批次预期集合
  精确相等；只有已经成功的 replay 才允许把额外 child 降级为
  `replayed_current_state_changed` warning。

同时更正 unknown error 的公开 code 为 `outcome_unknown`，不再与可恢复的
`verification_failed` 共用 code。

## 实验产物与可达性

| 路径 | 用途 | 生产可达性 | 保留计划 |
|---|---|---|---|
| `src/experiments/createTaskTreeV5Phase0/phase0Schemas.ts` | optional V4/V5 superset、strict Schema、relation-aware parser 与纯内存成功/错误结果 | 注册层无 import；无 primitive、Ledger 文件或 JXA 依赖 | 保留到 Phase 1 获批；届时由正式 Domain schema 替代后删除 |
| `src/experiments/createTaskTreeV5Phase0/phase0Harness.ts` | in-memory shared lock、双 namespace、Tree 状态机、fake primitive/verifier 与 replay 模型 | 注册层无 import；不访问文件系统或 OmniFocus | 保留到 Phase 1 获批；正式实现吸收测试语义后删除 |
| `src/experiments/createTaskTreeV5Phase0/phase0Schemas.test.ts` | MCP SDK 1.29 `tools/list`、`callTool`、strictness、V4/V5/错误 roundtrip | 仅 Vitest | 在 Phase 1 contract tests 覆盖同等语义前保留 |
| `src/experiments/createTaskTreeV5Phase0/phase0Harness.test.ts` | 状态转换、collision、recovery、partial/unknown、Tag 与结构验证 | 仅 Vitest | 在 Phase 1/2 正式状态机测试覆盖前保留 |
| `src/experiments/createTaskTreeV5Phase0/phase0Transport.test.ts` | SDK timeout、client disconnect 和服务端记录一致性 | 仅 Vitest、`InMemoryTransport` | 在 Phase 3/4 客户端门禁完成前保留 |

这些模块会被 TypeScript 编译检查，但没有被 `src/serverRegistration.ts`、生产
`create_task` handler 或任何 feature flag 引用。实验 Tool 名
`phase0_create_task_tree_v5` 只在测试进程内注册。

## Schema 与 MCP Protocol 证据

环境：仓库锁定的 `@modelcontextprotocol/sdk` 1.29.0、Zod 3、
`InMemoryTransport`。

本地 `tools/list` 已证明：

- V4 root object 的 `tree` 为 optional；
- 成功 output 的 `createdTree` 为 optional；
- root、tree、node、createdTree node 和 created Task 均发布
  `additionalProperties=false`；
- `tree` 必须包含 `rootNodeId` 与 `nodes`；每个 node 必须包含 `nodeId`、
  `parentNodeId` 与 `name`；
- 公开 wire schema 保持 plain strict `ZodObject`，relation-aware runtime parser 另行执行
  topology、date、Tag uniqueness 和 aggregate limit 检查。

本地 `callTool` 已完成：

- V4 complete success；
- 2、5、10、20 节点 V5 complete success；
- Inbox、Project、existing Parent 三类 root destination；
- root 与 child 的 per-node Tag；
- strict `partial_success` 与 `outcome_unknown` MCP error content；
- V4 input 禁止 `createdTree`、V5 input 要求 `createdTree`，并要求 output node ID set 与
  input tree 精确相等；
- root/tree/node 未知字段、非法 parent-first relation 在 runtime parser 前 fail closed；
- node scope partial 缺少 `failedNodeId` 被拒绝，parent_structure/tree scope 可以省略。

Phase 0 实验测试合计 34 项：Schema/protocol 14 项、状态机 18 项、transport 2 项。

## Ledger、状态转换与 Replay 证据

deterministic harness 证明：

- 2、5、10、20 节点均按 parent-first 顺序完成，成功 replay 的 primitive call count 不
  增加；
- V4/V5 并发 reservation 经过同一 in-memory lock 后只允许一个 branch 创建 record；
- 另一 namespace 已存在同 key 时返回 conflict；双 namespace 已存在时 fail closed；
- allowlisted `query_failed` 在同 fingerprint、零 task ID、零 unknown 时可从
  `prewrite_failed` 重试；不同 fingerprint 冲突，non-allowlisted `tag_inactive` 进入
  terminal prewrite 且 replay 不再 dispatch；
- transient `readback_unavailable` 可在同 key replay 中只调用 verifier 并恢复为
  `verified`；`final_verifier_unavailable` 可根据后续证据转为
  `partial_success(parent_structure)`，两者都不增加 primitive calls；
- 已有节点写入后的确定性 prewrite failure 进入 `partial_success`；unknown primitive
  outcome 进入 `outcome_unknown`；两者 replay 都不会继续写后续节点；
- 在 `mutation_dispatched` 边界中断且无 Task ID 时，replay 转为 unknown；在
  `task_id_persisted` 或 `field_verified` 边界中断且树未完成时，replay 返回 partial；
  所有 Task ID 已持久化时只运行 final verifier；
- 逐节点 replay 中一个 readback unavailable 不会丢失其他节点与未尝试节点的证据；
- global unique Tag facts 可以同时包含 ancestor 与 descendant；同一节点选择两者时由
  per-node mutual-exclusion validator 拒绝，exact Tag set 也按节点判断；
- 初次 direct-child set 出现额外 child 为 `parent_structure` mismatch；成功 replay 才
  返回 current-state-changed warning；缺失 child 或 sibling order 变化仍失败。

## Timeout、Disconnect 与本地耗时

transport probe 在第一个 fake primitive dispatch 后通过 deferred gate 精确暂停：

- SDK request 设置 40 ms timeout 后，client promise 被拒绝且 server handler 收到 aborted
  signal；释放 fake gate 后，server-side 两节点 record 完整进入 `verified`，primitive
  仍只调用两次；
- client 主动 disconnect 后得到同样结果：handler 收到 aborted signal，server-side
  record 保持完整，未发生 duplicate dispatch。

这证明 SDK cancellation signal 会到达 handler，也证明当前实验策略可以在 dispatch 后
继续完成 durable outcome；它不证明真实进程退出、Tunnel 断线或 JXA timeout 的行为。

对每个规模运行 200 次全新 in-memory engine 的本机观测如下。该数据只测 JavaScript
编排开销，不含 Schema roundtrip、磁盘、JXA、OmniFocus 或网络：

| 节点数 | p50 | p95 | max |
|---:|---:|---:|---:|
| 2 | 0.004 ms | 0.014 ms | 0.425 ms |
| 5 | 0.004 ms | 0.012 ms | 0.124 ms |
| 10 | 0.004 ms | 0.008 ms | 0.104 ms |
| 20 | 0.005 ms | 0.008 ms | 0.068 ms |

低耗时只能说明本地编排不是当前瓶颈，不能用于外推真实 mutation latency。

## 候选 Canary 上限

Phase 0 虽证明 20 节点的 Schema、protocol 和纯内存状态机可承载，但没有真实磁盘 fsync、
JXA、OmniFocus readback、ChatGPT 或 Tunnel 时限证据。因此不把 20 直接作为 Canary
规模。

候选 Canary 上限选择 5 个总节点，理由是它已足够在一棵最小树中同时覆盖：

- 根 Action Group；
- 一个嵌套 Action Group；
- 同一 Parent 下的 sibling order；
- leaf Action；
- 多 Parent 的 direct-child exact set 与 aggregate verification。

Phase 5 应从 2 节点最小树开始，只有前一规模完整通过创建、exact readback、Ledger、
audit、无重复、人工清理和双 `not_found` 终检后，才可在同一独立授权范围内增加规模，且
不得超过 5。任何规模的失败或 unknown 都停止，不自动升级规模。

## 未决风险与后续门禁

以下风险不能由 Phase 0 关闭：

- shared lock 当前只验证并发语义，没有验证真实文件锁权限、stale recovery、fsync、
  checksum 或 process crash；
- 未验证真实单节点 JXA primitive、Action Group 形成时点、direct-child collection、
  sibling order 与 exact readback latency；
- 未验证 ChatGPT 对 optional nested Schema 的展示、用户确认质量或参数稳定性；
- 未验证 Tunnel timeout、disconnect、重连和透明 retry；
- SDK abort 到达 handler 后，生产实现应在哪些写前边界停止、在哪些写后边界继续完成
  durable outcome，仍需 Phase 2/3 以正式 Ledger 状态机冻结；
- 成功使用 structured output，partial/verification/unknown 使用 strict JSON error content；
  实际客户端对这些错误报告的保真度仍待 Phase 3；
- 5 节点只是候选 Canary 上限，不是吞吐、可靠性或生产适用性结论。

Phase 1 若获批准，只能实现纯 Domain、Tree Ledger version 2 与 shared filesystem lock，
不得发布 Tree Schema、修改生产 Tool surface、部署、启用 flag 或执行真实 OmniFocus
mutation。当前在此停止。

## 验证命令

```bash
npx vitest run src/experiments/createTaskTreeV5Phase0
npm run build
npm test
git diff --check
```

2026-07-24 最终结果：

- Phase 0 targeted：3 个 test files、34 项测试全部通过；
- `npm run build`：退出码 0；
- `npm test`：69 个 test files、957 项测试全部通过；
- `git diff --check`：退出码 0；新建 ADR、报告和实验目录另以
  `git diff --no-index --check` 检查，无 whitespace error。

本报告中的 micro-benchmark 使用编译后的 Phase 0 harness，以 2/5/10/20 节点分别运行
200 个全新 key；它不访问仓库外部服务或真实 OmniFocus。
