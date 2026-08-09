# OmniFocus-MCP v2 文档

本目录是 OmniFocus-MCP v2 的专属文档空间。v2 的产品需求、项目启动门禁，以及后续形成的系统架构、依赖规则、契约、设计和实施计划均应归入本目录或其子目录。

## 当前文件

- [PRODUCT_REQUIREMENTS_BASELINE.md](./PRODUCT_REQUIREMENTS_BASELINE.md)：已冻结的 Product Requirements Baseline V1.0，是 v2 用户价值、产品原则、质量要求和范围边界的正式来源。
- [PROJECT_ENTRY_CRITERIA.md](./PROJECT_ENTRY_CRITERIA.md)：Phase 0 项目启动门禁；Tag/OmniFocus 维护及 Priority fresh-read preflight 已完成，Persistent Priority Tag Contract V1.0 已冻结。Project Entry 通过不等于代码实施授权。
- [TOP_LEVEL_ARCHITECTURE.md](./TOP_LEVEL_ARCHITECTURE.md)：已冻结的 Top-Level Architecture Baseline V1.0；第 1～8 节是 v2 系统组成、三层边界、依赖方向、Canonical Fact 与能力组合边界的正式 `ARCH / Invariant` 来源。
- [SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md](./SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md)：已冻结的 v2 架构设计信息全集 / Source of Extraction（提取源），保存系统组成、三层职责、依赖方向、读写主干、Canonical Fact、写入安全核心、候选方案和研究依据；它不是所有内容均具同等规范效力的单一架构契约。

## 当前专项契约

- [Persistent Priority Tag Contract V1.0](./contracts/PERSISTENT_PRIORITY_TAG_CONTRACT.md)：已冻结的 Persistent Priority 等级语义、`Priority / P1|P2|P3` canonical binding、互斥规则、fresh-read 验证和 drift fail-closed 边界。

## 当前设计计划

- [Read Walking Skeleton Implementation Readiness Plan V1.0](./plans/READ_WALKING_SKELETON_IMPLEMENTATION_READINESS_PLAN.md)：已冻结的实施准备规划基线；从实际工程骨架反向倒推 Read 最小合同、工程基线、验收矩阵和 readiness gates，不授权代码实现。
- [V2 Project Roadmap V1.0](./plans/V2_PROJECT_ROADMAP.md)：已冻结的项目路线图基线；Project Entry preflight 已完成，下一控制点是获得明确范围后启动 Read 设计，后续阶段仍受 Readiness、实施计划和授权门禁约束。

## 冻结信息全集的使用规则

`SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md` 保持为冻结快照。后续不在其中继续追加或收敛设计；分类、提取、接受、否决和替代关系应记录在独立的提取索引、架构基线、专项契约、ADR 或 Adapter 设计中。后续正式接受的提取文档在其明确范围内承担规范职责，冻结信息全集继续承担完整背景与可追溯来源职责。

其第 20 节保留 2026-08-08 冻结时的门禁状态，只作为历史快照，不用于判断当前 Project Entry 状态。当前门禁和下一控制点以 [PROJECT_ENTRY_CRITERIA.md](./PROJECT_ENTRY_CRITERIA.md) 与 [PROJECT_CONTROL_STATUS.md](../project-control/PROJECT_CONTROL_STATUS.md) 为准。

## 后续文件归档规则

从 Product Requirements Baseline V1.0 冻结后产生的 v2 文档，应统一放在 `docs/v2/` 下。当前已使用 `contracts/` 保存专项契约、`plans/` 保存规划基线；后续可按职责增加 `architecture/`、`design/`、`decisions/` 和 `acceptance/` 等子目录。

后续文档必须保持以下关系：

- 产品需求定义用户价值、不可违反的原则和质量要求；
- 项目启动门禁定义何时可以离开等待状态，以及启动后必须先完成哪些事实 preflight；
- 顶层架构基线定义所有专项设计不得违反的系统组成、边界和依赖不变量；
- 架构与设计文档说明如何满足已冻结需求；
- 代码实施计划只在 Project Entry preflight、专项基线和 Readiness Review 完成后形成，并须另获明确授权才能执行；
- 验收文档证明实现满足需求、原则、质量和安全边界。

冻结前形成的审计、研究和绿地架构方向材料仍保留在其原有 `docs/audits/`、`docs/design/` 等位置，作为历史输入和研究证据；除非后续明确接受或迁移，它们不自动成为 v2 冻结契约。

## 与当前生产系统的边界

本目录描述 v2 的产品目标和后续设计，不代表当前生产系统已经实现这些能力。当前 v1 生产事实仍以代码、注册测试、已接受 ADR、[PROJECT_STATUS.md](../PROJECT_STATUS.md) 和 [SOURCE_MAP.md](../SOURCE_MAP.md) 为准。
