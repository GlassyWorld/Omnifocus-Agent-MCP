# Tree V5 实验归档

> 状态：`PAUSE_AND_ARCHIVE`。本文件记录本地实验研究，不是生产部署、Tunnel 操作或 OmniFocus mutation 授权。

## 目的与边界

Tree V5 探索在一次明确授权中创建 2–5 个节点的单根 Action Group 结构，并研究逐节点 Ledger、readback、partial/unknown recovery 和隔离 Canary。它从未进入 `origin/main` 的生产 V4 contract。

已暂停：P3 Tool Evidence、six-Tool generation receipts、receipt hash chain、HMAC Tool-input fingerprints、Tunnel-generation forensic binding、P5-specific runtime、Phase 6-P 和 generic arbitrary-topology Canary engine。

## Checkpoint 索引

| 实验 | archive ref | 本地 annotated tag（如有） | checkpoint |
|---|---|---|---|
| Tree V5 Phase 3 public-contract candidate | `archive/tree-v5-phase3` | `experiment/tree-v5-phase3` | `6326128` |
| Project-R dual preflight | `archive/project-r` | — | `12c65c6` |
| Project P2 preparation | `archive/project-p2-prep` | — | `21aea12` |
| dependency checkpoint | `archive/dependency-r` | — | `7493e52` |
| Project P2 runtime R2 | `archive/project-p2-runtime-r2` | `experiment/project-p2-runtime-r2` | `38801a4` |
| Project P3 preparation | `archive/project-p3-prep` | `experiment/project-p3-prep` | `c425b00` |

这些 refs/tags 只在本地创建，未 push。既有 `codex/create-task-v5-*` refs 和 worktrees 也保留其原有历史；归档 ref 是额外保护，不重写、不 squash、不重新生成 artifact。

## 已获得与未获得的证据

- P2 已获得的是 deterministic tests、隔离入口、冻结 binding/permit、双 preflight 与恢复/验证设计的本地代码证据。
- P3 准备扩展到三节点 sibling order 与恢复兼容性；其候选 runbook 不构成部署授权。
- 本阶段没有重新检查任何 runtime、Tunnel、Keychain、permit、Ledger、真实 Project 或 OmniFocus 数据，因此不把历史报告写成当前运行时事实。
- 没有 Tree/P2/P3 runtime 进入 `origin/main`；Tree public schema candidate 仅在本地 `6326128` 及后续实验 refs。

## 为什么暂停

Tree 的低频便利尚未证明足以抵消专用 Ledger、节点级 recovery、verification、artifact identity、permit、独立 server 与 Canary 治理的持续维护成本。P3 Tool Evidence 只能补足客户端序列取证，不能替代 V4 的 canonical target、idempotency、lock 或 exact readback 安全不变量。已投入成本不是继续扩张的用户价值证据。

## 未来重新开启条件

必须先有新的、明确的用户价值决策，回答：

1. 具体日常用户需求和使用频率；
2. V4 单任务创建为何无法满足；
3. 预期维护成本与最小实现范围；
4. 生产安全边界、验证方法和明确授权路径。

满足前述条件后，应从 archive checkpoint 新建独立研究分支；不得直接部署 archive ref，不得把它 merge 为 production 的隐含授权。
