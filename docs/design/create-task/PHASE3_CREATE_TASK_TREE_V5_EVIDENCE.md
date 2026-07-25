# `create_task` V5 Phase 3 证据

## 结论

Phase 3 完成 fail-closed production wire contract。`personal-production` 仍只有五个 read
Tools 与一个 mutation Tool `create_task`，Resources 仍不发布。Tree input/output 已作为
optional strict contract 发布，但 Tree gate 默认关闭，生产注册路径没有可写 Tree runtime。

## Checkpoint

- Phase 0–2 本地 checkpoint：`ed03140 feat: checkpoint create_task tree v5 phase 0-2`
- checkpoint 只包含 Phase 0–2 项目文件；未 push。
- 未跟踪的 `docs/integration/OMNIFOCUS_TASK_ANALYSIS_GUIDE.md` 未修改、未纳入 checkpoint，
  也未纳入 Phase 3 变更。

## Public contract

- root、`tree`、node 与 destination 全部 strict；
- public 总节点数固定 2–5，`tree.nodes` 为 1–4；
- runtime parser 重新验证日期、Tag、note/payload 限制和 parent-first/topology/depth；
- V4 输入禁止 `createdTree`，Tree 输入要求 `createdTree`；
- Tree success 固定根节点在前，其余节点按 canonical ordinal；
- `outcome_unknown` 是独立 error code；partial、verification、unknown 与 expired replay
  均通过严格 public error schema 映射。

## Gate 与 production isolation

执行顺序为 strict/relation parse、canonical plan、global gate、Tree gate、destination gate、
any-node Tag gate、显式注入的 Tree handler service。Tree gate 只接受精确字符串 `true`。

默认 production registration 不注入 Tree handler service。代码扫描确认 production
`create_task`、registration 和 Instructions 不导入 `CreateTaskTreeService`、
`CreateTaskTreeLedger`、Tree node primitive、Tree observation 或 `osascript`。disabled 测试
证明 Tree service 以及代表 lock、Ledger、facts/readback、observation 和 JXA 的 spies 均为
零调用。

## Public `nodeId` 与隐私

- `mapTreeEvidenceToPublicReport` 是唯一 ordinal 到 public `nodeId` 的映射边界；
- 映射前重新计算 plan fingerprint 并要求等于 evidence `payloadHash`；
- fingerprint mismatch、namespace collision、Ledger invariant 和 idempotency conflict 不返回
  当前请求 node ID；
- expired replay 只返回 ordinal/status evidence；
- Tree audit 只比 V4 allowlist 增加 `branch=tree`，不记录任务正文、原始或 hashed nodeId、
  Task/Project/Parent/Tag identity、destination path、payload、knownNodes 或 JXA/observation。

## 本地验证

- targeted：8 个测试文件，67 项通过；
- full suite：85 个测试文件，1118 项通过；
- `npm run build`：通过；
- `npm test`：通过；
- `git diff --check`：通过。

完整测试包含 V4 canonical fingerprint、version 1 Ledger/tombstone、replay、shared lock、
namespace claim、audit 和 protocol regression。

## 明确未执行

- 未部署或 push；
- 未执行 Tunnel Reload 或 ChatGPT App Refresh；
- 未执行真实客户端调用；
- 未启用 Tree gate；
- 未调用真实 Tree JXA、OmniFocus read 或 mutation；
- 未运行 Canary；
- 未进入 Phase 4。

## Phase 4 前未决风险

- 真实 MCP 客户端和 ChatGPT UI 对 optional nested Tree 表单、错误正文和长参数展示仍未验证；
- Tunnel timeout/disconnect 与实际 disabled contract 仍未验证；
- 部署环境对新环境变量的继承、默认关闭和 audit 文件行为仍须在禁写条件下验证；
- Phase 5 前不得把 5 节点 public disabled-contract 上限解释为正式 mutation 上限；
- production TreeService adapter、真实 facts/readback/JXA 连线仍不存在，任何实现都须遵守
  后续阶段批准与现有 Ledger/lock/provenance 边界。
