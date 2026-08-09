# Persistent Priority Tag Contract

| 项目 | 内容 |
|---|---|
| 版本 | V1.0 |
| 冻结日期 | 2026-08-09 |
| 事实快照时间 | 2026-08-09 21:11:44 +0800 |
| 状态 | Frozen Contract（已冻结契约） |
| 归属 | Mutation / Domain Semantics |
| 适用范围 | OmniFocus-MCP v2 Persistent Priority |

## 1. 契约目的

本文是 Persistent Priority 的正式语义与本地 OmniFocus Tag identity 绑定来源。它冻结：

- Priority Tag 的名称和完整层级；
- `P1`、`P2`、`P3` 的等级定义；
- 本次 fresh read 取得的 canonical identities；
- OmniFocus 原生互斥关系；
- AI recommendation 映射为 Persistent Priority 时不得违反的安全边界。

本文不定义 AI 如何产生 Priority recommendation，不把 Priority 变成 OmniFocus 原始事实，也不构成任何 mutation 授权。

## 2. 已验证的 OmniFocus 事实

### 2.1 Priority Group

| 字段 | 已验证值 |
|---|---|
| Name | `Priority` |
| Canonical ID | `goCVjVYXNA_` |
| Full Path | `Priority` |
| Status | `active` |
| Parent | 无；root Tag |
| `childrenAreMutuallyExclusive` | `true` |
| Direct Children | `P1`、`P2`、`P3`，无其他直接子项 |

### 2.2 Priority Levels

| Level | Canonical ID | Full Path | Status | Parent ID | Mutually Exclusive Group ID |
|---|---|---|---|---|---|
| `P1` | `g7fE1xRkx9O` | `Priority / P1` | `active` | `goCVjVYXNA_` | `goCVjVYXNA_` |
| `P2` | `g0DbhiF0aKK` | `Priority / P2` | `active` | `goCVjVYXNA_` | `goCVjVYXNA_` |
| `P3` | `gTmA-faZy3i` | `Priority / P3` | `active` | `goCVjVYXNA_` | `goCVjVYXNA_` |

三项均为叶 Tag，当前没有子项。`Priority` 父组的原生互斥设置表示同一 Task 最多拥有 `P1`、`P2`、`P3` 中的一项；它不要求每个 Task 必须拥有 Priority Tag。

## 3. 冻结的等级语义

等级顺序为：

```text
P1 > P2 > P3
```

| Level | 正式含义 | 使用约束 |
|---|---|---|
| `P1` | 当前阶段必须优先保护时间和注意力的少数任务 | 数量应保持很少；不自动产生 `flagged` 或日期。 |
| `P2` | 重要、应在当前计划周期内推进的任务 | 可以等待 P1 或日程容量。 |
| `P3` | 正常待办 | 实际顺序继续由 context、available time 和 Project 顺序决定。 |

Priority 表达相对注意力与资源顺序，不等同于 urgency、due date、planned date、defer date、estimated duration、flagged 或普通上下文 Tag。

没有 Persistent Priority 的 Task 不携带 `Priority` 组的任何子 Tag；这是一种合法状态，不得自动补成 `P3`。

## 4. AI Recommendation 与持久化映射

### 4.1 AI Recommendation

- AI 可以提出临时 `P1`、`P2` 或 `P3` recommendation；
- recommendation 属于 inference，不属于 Canonical OmniFocus Fact；
- recommendation 不自动产生 mutation，也不要求跨会话持久化。

### 4.2 Persistent Priority

只有在用户明确确认创建任务并明确同意持久化 Priority 时，Application 才可以把等级映射为本契约中的既有 Tag canonical ID：

| Confirmed Level | Tag ID |
|---|---|
| `P1` | `g7fE1xRkx9O` |
| `P2` | `g0DbhiF0aKK` |
| `P3` | `gTmA-faZy3i` |

映射必须同时满足：

- 每个待创建 Task 最多选择一个 Priority level；
- 用户没有确认 Persistent Priority 时，不添加任何 Priority Tag；
- `P1` 不自动推导 `flagged=true`；
- Priority 不自动生成或修改 due、planned、defer 等日期；
- Priority 不自动改变 destination、普通 Tag、note 或其他属性；
- 当前范围不修改已有 Task 的 Priority Tag；已有 Task 仍由用户维护。

## 5. Canonical Identity 与运行时安全边界

本契约中的 canonical IDs 是 2026-08-09 fresh read 的事实绑定，不是长期 mutation authorization token。

任何未来受控创建在写入前仍必须：

1. 使用只读 Tag discovery 重新读取目标 Priority Tag；
2. 精确匹配 name、full path、status、parent identity 和 mutually-exclusive group identity；
3. 确认目标 Tag 及其完整 ancestor chain 均为 Active；
4. 只把 fresh read 返回的 canonical ID 传入 mutation；
5. 写后以 actual canonical Tag ID set 做 exact readback verification。

如果 name、path、status、canonical ID、parent、互斥设置或直接子项集合与本文不一致，必须 fail-closed：不得猜测、按名称 fallback、静默省略 Priority 或自动创建替代 Tag。

## 6. 用户维护与系统权限边界

- `Priority`、`P1`、`P2`、`P3` 由用户在 OmniFocus 中维护；
- MCP 不创建、重命名、移动、删除、停用或恢复这些 Tag；
- MCP 不改变 `Priority` 组的互斥设置；
- AI 的分析、建议或 Review 结果不构成修改这些 Tag 或已有 Task 的授权；
- 用户若主动调整等级语义或 Tag 结构，必须重新执行只读 preflight 并更新本契约版本。

## 7. 漂移与失效条件

发生以下任一情况时，本契约的 identity binding 进入 `Review Required`，不得继续作为当前绑定依据：

- `Priority` 或任一等级被重命名、移动、重建、停用或删除；
- canonical ID 或完整路径变化；
- `Priority.childrenAreMutuallyExclusive` 不再为 `true`；
- `Priority` 增加或减少直接子项；
- `P1`、`P2`、`P3` 不再同时属于同一个互斥组；
- 用户改变 P1/P2/P3 的正式含义或顺序。

更新时必须记录新的 fresh-read evidence、差异、用户确认和契约版本；不得静默覆盖。

## 8. 冻结证据

本次使用当前仓库 `personal-production` 的只读 `search_tags` 实现路径：

```text
readTags.js
→ readTags primitive
→ adaptRawTagSnapshot
→ searchTags
→ structured Tag facts
```

查询覆盖 `active`、`on_hold`、`dropped` 三种状态：

- `P1`：matched 1，returned 1，truncated false；
- `P2`：matched 1，returned 1，truncated false；
- `P3`：matched 1，returned 1，truncated false；
- `Priority`：matched 4，returned 4，truncated false。

父节点查询同时证实 direct child IDs 恰好对应 `P1`、`P2`、`P3`，且 `childrenAreMutuallyExclusive=true`。查询过程未调用 mutation Tool，未创建、修改或删除任何 OmniFocus 数据。

## 9. V1.0 冻结结论

Persistent Priority Tag Contract V1.0 冻结以下闭包：

```text
Priority root group
+ Active P1/P2/P3 leaves
+ one native mutually-exclusive group
+ P1 > P2 > P3 semantics
+ explicit-user-confirmation-only persistence
+ fresh-read identity verification
+ fail-closed drift handling
```

该闭包满足 Product Requirements Baseline UR-07，但不授权代码实现、生产 Tool surface 变化或任何真实 mutation。
