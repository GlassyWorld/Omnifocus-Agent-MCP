# Tree V5 实验归档

> 状态：`PAUSE_AND_ARCHIVE`。本文件记录本地实验研究，不是生产部署、Tunnel 操作或 OmniFocus mutation 授权。

## 目的与边界

Tree V5 探索在一次明确授权中创建 2–5 个节点的单根 Action Group 结构，并研究逐节点 Ledger、readback、partial/unknown recovery 和隔离 Canary。它从未进入 `origin/main` 的生产 V4 contract。

已暂停：P3 Tool Evidence、six-Tool generation receipts、receipt hash chain、HMAC Tool-input fingerprints、Tunnel-generation forensic binding、P5-specific runtime、Phase 6-P 和 generic arbitrary-topology Canary engine。

## 当前规范 checkpoint 索引

| 实验 | 当前规范 ref | peeled commit | 作用 |
|---|---|---|---|
| Tree V5 Phase 3 public-contract candidate | `experiment/tree-v5-phase3` | `632612804bc381d5146f79bc947cb4aa1f11f018` | 保存 fail-closed Tree public contract |
| Phase 3R MCP schema compatibility | `experiment/create-task-v5-phase3r-schema-compatibility` | `0ff590952839fd271df8dc99b70cbe7d895c7364` | 保存静态、无 mutation 的 schema/client compatibility Probe A–D |
| Project P2 runtime R2 | `experiment/project-p2-runtime-r2` | `38801a42e5dfb77e55ba6e292e498dfe9667b90b` | 保存 executable P2 runtime checkpoint 及其祖先历史 |
| Project P3 preparation | `experiment/project-p3-prep` | `c425b00061cae276a727ef7c6c95a67d2175b0c2` | 保存完整实验主链 C1–C12 |

这些 annotated tags 只在本地创建，未 push；tag 固定不移动。Phase 3R tag 的目标不注册到
production，不访问 OmniFocus，不具备 mutation authority，也不构成恢复 Tree V5、部署或
进入 S6 的授权。原 Phase 3R 开发 branch 不再是 active development 入口；未来若需继续研究，
必须从 tag 新建独立研究分支，不得修改或移动 tag。

## 中间历史节点

以下节点位于 `experiment/project-p3-prep` 的祖先链中，不再由 branch 作为规范入口，也不为
每个阶段创建一对一 tag：

| 历史节点 | commit | subject |
|---|---|---|
| Phase 4 | `ba507d334b7f571b65378bd290154ce18ac5d554` | `docs: record create_task tree phase 3r evidence` |
| Phase 5 Prep | `4ac8e64e26f699445d7265570b3a1a484914630c` | `feat(create-task): prepare isolated tree canary runtime` |
| Project-R read contract | `12c65c668f4362519092e3c2631f7da95126edab` | `feat(create-task): add project dual preflight contract` |
| Project P2 preparation | `21aea126810833b31f0e0e519fab08212eeda675` | `feat(create-task): prepare exact project P2 canary` |
| dependency compatibility | `7493e5235ee805ad69543057962819439458e560` | `chore(deps): align node types with vite 8 peer range` |

这些固定 SHA 不构成 active development。需要检查或恢复某个节点时，从包含它的 annotated
experiment tag 或精确 SHA 新建分支；不得把祖先关系、历史 runbook 或旧 branch 名称理解为
production capability 或 deployment authorization。

## 收敛前 local main 审计 branch

本地继续保留唯一一个 `archive/*` branch：

```text
archive/local-main-before-convergence-20260728-6326128
```

它指向 `632612804bc381d5146f79bc947cb4aa1f11f018`，用于保存仓库收敛前 local `main` 的
独立审计语义。它与 `experiment/tree-v5-phase3` 指向同一 commit，但两者名称表达的历史事实
不同，本轮不以 Tree tag 替代该 branch。未来若要删除，必须先创建语义准确的
pre-convergence annotated tag、同步当前文档并取得单独授权。

历史审计和设计记录可继续保留当时存在的 `archive/*` branch 名称；这些名称是历史语境，
不是当前操作入口。当前 checkpoint 定位只使用本页列出的 immutable tags、固定 SHA 和上述
唯一审计 branch。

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

满足前述条件后，应从本页列出的 annotated experiment tag 或精确 SHA 新建独立研究分支；
不得直接部署历史 checkpoint，不得把它 merge 为 production 的隐含授权。
