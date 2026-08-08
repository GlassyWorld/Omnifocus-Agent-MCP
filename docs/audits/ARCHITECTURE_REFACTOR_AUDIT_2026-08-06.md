# OmniFocus-MCP 架构与完全重构参考审计报告

> 审计日期：2026-08-06
> 审计方式：只读静态审计、Git/源码/测试/构建产物检查；未执行真实 OmniFocus 写入、Tunnel 操作、LaunchAgent 操作或生产 Canary。
> 主建议：采用“迁移式完全重构”作为实施路线；以“绿地重建”作为目标架构和上限参考。
> 本报告不是实施授权，也不改变当前 personal-production capability boundary。

## 1. 执行摘要

当前仓库已经形成一条相对严谨的个人生产 mutation 路径，但它不是一个已经统一的安全架构，而是三套体系并存：

1. personal-production 的 Domain read 与受控 creation 路径；
2. upstream-full 的 legacy generic Tool/Resource 兼容路径；
3. 历史实验、旧执行器、旧 integration helper 和残留 dist 产物。

生产 surface 当前由代码和注册测试证明：默认 personal-production 为 5 个 read tools + create_task，共 6 个 Tool；Skeleton gate 开启后为 7 个 Tool；personal-production 不注册 Resources。upstream-full 额外暴露旧 generic Tool 和 Resources，不能反推为生产能力。

本轮没有发现“生产默认路径已经绕过 Profile 注册直接暴露 legacy mutation”的证据；但发现了足以阻碍长期演进的结构性问题：

- mutation Domain 层同时承担业务语义、Ledger 持久化、文件权限、全局锁和外部执行错误映射；
- Domain 存在反向依赖 tools/primitives，与既定 Domain-first 方向不一致；
- create_task 的 no-tag、tagged、parent 和 Skeleton 各自复制了大量生命周期逻辑；
- Safe JXA、legacy exec、直接 execFile 三种执行政策并存；
- ADR 设计的数据库 identity/sentinel integration guard 没有接入当前 legacy integration suite；
- dist 未在 build 前清理，包含当前源码不存在的 Tree/实验 JavaScript，且会被 package.json 的 files: ["dist"] 纳入发布范围；
- 运行时部署事实、loaded flags 和真实 OmniFocus 状态仍未被本次仓库审计确认。

结论：不建议直接进行一次“全量目录搬迁式重构”。建议先冻结当前公开契约，以 Strangler/Migration-first 方式建立新的端口和应用层，逐条迁移 production read/mutation；legacy surface 应隔离为 compatibility adapter，最终可独立发布或删除。绿地重建在架构纯度和长期上限上更高，但当前仓库不适合直接切换。

## 2. 审计范围、证据优先级与验证结果

### 2.1 事实优先级

本次遵循仓库自身 docs/SOURCE_MAP.md 的优先级：

~~~text
当前代码与测试
> Accepted ADR 与 amendments
> 当前状态摘要
> 历史 acceptance / engineering log / audit snapshot
~~~

重点事实来源：

- AGENTS.md
- docs/PROJECT_STATUS.md
- docs/SOURCE_MAP.md
- src/serverRegistration.ts
- src/serverRegistration.test.ts
- src/serverInstructions.ts
- src/domain/**
- src/tools/definitions/**
- src/tools/primitives/**
- src/utils/**
- src/tests/integration/**
- package.json、tsconfig.json、vitest.config.ts
- ADR-001、ADR-005、ADR-006 及其 amendments

### 2.2 当前仓库快照

- 当前分支：main。
- 当前 HEAD：36e9b22，与本地 origin/main 一致。
- 工作树：干净。
- tracked files：324。
- normal unit/protocol test files：81。
- integration test files：4，未纳入普通 npm test。
- src 中存在约 19 个 Tool definition 和约 30 个非测试 primitive。
- 默认生产注册集合：6 个 Tool；Skeleton gate 开启后：7 个 Tool。
- upstream-full：16 个 Tool，并注册 6 个 Resources。

### 2.3 已执行验证

已执行并记录：

- node_modules/.bin/tsc --noEmit --pretty false：通过。
- npm test -- --reporter=dot：81/81 test files 通过，1038/1038 tests 通过。
- git diff --check：通过。
- git status --short --branch：## main...origin/main，无改动。
- npm ls --json --all --depth=0：发现本地安装依赖与声明存在漂移，未因此判定代码失败。

未执行或未能完成：

- npm run build：本次审计保持只读，避免 build 覆盖/追加 ignored dist 产物。
- npm audit --omit=dev：沙箱访问 npm registry 失败，权限升级请求随后被中断，因此没有漏洞结果。
- 真实 OmniFocus/JXA、Tunnel、LaunchAgent、loaded flags、生产 Canary：未授权，未执行。

## 3. As-Is 当前架构

### 3.1 公开能力与运行边界

当前注册结构是正确的安全第一道边界：

~~~mermaid
flowchart TD
    A["OMNIFOCUS_MCP_PROFILE"] --> B["server profile resolver"]
    B --> C["TOOL_REGISTRY profile allowlist"]
    C --> D["personal-production: 5 reads + create_task"]
    C --> E["Skeleton gate: optional create_project_skeleton"]
    C --> F["upstream-full: legacy tools + resources"]
    D --> G["runtime mutation gates"]
    E --> G
    G --> H["Ledger + shared lock + exact readback"]
~~~

关键性质：

- unset/blank Profile 默认进入 personal-production；
- upstream-full 需要显式选择；
- Skeleton 的注册 gate 与共享 mutation gate 分离；
- Tool 被注册不等于实际部署已经加载写入 flag；
- current server instructions 明确把 AI 分析、规划、推断与 mutation 分开；
- personal-production 不注册 Resources/Prompts。

### 3.2 Read 路径

production read 路径大体符合 ADR-001：

~~~text
Raw OmniFocus
  -> query primitive
  -> strict adapter
  -> Domain semantics
  -> mapper / composer
  -> MCP Tool envelope
~~~

当前优势集中在 Task、Project、Completion、Lean Snapshot 的事实和语义分离：

- direct/effective/source 有明确表达；
- Project root、Action Group、leaf Action 保持 kind 区分；
- Domain view 不直接暴露 generic raw query；
- Snapshot 是组合型 read model，而不是 dump；
- src/serverRegistration.test.ts 对 Tool 集合、schema、output schema 和 Resources 边界有精确断言。

### 3.3 Mutation 路径

当前 creation 路径实质上是“每个 mutation 自己拥有一套应用服务和状态机”：

~~~mermaid
flowchart LR
    A["MCP handler"] --> B["strict parser / canonicalizer"]
    B --> C["feature gates"]
    C --> D["operation-specific service"]
    D --> E["Ledger + global lock"]
    E --> F["Safe JXA primitive"]
    F --> G["OmniFocus write"]
    G --> H["exact ID readback"]
    H --> I["verifier"]
    I --> J["terminal Ledger state / replay envelope"]
~~~

create_task handler 还承担了：默认 service composition、Ledger 路径选择、audit sink、feature gate 路由和外部响应映射。Skeleton handler 也重复了类似的 wiring，只是额外拥有自己的 Skeleton Ledger 和共享 CreateTaskLedger lock。

当前安全控制是实质性的：strict schema、canonical ID、禁止 fuzzy/fallback、feature gates、持久化 Ledger、tombstone、全局锁、精确 readback、mayHaveWritten/retrySafe 和 fail-closed 错误语义均存在并有大量测试覆盖。问题不是这些控制不存在，而是它们没有被一个清晰的跨 mutation 应用架构统一承载。

## 4. 主要审计发现

严重性定义：

- P1：进入大规模能力扩展或生产重构前应处理，否则会持续放大安全、发布或维护风险。
- P2：不一定是当前 production incident，但会显著增加错误概率、验证成本或长期上限。
- P3：治理、可读性或历史残留问题。

### P1-01：Domain 与 Primitive 发生反向依赖

证据：

- src/domain/taskCreation/projectDestination.ts:3 runtime import queryOmnifocus；
- src/domain/folder/folderFactsAdapter.ts:3 runtime import readFolderFactsRaw；
- src/domain/folder/sameFolderProjectNameConflict.ts:3 runtime import primitive；
- 多个 mutation service 从 tools/primitives import result types；
- src/domain/projectSkeleton/* 也直接依赖 primitive result types。

影响：

- Domain 不能独立运行、独立测试或被其他 transport 复用；
- primitive 的 transport/process/OmniFocus 变化可能反向影响 Domain；
- 既定 Raw -> Adapter -> Domain -> Mapper -> Tool 方向在 mutation/folder 支路上被打穿；
- 后续重构容易变成“按目录移动”，而不是依赖图反转。

判断：这是架构边界问题，不等同于已发生的生产错误，但属于 P1 重构入口。

### P1-02：Mutation Domain 混合 Application 与 Infrastructure

src/domain/taskCreation/createTaskLedger.ts 直接处理 fs/promises、目录权限、临时文件、fsync、atomic rename、进程锁和 stale lock；src/domain/projectSkeleton/createProjectSkeletonLedger.ts 也直接处理持久化和校验。

同时，src/utils/safeJxaExecutor.ts 依赖 CreateTaskOperationError，src/utils/mutationTestSafety.ts 也依赖同一个 task-specific error。结果是：

~~~text
Domain error model <-> utility executor <-> application service <-> MCP handler
~~~

互相知道对方的具体错误和存储实现，难以形成稳定 ports。

### P1-03：多个 mutation lifecycle 重复实现

当前至少存在：

- CreateTaskService；
- CreateTaggedTaskService；
- CreateParentTaskService；
- ProjectSkeletonService。

它们分别重复 reserve、state transition、write-started、unknown outcome、readback、verification failed、replay 和错误映射。Skeleton 还引入按 Project/Group/Starter slot 的另一种状态模型。

风险：

- 同类语义在不同 destination 分支中逐渐漂移；
- mayHaveWritten、retry 和 replay 的边界需要多处维护；
- 新增受控 mutation 时，维护者容易复制一套不完整状态机；
- 不能直接把这些 service 合并成 generic CRUD，因为其 safety contract 和 allowed operation set 不相同。

正确方向不是 generic mutation executor，而是：抽取一个不理解 OmniFocus 业务的 mutation lifecycle kernel，再由每个 operation 提供严格、有限、不可泛化的 policy/ports。

### P1-04：JXA/Process 执行政策碎片化

当前至少有三套执行方式：

1. SafeJxaExecutor：execFile、15 秒 timeout、256 KiB buffer、0600 payload、单一 JSON；
2. scriptExecution.ts：shell-style exec、10 MiB buffer、较宽松的 JSON fallback；
3. 多个 primitive 自己调用 execFile 或 legacy exec。

它们在 timeout、stdout 解析、stderr 处理、临时文件权限、失败阶段和日志方面都不一致。生产 creation 使用 Safe 路径是正确的，但旧 read/resource/upstream 路径仍把另一套行为留在同一仓库和同一发布产物中。

### P1-05：设计的 integration safety guard 未接入当前 integration suite

仓库已经有：

- src/utils/mutationTestSafety.ts：要求严格的 OMNIFOCUS_TEST_MODE、allowlist、stable ID/file URL、sentinel 和 run prefix；
- src/utils/databaseIdentityProbe.ts：用于 identity feasibility probe。

但当前 src/tests/integration/setup.ts 直接 import legacy addOmniFocusTask、addProject、editItem、removeItem 和 batch primitives；src/tests/integration/helpers.ts 直接通过 osascript 创建、删除对象，仅检查 TEST: 名称前缀。静态搜索未发现这些 integration setup 调用 assertMutationTestSafety 或 runDatabaseIdentityProbe。

因此，ADR 所描述的“最终真实 mutation acceptance guard”与现有 legacy integration suite 不是同一条执行路径。普通 npm test 不会运行 integration suite，这降低了日常误触风险，但不能替代 integration suite 自身的 fail-closed guard。

### P1-06：发布产物可能包含 stale/实验代码

package.json 的发布文件包含整个 dist，而 npm run build 只是 tsc && copy-files，没有 clean dist。

当前 dist 中存在源码没有对应文件的 JavaScript，例如：

- dist/domain/taskCreation/createTaskTree*.js；
- dist/domain/taskCreation/globalCreateTaskMutationLock.js；
- dist/domain/taskCreation/createTaskNamespaceClaim.js；
- dist/experiments/createTaskTreeV5Phase0/*.js；
- dist/utils/omnifocusScripts/createTaskTreeNode.js。

这不代表普通 server.ts 当前会导入这些模块，但它们可能被纳入 npm 包、误用于诊断、被动态路径误发现，或使发布者错误理解当前能力。对 safety-controlled server 而言，stale mutation artifact 不应只是“磁盘垃圾”，而应成为发布 gate。

### P2-01：upstream-full 是不安全兼容模型，不是 production 变体

legacy surface 仍包含：

- name/path lookup；
- parent name fallback；
- Inbox/Project fallback；
- 自动创建 Tag；
- edit/move/complete/delete；
- batch mutation；
- 直接日志输出 args/result/script preview。

当前 registration 正确地把它限制到 upstream-full，因此不应把它描述为 production 当前漏洞。但两套执行模型共用源码、构建产物和部分 primitive 命名，错误 Profile、stale dist 或未来 registry 维护错误都可能重新放大边界风险。

建议最终把它变为明确的 compat adapter/package，拥有独立入口、独立 executor、独立测试和独立发布选择；不要让 production composition root import 它。

### P2-02：用户授权主要是客户端/Instructions 语义，服务端没有 prepare/commit evidence

当前 public schema 没有可信 confirmationToken 或服务端签发的 plan。服务端主要验证 payload、ID、gate、Ledger 和 readback；“用户明确请求”“Tool call 前复述目标”由 Instructions、模型路由和客户端确认承担。

这是当前 ADR 明确选择的 V1 trade-off，并不等于实现错误。其上限是：服务器能验证“这个请求格式和目标是否安全可执行”，不能独立证明“用户刚刚看到了并确认了这个具体 payload”。

当出现名称解析、歧义目标、多目标、批量、复杂转换或不受信客户端时，应升级为服务端 prepare -> commit：短期 token 绑定 canonical target、canonical payload hash、profile、generation/expiry 和允许的 operation；commit 只接受完全匹配的 token。

### P2-03：resolveEffectiveKey 的 handler 注入环境存在一致性缺口

src/tools/definitions/createTask.ts:143-153 的 resolveEffectiveKey 接受 env 参数，但 handler 在 :172 调用时没有传入其注入的 env，而是使用 helper 默认的 process.env。

生产默认路径可能不受影响，但这会造成：

- handler 的 feature-gate/env injection 与 stable request ID 行为不一致；
- 测试可能只验证 helper，而没有验证 handler 的完整配置传播；
- 未来 composition root 使用非 process 环境时，effective key 选择可能错误。

应作为迁移前的小型行为缺口修复，并增加 handler-level regression test；本审计未修改它。

### P2-04：依赖可复现性未闭合

package.json 声明 @types/node 为 20.19.0，本地 node_modules 实测为 20.17.28；TypeScript、Zod 等也存在声明范围与实际安装版本的差异。当前 noEmit 和 tests 仍通过，但这说明“当前环境通过”不等于“干净安装可复现”。

npm audit 因 registry 网络不可用未得到结果，依赖漏洞状态应单独补做，不应在本报告中宣称安全。

### P2-05：测试覆盖在 production mutation 之外存在空洞

- Resources 目录没有对应专门测试文件；它们目前仅属于 upstream-full，所以不是默认 production contract，但仍是可发布代码。
- 当前 integration tests 主要覆盖 legacy add/edit/remove lifecycle 和只读 probes，没有把 current create_task/Skeleton 的真实 integration path 作为可重复、受 guard 保护的仓库测试入口。
- tsc --noEmit 被验证，但常规 build 未在本次只读审计中执行。

### P3-01：文档治理已改善，但历史/当前叙述仍有多代并存

PROJECT_STATUS.md 和 SOURCE_MAP.md 已明确“代码/测试优先”，ADR-006 也增加了 current-state summary；这是正确的治理方式。但旧 Architecture Audit、Phase 文档、acceptance 快照和 dist 实物同时存在，维护者仍需要跨层判断。

这不是要求删除历史文档，而是需要在重构后建立更强的 machine-checkable current manifest，减少“文档说法正确但 artifact 不是当前代码”的可能性。

## 5. 当前架构的保留项

完全重构不应抹掉以下已验证的设计资产：

1. Profile registration 是 server-side capability boundary，而不是只依赖 prompt。
2. personal-production 与 upstream-full 明确分离。
3. read Domain 保持 factual boundary，不把 recommendation/risk/health 写入 Domain。
4. strict public schema、canonical ID、无 fuzzy/no fallback。
5. explicit destination，不能因为 omitted destination 自动推断 Inbox。
6. durable Ledger、永久 tombstone、共享 mutation lock。
7. exact readback、verification diff、mayHaveWritten/retrySafe。
8. disabled path 在 reservation/lock/JXA 之前 fail closed。
9. stable output envelope 与 MCP registration tests。
10. 对 Tree/P2/P3 等实验路线保持 production unreachable 的纪律。

## 6. 主方案：迁移式完全重构（推荐）

### 6.1 目标依赖图

~~~mermaid
flowchart TD
    T["MCP transport / Tool handler"] --> C["Capability composition"]
    T --> A["Application use case"]
    A --> D["Pure Domain facts and mutation policy"]
    A --> P["Ports"]
    P --> O["OmniFocus adapter"]
    P --> S["State adapter: ledger / lock / journal"]
    P --> L["Audit and redaction adapter"]
    O --> X["One controlled process executor"]
    X --> OF["OmniFocus"]
    D --> V["Verifier / projection"]
    V --> A
    K["Legacy upstream compatibility"] -. isolated .-> T
    K -. never imported by production use cases .-> P
~~~

建议目录/职责如下；实际迁移可先建立新目录，不要求立即移动全部旧文件：

~~~text
src/
  transport/mcp/
    registerTools.ts
    registerResources.ts
    toolHandlers/
  application/
    capabilities/
    queries/
    mutations/
      createTaskUseCase.ts
      createProjectSkeletonUseCase.ts
  domain/
    task/
    project/
    completion/
    snapshot/
    tag/
    mutation/
      lifecycle.ts          # 纯状态/转移/invariant，不碰 fs/process
      operationPolicy.ts    # operation-specific typed policy
      outcome.ts
  ports/
    omnifocusQueryPort.ts
    omnifocusMutationPort.ts
    processExecutorPort.ts
    ledgerPort.ts
    lockPort.ts
    auditPort.ts
  adapters/
    omnifocus/
      query/
      controlledMutation/
      safeJxaExecutor.ts
    state/
      fileLedger.ts
      fileLock.ts
      journal.ts
    audit/
      redactedAuditSink.ts
  composition/
    productionComposition.ts
    upstreamComposition.ts
  compat/upstream-full/
    legacyTools/
    legacyExecutor.ts
  tests/
    contract/
    application/
    adapters/
    integration/
~~~

### 6.2 迁移后的 mutation lifecycle

所有 production controlled mutation 使用共同 lifecycle kernel，但不使用 generic CRUD：

~~~text
1. transport strict parse
2. operation-specific canonicalization
3. capability/gate check
4. authorization evidence / target binding check
5. operation-specific fresh preflight
6. durable reserve(keyHash, payloadHash)
7. acquire shared mutation lock
8. persist write_started / dispatch evidence
9. call typed OmniFocus mutation port
10. persist returned canonical identity
11. exact readback through read port
12. operation-specific verifier
13. finalize verified / partial / uncertain / outcome_unknown
14. produce stable envelope and privacy-safe audit
15. replay only according to durable record
~~~

核心接口应表达“生命周期能力”，而不是表达“任意对象 CRUD”：

~~~text
MutationLifecycleStore
  reserve / read / transition / finalize

MutationLock
  withExclusiveMutationLock(operation)

ControlledMutationOperation<Input, Canonical, Identity, Verified, Output>
  canonicalize
  preflight
  dispatch
  readback
  verify
  projectResult
~~~

这里的 ControlledMutationOperation 只能由生产 composition 显式绑定到有限 operation；不能接受任意 method/name/path/fallback，也不能让上层动态拼装 mutation。

### 6.3 迁移原则

- 先冻结 create_task V4、Skeleton contract、错误码、Ledger state 和 registration tests。
- 先抽 ports 和纯状态机，再迁移实现；不要先移动目录。
- 让旧 service 通过 adapter 实现新 port，先做行为等价迁移。
- 以 golden fixtures、differential tests 和 mutation simulation 对比旧/新结果。
- 一次只迁移一个 capability：read、Inbox、Project、Tag、Parent、Skeleton 分开过 gate。
- legacy upstream-full 不进入新 production composition；只保留独立 adapter 直到明确删除授权。
- dist 改为 clean build，并对产物做 source-manifest、unexpected-file 和 package-content 检查。

## 7. 对照方案：绿地重建

### 7.1 优势

- 可以直接建立单向依赖图，消除 Domain -> Tool/Primitive 反向依赖。
- 可以从第一天统一 Ledger、lock、journal、executor、audit 和 outcome semantics。
- 可以把 Profile、capability、authorization evidence 和 runtime artifact binding 设计成一等概念。
- 可以让 upstream-full 成为真正隔离的 compatibility package，而不是 production repo 内的并行遗留树。
- 可以从 clean build/package manifest 开始，避免 stale dist 和历史实验代码泄漏到发布物。
- 可以用一套 contract test matrix 覆盖 transport、application、domain、adapter 和 integration。

### 7.2 劣势

- 需要重新证明所有当前 Domain 语义：Task kind、Project root、direct/effective/source、Completion、Snapshot、Tag、Parent qualification。
- 需要重新证明所有 mutation 边界：V4 schema、canonicalization、Ledger replay、unknown outcome、partial success、readback 和 gate。
- 旧 acceptance 文档不能直接替代新实现的行为证据。
- 迁移期间很容易出现新旧两套生产路径、双写、错误码漂移或客户端 schema 不一致。
- 若一次性切换，任何遗漏都会变成“重建后行为变化”，定位成本高于迁移式重构。

### 7.3 上限

绿地架构的合理上限是：

- 一个可复用但不泛化为 CRUD 的 controlled mutation kernel；
- 服务端签发、绑定 payload/target/generation 的 prepare/commit evidence；
- 生产、兼容、测试、Canary 完全不同的 composition root 和 artifact；
- 统一 process executor、状态 journal、redacted audit、readback verifier；
- 可重复的 offline simulation、crash recovery、differential 和 guarded integration；
- 多 transport（MCP、CLI、内部 acceptance）共享 application contract；
- 每个能力都能回答“是否注册、是否 gate-open、是否允许写、是否写后验证、是否可安全重试”。

它的绝对上限仍然不是跨系统事务：OmniFocus 外部写入与本地 Ledger 之间无法形成真正的 2PC。进程崩溃、外部进程超时、响应丢失和数据库同步异常仍可能产生 unknown outcome。最好的安全上限是：不重复写、不盲目重试、记录足够证据、保守报告不确定性，而不是宣称原子性。

## 8. 两种方案差距矩阵

| 能力/约束 | 当前 As-Is | 迁移式目标 | 绿地目标 | 优先级 |
|---|---|---|---|---|
| Domain 依赖方向 | read 大体单向，mutation/folder 有反向依赖 | ports 先行，逐支路反转 | 从零单向依赖 | P1 |
| Ledger/lock | 两种 Ledger，逻辑重复且在 Domain 内 | 共享 lifecycle port，保留 operation-specific state | 统一 journal/state machine | P1 |
| Mutation handler | 兼任 composition root 和响应映射 | transport 只组装 request/result | transport 完全薄 | P1 |
| JXA 执行 | Safe/legacy/direct 三套 | production 先统一，legacy 隔离 | 单一 executor contract | P1 |
| 授权证据 | Instructions/客户端语义为主 | 现有低风险能力保持；复杂能力引入 prepare/commit | capability + token evidence 原生支持 | P2/P1 |
| upstream-full | 同 repo、同发布物、宽能力 | 独立 compat composition/package | 独立 package 或删除 | P1/P2 |
| integration guard | utility 存在但未接入旧 suite | 迁移 suite 前先接 guard | guard 是 integration runner 前置条件 | P1 |
| 构建产物 | build 不 clean，stale dist | clean build + manifest gate | clean build/package 从零建立 | P1 |
| 依赖可复现 | 本地 node_modules 有漂移 | lockfile/clean install CI gate | reproducible build pipeline | P2 |
| 语义回归验证 | unit/protocol 强，真实 production mutation 入口有限 | differential + simulation + guarded acceptance | 同上，但从零设计 | P1 |

## 9. 推荐迁移路线与门禁

### M0：冻结当前事实

交付：current capability manifest、Tool/schema/error snapshots、依赖图、artifact inventory。
门禁：注册集合和现有测试保持不变；不改 public contract。

### M1：建立依赖规则和 Ports

交付：ports/、composition root 草图、纯 mutation outcome/state types。
门禁：Domain 不再新增 tools/* runtime import；编译和现有 tests 通过。

### M2：统一生产执行器

交付：production ProcessExecutor、严格 stdout/schema/timeout/cleanup/redaction contract。
门禁：Inbox/Project/Tag/Parent/Skeleton 的 executor simulation 和 failure classification 等价。

### M3：抽取 Ledger/Lock/Journal

交付：state adapter + 纯 lifecycle state machine；旧 Ledger 通过 adapter 运行。
门禁：replay、tombstone、concurrency、crash、corrupt state、stale lock 测试通过。

### M4：迁移 create_task

顺序：Inbox -> Project -> Tag -> Parent。
门禁：每一支路的 schema、canonical hash、preflight、readback、error envelope 和 registration tests differential green；任何 unknown outcome 不得自动重写。

### M5：迁移 Skeleton

交付：Skeleton 继续保留固定 slot topology，但复用统一 lifecycle/lock/audit ports；其 operation-specific progress state 仍独立。
门禁：Project/Group/Starter partial progress、replay、exact ancestry 和 conflict checks 不回归。

### M6：隔离 upstream-full

交付：独立 legacy adapter/composition；生产 composition 不 import legacy executor 或 mutation resolver。
门禁：错 Profile 不能看到 legacy；legacy 行为只在明确 compatibility tests 中验证。

### M7：清洁发布与集成闭环

交付：clean build、source-manifest、package-content check、dependency clean install、guarded integration runner。
门禁：不允许 source-absent JavaScript、Tree 实验产物或未授权 Tool 进入 package；integration 未通过 identity/sentinel guard 时 fail closed。

### M8：可选授权证据升级

只有在新增复杂目标、多目标、批量或不受信客户端时才引入 prepare/commit。
门禁：token 绑定 canonical target、payload hash、operation、profile、generation、expiry；commit mismatch、replay、过期和跨 profile 使用全部拒绝。

## 10. 停止条件、回滚策略与不可解决边界

### 必须停止迁移的条件

- public schema 或 Tool registration 集合出现未计划变化；
- 新旧路径的 canonical payload/hash 不一致；
- 同一 idempotency key 可能触发两个 primitive write；
- Ledger/lock 状态无法解释、损坏或出现未知 transition；
- readback identity/placement 不精确；
- mayHaveWritten=true 却提供 retry-safe 自动重试；
- integration database identity/sentinel 不匹配；
- package 仍含 source-absent/stale mutation artifact；
- 运行时 loaded flag、Profile 或 Tunnel generation 无法被观测和归因。

### 回滚优先级

1. 先关闭新增 capability gate；
2. 保留原 Ledger、audit 和 evidence，不删除未知 outcome 记录；
3. 恢复上一版 production composition/registration；
4. 对已可能写入的请求按原 key 做 readback/人工检查，禁止新 key 盲重试；
5. 只有确认无 active mutation、无未解释状态后，才清理临时 artifact。

### 不可通过架构消除的边界

- OmniFocus 外部写入与本地状态不能形成跨系统原子事务；
- 客户端是否真正展示并确认用户意图，若没有服务端 token，服务器无法独立证明；
- OmniFocus API/schema/status 行为变化仍需要 adapter probe 和 acceptance；
- 运行时 LaunchAgent/Tunnel/flags 与仓库代码天然可能漂移，必须有 live verification。

## 11. 最终判断

1. 当前 production safety controls 值得保留，不能因为架构重构而退化为 generic CRUD 或“统一万能 mutation executor”。
2. 当前最大结构问题不是 Domain read 语义，而是 mutation application/infrastructure 边界、执行器碎片化、legacy 隔离和发布产物治理。
3. 迁移式重构是现实主路线：它可以逐步逼近绿地目标，同时保留当前已验收的 contract 和 safety semantics。
4. 绿地重建是架构上限参考，适合在未来出现重大产品边界变化、无法继续兼容当前 contract，或决定拆分 production/compat 仓库时采用；当前不适合直接切换。
5. 在任何新增 mutation、复杂目标或多节点写入之前，优先完成 M1-M3；否则新增能力只会复制当前重复和边界穿透。

本次审计结论：AUDIT_COMPLETE_FOR_STATIC_REFACTOR_DESIGN。
含义：静态 As-Is 与重构设计参考已完成；不含真实运行时、依赖漏洞、Tunnel、LaunchAgent 或 OmniFocus mutation 验收结论。
