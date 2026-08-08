# OmniFocus-MCP v2 文档

本目录是 OmniFocus-MCP v2 的专属文档空间。v2 的产品需求、项目启动门禁，以及后续形成的系统架构、依赖规则、契约、设计和实施计划均应归入本目录或其子目录。

## 当前文件

- [PRODUCT_REQUIREMENTS_BASELINE.md](./PRODUCT_REQUIREMENTS_BASELINE.md)：已冻结的 Product Requirements Baseline V1.0，是 v2 用户价值、产品原则、质量要求和范围边界的正式来源。
- [PROJECT_ENTRY_CRITERIA.md](./PROJECT_ENTRY_CRITERIA.md)：Phase 0 项目启动硬门禁；在用户完成 Tag 大幅精简和 OmniFocus 维护、重新读取维护后事实并冻结 Priority Tag 契约前，不得开始 v2 实施计划或代码搭建。
- [TOP_LEVEL_ARCHITECTURE.md](./TOP_LEVEL_ARCHITECTURE.md)：已冻结的 Top-Level Architecture Baseline V1.0；第 1～8 节是 v2 系统组成、三层边界、依赖方向、Canonical Fact 与能力组合边界的正式 `ARCH / Invariant` 来源。
- [SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md](./SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md)：已冻结的 v2 架构设计信息全集 / Source of Extraction（提取源），保存系统组成、三层职责、依赖方向、读写主干、Canonical Fact、写入安全核心、候选方案和研究依据；它不是所有内容均具同等规范效力的单一架构契约。

## 冻结信息全集的使用规则

`SYSTEM_ARCHITECTURE_AND_DEPENDENCY.md` 保持为冻结快照。后续不在其中继续追加或收敛设计；分类、提取、接受、否决和替代关系应记录在独立的提取索引、架构基线、专项契约、ADR 或 Adapter 设计中。后续正式接受的提取文档在其明确范围内承担规范职责，冻结信息全集继续承担完整背景与可追溯来源职责。

## 后续文件归档规则

从 Product Requirements Baseline V1.0 冻结后产生的 v2 文档，应统一放在 `docs/v2/` 下。当前文件数量较少，暂时保持扁平结构；文档增加后，可以在本目录内按职责建立 `architecture/`、`design/`、`decisions/`、`plans/` 和 `acceptance/` 等子目录。

后续文档必须保持以下关系：

- 产品需求定义用户价值、不可违反的原则和质量要求；
- 项目启动门禁定义何时有资格进入实施；
- 顶层架构基线定义所有专项设计不得违反的系统组成、边界和依赖不变量；
- 架构与设计文档说明如何满足已冻结需求；
- 实施计划只在项目启动门禁开启并获得明确授权后形成；
- 验收文档证明实现满足需求、原则、质量和安全边界。

冻结前形成的审计、研究和绿地架构方向材料仍保留在其原有 `docs/audits/`、`docs/design/` 等位置，作为历史输入和研究证据；除非后续明确接受或迁移，它们不自动成为 v2 冻结契约。

## 与当前生产系统的边界

本目录描述 v2 的产品目标和后续设计，不代表当前生产系统已经实现这些能力。当前 v1 生产事实仍以代码、注册测试、已接受 ADR、[PROJECT_STATUS.md](../PROJECT_STATUS.md) 和 [SOURCE_MAP.md](../SOURCE_MAP.md) 为准。
