# `create_task` V5 Phase 3 实施计划

## 范围

本阶段只实现 gate 默认关闭的 production wire contract，不部署、不启用 Tree gate、不执行
真实客户端/Tunnel 验收，也不执行任何真实 OmniFocus read 或 mutation。

## 实施顺序

1. 在现有 V4 strict root schema 上发布 optional strict `tree`，公开总节点数固定 2–5；
   relation-aware parser 继续执行 topology、日期、Tag、note 和 payload 限制验证。
2. 增加 optional `createdTree` raw success shape 与 branch-aware output parser；V4 禁止
   `createdTree`，Tree success 必须按 canonical ordinal 输出完整节点。
3. 增加纯内存 ordinal-to-public-nodeId mapping boundary；只有 plan fingerprint 已与
   evidence payload hash 匹配时才允许映射，过期 replay 和 identity 未证明错误只返回
   ordinal/status evidence。
4. 增加精确值 Tree feature gate，并在 production handler 中保持
   parse/canonicalize → global gate → Tree gate → destination gate → any-node Tag gate →
   injected Tree handler service 的顺序。
5. production 默认 Tree runtime 使用不可写、不可读、无 Ledger/JXA 依赖的 fail-closed
   service；本地测试只注入 fake service/evidence。
6. 映射 `partial_success`、`verification_failed`、`outcome_unknown`、namespace collision、
   idempotency conflict 与 expired replay；aggregate failure 不虚构 `failedNodeId`。
7. 更新 Tool description、Server Instructions、registration/protocol/handler/audit 测试，
   明确授权复述、payload 变化重新确认和非成功结果禁止自动补写。
8. 运行 targeted tests、`npm run build`、`npm test`、`git diff --check`，检查 V4 fingerprint、
   Ledger、wire、audit 和 production surface regression。

## 不变量

- `create_task` 仍是唯一 production mutation Tool，Resources 仍不发布。
- V4 canonical payload、fingerprint、Ledger version 1、replay 和 handler branch 行为不变。
- `TREE_ABSOLUTE_DESIGN_NODE_LIMIT=20` 与 public disabled contract 上限 5 分离。
- disabled Tree path 不创建 service、lock、Ledger、reader、observation 或 JXA dependency。
- audit 不记录任务正文、原始/hashed nodeId、OmniFocus identity、destination path 或 payload。
- Phase 3 完成后停止，不进入 Phase 4。
