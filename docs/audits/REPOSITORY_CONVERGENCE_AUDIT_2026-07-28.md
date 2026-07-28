# Repository Convergence Audit — 2026-07-28

> 范围：本报告是一次本地 Git、worktree、源码和测试的定向审计。没有连接 Tunnel、Keychain、OmniFocus，未执行 JXA/osascript、部署或真实 MCP Tool 调用。
>
> 结论状态：`AUDIT_READY_FOR_CONSERVATIVE_CLEANUP`。这个结论只授权本报告随后定义的本地 Git ref、文档和干净 worktree 整理；不授权任何运行时或生产变更。

## 1. 审计方法与事实分层

事实优先级遵循 `docs/SOURCE_MAP.md`：当前代码与测试优先于 ADR/current-state 文档，Git 历史只说明当时事实。本报告另将远端、当前本地 Git、worktree 现场、历史报告和未检查运行时分开，避免把任一层当作另一层。

| 事实 | GitHub 远端 | 本地 Git | worktree 现场 | 历史报告 | 最终可信度 |
|---|---|---|---|---|---|
| `origin/main` | `git fetch --prune origin` 后为 `0f6ec3e` | 同一 remote-tracking ref | 新 cleanup worktree 从它创建 | 与委派基线一致 | 高；远端生产代码基线 |
| local `main` | 未推送，远端不可见 | `6326128`，比 `origin/main` ahead 2 | 当前被 detached worktree 使用 | 先前审计已记录 | 高；本地实验候选，不是远端生产 |
| `6326128` Tree Phase 3 | 未验证远端存在 | `cat-file` 成功，`main` 及多个实验 branch 可达 | `/Users/shixuerui/.codex/worktrees/9b31/...` detached 于此 | 有 Phase 3 记录 | 高；本地命名可达 |
| `38801a4` Project P2 runtime R2 | 未验证远端存在 | `cat-file` 成功，P2-R2/P3 branch 可达 | P2-R2 worktree 在此 | 有实验记录 | 高；本地命名可达 |
| `c425b00` Project P3 prep | 未验证远端存在 | `cat-file` 成功，P3 branch 可达 | P3 worktree 在此；另一 detached worktree 也在此 | 有“部署前停止”报告 | 高（Git）；运行时结论仅中等 |
| 生产运行时为 V4 | 本次未检查 | 本次未检查 | 本次未检查 | 有正式 enablement/验收记录 | 中等；历史事实，不等于当前运行时 |
| P2/P3 未部署/无真实 P3 mutation | 本次未检查 | P2/P3 代码均为独立入口 | 未启动/未探测 | 委派材料确认 P3 在部署前停止 | 中等；不得表述为当前运行时探测结果 |

所有给定 checkpoint 都存在且为 commit：`0f6ec3e`、`6326128`、`12c65c6`、`21aea12`、`7493e52`、`38801a4`、`c425b00`。每个已有至少一个命名 local branch；没有已知 checkpoint 属于 `worktree-only`、`dangling-but-present` 或 `missing`。所有检查到的 tag 都未包含这些 checkpoint。

## 2. Git 与 worktree 治理审计

### 2.1 远端与本地分叉

- `origin/main`：`0f6ec3edd28826f5bd7af54351bb9fe8b3182983`。
- local `main`：`632612804bc381d5146f79bc947cb4aa1f11f018`，ahead 2。
- 远端生产 checkout `/Users/shixuerui/Documents/Omnifocus-MCP-Test` 为 detached `0f6ec3e`，不是 local `main` checkout。
- 当前 cleanup branch `codex/repository-convergence-audit-cleanup` 从 `origin/main` 创建；它是唯一允许写入本阶段文档的 worktree。

因此，`main` 目前错误地表达了“本地 Tree 候选”，而不是远端生产。Phase B 在保护旧值后将把 local `main` 移到 cleanup commit；不会更新 `origin/main`。

### 2.2 worktree 现场分类

| 类别 | worktree | HEAD/状态 | 处理 |
|---|---|---|---|
| PRESERVE_DIRTY | `/Users/shixuerui/Documents/Omnifocus-MCP-Test` | `0f6ec3e`；未跟踪 `docs/integration/OMNIFOCUS_TASK_ANALYSIS_GUIDE.md` | 保留；绝不读取、删除或纳入提交 |
| PRESERVE_DIRTY | `/private/tmp/omnifocus-mcp-phase3r` | `0ff5909`；未跟踪 `node_modules` | 保留；不得 remove |
| KEEP_ACTIVE | Phase4、Phase5-prep、Project P2/P2-R2/P3/read-contract、dependency worktrees | clean，均有命名 branch | 不删除；本阶段只补 archive refs |
| KEEP_ACTIVE | `/Users/shixuerui/.codex/worktrees/6694/...`、`9b31/...` | clean detached；分别为 `c425b00`、`6326128` | 保留；其 commits 已有命名 branch/ref 保护 |
| KEEP_ACTIVE | cleanup worktree | clean，branch 指向 `origin/main` | 当前工作区，禁止删除 |
| UNKNOWN/PRESERVE | `/private/tmp/omnifocus-mcp-types-node-vite8-postcommit` | clean detached `7493e52` | 不删除；checkpoint 已被 branch/archive ref 保护 |

未发现 merge、rebase、cherry-pick、revert 或 bisect 的进行中 Git 状态。因为存在两个 dirty worktree，本阶段不会删除任何 worktree；`git worktree prune --dry-run` 可在最终验证时检查，但不会 prune。

### 2.3 建议 ref 模型

```text
origin/main                         远端生产基线（不在本阶段修改）
main                                本地生产文档 cleanup 后的线性主线
codex/repository-convergence-*      当前本地 cleanup 交付分支
archive/tree-v5-phase3              Tree public-contract checkpoint
archive/project-r                   Project dual-preflight checkpoint
archive/project-p2-prep             Project P2 preparation checkpoint
archive/dependency-r                dependency checkpoint
archive/project-p2-runtime-r2       executable P2 runtime checkpoint
archive/project-p3-prep             P3 preparation checkpoint
archive/local-main-before-convergence-* 旧 local main 的永久保护 ref
```

`archive/*` 是保全和定位用途，不表示 merge、部署或生产授权。

## 3. `origin/main` 生产公共契约 truth table

本节只读取 `origin/main` 的代码与测试；不是对当前进程的 live probe。

| 项目 | 代码/测试事实 |
|---|---|
| Profile | 默认空/未设置 profile 解析为 `personal-production`；另有显式 `upstream-full` |
| Tools | 6：`get_task`、`get_project`、`get_completed_since`、`get_lean_snapshot`、`search_tags`、`create_task` |
| Read/Mutation count | 5 read + 1 request-scoped controlled mutation |
| Resources | 0；registration test 精确断言空数组 |
| Prompts | 0；正常 `src/server.ts` 未注册 prompt capability/handler |
| `create_task` input | strict root schema，必需 `name`、`destination`、`idempotencyKey`；支持 Inbox、exact Active Project canonical ID、fresh exact eligible Action Group canonical ID；可选 note/date/flag/estimate 与 1–5 existing Active Tag IDs |
| Output/error | 成功为 `success: true` 和 `created`；错误为 `success: false` + stable error detail，含 `mayHaveWritten`、`retrySafe`，并保守处理 unknown/verification/replay |
| Gates | global、Project、Parent、Tag，均仅精确字符串 `true` 启用 |
| Ledger | persisted record `version: 1`、checksum、replay window、永久 tombstone；共享 `mutation.lock` |
| Instructions | read-first；禁止 analysis-triggered write、name/path/fuzzy/fallback、自动 Tag/CRUD；只允许 explicit user request |

权威入口是 `src/serverRegistration.ts`、`src/serverRegistration.test.ts`、`src/config/serverProfile.ts`、`src/tools/definitions/createTask.ts` 和 `src/domain/taskCreation/`。`upstream-full` 的旧 mutation/Resources 不构成上述 production surface。

### 3.1 当前文档冲突

| 文件/位置 | 当前陈述 | 代码事实 | 处理 |
|---|---|---|---|
| `README.md:34-40, 415+` | 把四个 read tools 称为“当前核心接口” | 已有 `search_tags`，且 `create_task` 是唯一受控 mutation | 改为明确的 5 read + 1 mutation、0 Resources 当前摘要 |
| `README.md:508, 580+` | 使用 V3、只含 Inbox/Project/Tag 的旧描述 | V4 已支持 Parent，且 server registration 是服务端边界 | 将 V1–V3 转为历史说明，Current 使用 V4 |
| `docs/README.md:23,38,61` | “四个 Domain Tool”、`create_task V3`、不推断 Parent | production registration 为六 Tool、V4 Parent | 改为单一 current-production 导航，旧阶段降为历史 |
| `ADR-005` current-surface 段 | 四 Tool，且措辞仍称安全部分依赖 client configuration | profile registration 已强制 production Tool surface | 增加 current-state amendment，保留历史 baseline 文字并标注 superseded |
| `ADR-006` 主体多处 | Inbox-only/V1、四/五 Tool 分阶段历史混入 current 阅读路径 | 当前 V4 已有 Inbox/Project/Parent/Tag，Tree 不在 `origin/main` | 文件开头增加 current-state summary，不改写历史正文 |
| `PROJECT_STATUS.md` / `SOURCE_MAP.md` | 当前能力基本正确，但未显式分离本地 Tree experiment | `origin/main` 没有 Tree 代码 | 加 Production line / Experimental archive / Paused work，以及导航优先级 |

## 4. Tree/P2/P3 可达性矩阵

“编译进入 dist”表示对应 ref 的 TypeScript `src/**/*.ts` 会被 build 处理；不表示生产入口会启动、导入或注册它。

| 模块/族 | 所在 ref | 编译进入该 ref 的 dist | 普通 `server.ts` import | `personal-production` 正常注册/请求可达 | 专用 Canary 可达 | 分类 |
|---|---|---:|---:|---:|---:|---|
| V4 `createTaskService` / V1 Ledger | `origin/main` | 是 | 是 | 是 | 不适用 | production reachable runtime |
| Tree schema/parser/handler branch | `6326128`，**不在 origin/main** | 是 | `createTask` 导入 schema | 普通请求不存在于 origin；在候选中仅 public contract | 否（无 default Tree service） | public contract only / dormant candidate |
| `createTaskTreeService`、Tree Ledger、namespace claim | `6326128`，**不在 origin/main** | 是 | 否（normal handler 不注入 service） | 否 | P2 testable internal / production dormant code |
| `phase5CanaryRuntime`/Server | `4ac8e64` 及后续 refs，**不在 origin/main** | 是 | 否 | 否 | 仅显式 `phase5CanaryServer` + gate/permit | dedicated Canary runtime |
| `phase5ProjectP2Server`/RuntimeFactory | `38801a4` 及后续 refs，**不在 origin/main** | 是 | 否 | 否 | 仅 P2 专用入口 | dedicated Canary runtime |
| `phase5ProjectP3Server`/RuntimeFactory | `c425b00`，**不在 origin/main** | 是 | 否 | 否 | 仅 P3 专用入口 | dedicated Canary runtime |
| `exactProjectTreeCanaryDefinition` | `c425b00`，**不在 origin/main** | 是 | 否 | 否 | P3 factory/guard 使用 | experiment-only |
| Phase 0 harness/Phase docs | `6326128` 或实验 refs，**不在 origin/main** | harness tests only | 否 | 否 | 否 | test-only/documentation-only |

结论：生产 V4 没有 Tree/P2/P3 runtime。local `6326128` 是“公开 Tree contract 但常规 runtime 必然禁写”的候选，不应继续作为 `main` 的含义。

## 5. 规模分类

以下为 `git diff --numstat` 的可重复路径分类：`*.test.ts` 为 tests；`docs/**`、README/AGENTS 为 documentation；`src/phase5*`、`src/experiments/**`、Canary paths 为 scripts/harness；`src/config/**`、package/JSON 为 manifests/config；其余为 runtime implementation。分类反映维护面，不以总行数等同生产故障面。

| Diff | 文件 | runtime | tests | docs | manifests/config | scripts/harness |
|---|---:|---:|---:|---:|---:|---:|
| `9a01036..0f6ec3e` | 178 | +9,017/-263（74） | +5,796/-3（50） | +10,112/-466（47） | +405/-278（7） | 0 |
| `0f6ec3e..6326128` | 60 | +4,171/-111（23） | +3,842/-4（24） | +2,517/-2（10） | +4（1） | +825（2） |
| `6326128..c425b00` | 131 | +1,640/-7（24） | +4,394（51） | +2,240/-15（25） | +165/-9（4） | +2,302（27） |
| `0f6ec3e..c425b00` | 181 | +5,804/-111（44） | +8,236/-4（71） | +4,746/-6（32） | +169/-9（5） | +3,127（29） |

对个人生产 V4 而言，后两行绝大部分不在 production reachability graph；它们仍是本地认知、测试和 ref 治理成本，不能作为 V4 运行时故障面记账。

## 6. P2/P3 高风险同构审计

| 文件对/族 | 结构相似度 | 仅 stage 不同 | 真正差异 | 可共享位置 | 结论 |
|---|---|---|---|---|---|
| `phase5ProjectP2Server` / `P3Server` | 高：同样 MCP setup、status、connect/close、专用 registration | 名称、stage、factory/import | P3 三节点宽度 case | test-only Canary server harness | 不进入 production |
| Registration | 极高：遍历同一 production registry，仅替换 `create_task` handler | P2/P3 runtime type | 无生产语义差异 | experimental helper 可抽取 | 停止复制 |
| Runtime / RuntimeFactory / TreeServiceFactory | 高 | config/permit/binding type | P3 sibling order 与 recovery path | experiment-only fixture factory | 不泛化成 mutation framework |
| Config、Binding、Permit、Guard、StartupAuthorization | 高 | `P2`/`P3` literals、frozen names/hash | P3 node count/topology/field set | secure-file/schema helper 已部分抽出 | 继续研究前再最小化 |
| `projectTreePlacementVerifier` 与 P3 recovery | 中 | — | ordered sibling verification 是 P3 的实质新增 | Tree-only verifier | 不具备日常生产价值证据 |

P2 证明的是本地隔离入口、冻结 binding/permit、双 preflight 与确定性测试可以表达；它没有在本审计中证明当前 live Project read 或 Tree mutation。P3 额外准备验证三节点 sibling order、恢复兼容性和更严格的调用现场，但其 runbook 本身仍是候选且不构成部署授权。

## 7. 控制—威胁映射

| 控制 | 防止的故障 | V4 | Tree | Canary | 建议 |
|---|---|---|---|---|---|
| strict schema | 未知字段、契约漂移 | 是 | 是 | 是 | KEEP_PRODUCTION |
| canonical ID | 同名/错误目标 | 是 | 是 | 是 | KEEP_PRODUCTION |
| no fuzzy/no fallback | 写错 Inbox/Project/Parent | 是 | 是 | 是 | KEEP_PRODUCTION |
| global create gate | 紧急禁写 | 是 | 是 | 是 | KEEP_PRODUCTION |
| Project/Parent/Tag gates | 分阶段 capability rollback | 是 | 是 | 是 | KEEP_PRODUCTION |
| Tree gate | 未授权多节点写入 | 否 | 是 | 是 | REMOVE_FROM_PRODUCTION_CONTRACT |
| idempotency Ledger + tombstone | retry/重启重复写入 | 是 | 是 | 是 | KEEP_PRODUCTION |
| shared mutation lock | 并发写与 Ledger 竞态 | 是 | 是 | 是 | KEEP_PRODUCTION |
| exact readback | “写入成功”误报/placement drift | 是 | 是 | 是 | KEEP_PRODUCTION |
| `mayHaveWritten`/`retrySafe` | 不确定后自动重试 | 是 | 是 | 是 | KEEP_PRODUCTION |
| privacy-safe audit | 无法审计或泄露 payload | 是 | 是 | 是 | KEEP_PRODUCTION |
| Preflight A/B | TOCTOU 与 destination/topology drift | destination 预检 | 是 | 是 | KEEP_SEMANTICS_SIMPLIFY_IMPLEMENTATION |
| Tree Ledger/namespace/node recovery | partial multi-write 失证/重复 | 否 | 是 | 是 | EXPERIMENT_ONLY |
| artifact identity、0600 permit、anti-symlink | 运行了错误 Canary artifact/材料被替换 | 否 | 否 | 是 | EXPERIMENT_ONLY |
| independent Canary server | 实验接入 normal production | 否 | 否 | 是 | EXPERIMENT_ONLY |
| Tunnel generation binding | 后端代际归因 | 否 | 仅实验考虑 | 仅实验考虑 | DO_NOT_IMPLEMENT |
| six-Tool invocation receipts、HMAC input fingerprint、receipt hash chain | 客户端调用取证缺口 | 否 | 非核心 | 仅研究 | DO_NOT_IMPLEMENT |

`sibling order` 是 Tree 功能正确性/验证边界，不是 V4 数据安全边界。P3 six-Tool 调用次数可改善实验取证，但不会改变 OmniFocus 的 canonical target、幂等、锁或 readback 安全，因此不足以证明值得继续开发。

## 8. Tree 研究价值与资产决策

Tree 2–5 节点可减少一次明确授权下的重复调用，但现有证据尚未证明该低频便利足以抵消独立 Ledger、逐节点 recovery、verifier、专用 runtime 和 Canary 治理成本。P5 没有单独、可量化的日常用户需求。已投入代码不应替代用户价值决策。

主建议：`PAUSE_AND_ARCHIVE`。

仍可复用的成果是 V4 的 explicit authorization、canonical identity、no fallback、idempotency、global lock、readback、conservative outcome semantics，以及“实验不得从普通 server import”的隔离原则。不得复用为 generic mutation executor。

| 资产 | 当前 ref/路径 | 分类 | 处理动作 | 可逆性 | 阶段 |
|---|---|---|---|---|---|
| V4 production | `origin/main` | KEEP_PRODUCTION | 保留 | 完全 | Cleanup |
| README/current docs | `origin/main` | FIX_DOCUMENTATION | 修正 current-state 漂移 | 完全 | Cleanup |
| Tree public schema candidate | `6326128` | ARCHIVE_EXPERIMENT | 不进入 production；创建 archive ref/tag | 完全 | Cleanup |
| Project-R/P2/P3 checkpoints | `12c65c6`/`21aea12`/`38801a4`/`c425b00` | ARCHIVE_EXPERIMENT | 创建 archive refs；重要节点加 local annotated tag | 完全 | Cleanup |
| P3 Tool Evidence | 未实施 | DO_NOT_IMPLEMENT | 在 status/archive 明确停止 | 完全 | Cleanup |
| P5 / Phase 6-P | 未实施 | DO_NOT_IMPLEMENT | 在 status/archive 明确未授权 | 完全 | Cleanup |
| dirty guide/node_modules worktrees | 见 2.2 | PRESERVE | 不删除、不读取用户指南 | 完全 | Cleanup |

重新开启 Tree 研究必须先有新的用户价值决策，明确：具体日常需求、频率、V4 单任务为何不足、维护成本、生产安全边界和最小实现范围；archive ref 不是部署授权。

## 9. Cleanup 许可与限制

允许：创建不覆盖的 local archive branches/tags；写入本报告和生产/归档导航文档；在旧 local `main` 被 archive ref 保护后，本地移动 `main` 到已验证 cleanup commit。

禁止：修改 V4 runtime、schema、Ledger、lock、JXA primitive 或 Tool surface；修改实验历史；删除 commit、dirty worktree、未跟踪指南或 repo 外证据；push/force-push；继续 P3/P5 或任何运行时操作。

## 附录：Post-audit blocker resolution（2026-07-29）

本审计 checkpoint 的原始分类为 `REPOSITORY_CONVERGENCE_BLOCKED`。唯一阻塞是
`origin/main` 的 dependency identity mismatch：`npm ls --json --all` 报告
`@types/node@20.17.28` 不满足 Vite 8 的 optional peer range。

解决来源是本地已验证 checkpoint
`7493e5235ee805ad69543057962819439458e560`（`chore(deps): align node types with vite 8 peer range`）。
该提交精确只改动 `package.json` 与 `package-lock.json`：将已安装的
`@types/node` 从 `20.17.28` 对齐到 `20.19.0`，并将传递的 `undici-types` 从
`6.19.8` 对齐到 `6.21.0`；未改变 Vite、Vitest、TypeScript、MCP SDK、Zod、scripts 或
runtime source。

在收敛分支 cherry-pick 后，以 Node `v26.3.0`、npm `11.16.0` 完成干净 `npm ci`
（142 packages），`npm ls --json --all` 以 0 退出且无 `problems`。`package-lock.json`
的 SHA-256 为
`b8a698f4ab5203fd35852f24710c532d5279c8dbf2ad896c96dcd02142dc6a4b`。
使用 Dependency-R 已有的 `omnifocus-npm-dependency-tree:v1` 规范化算法，得到
`problemsCount: 0`、`installedPackageCount: 142` 与 normalized SHA-256
`706780604ca73b392dc581b486650ea784111f3fcb741504d04631508558c049`。

本附录不修改原始阻塞记录。依赖修复范围仅为上述两个 package 文件，runtime source changes 为
`none`；后续 cleanup classification 仅在文档、ref、worktree 治理和完整验证完成后决定。
