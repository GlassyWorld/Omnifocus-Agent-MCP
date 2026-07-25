# Phase 3R 独立 Schema Probe

此目录只用于 Phase 3R 客户端 Schema 兼容性诊断。Probe 不注册到 production
`serverRegistration`，没有 OmniFocus、Ledger、lock、audit、JXA 或生产状态目录依赖，也没有可通过环境变量开启的 executor。

四种模式每次只发布一个 Tool：

- `A`：Phase 3 optional nested Tree input；output 不含 `createdTree` 扩展。
- `B`：Phase 3 optional nested Tree input 和 optional `createdTree` output。
- `C`：测试用 strict explicit branch wrapper。
- `D`：独立的 `phase3r_create_task_tree_schema_probe` Tree Tool。

本地构建后可使用以下入口；在 Phase 3R-MW 获得独立批准前，不得连接 Tunnel：

```bash
node dist/experiments/phase3rSchemaProbe/cli.js A
```

入口只接受 `A`、`B`、`C` 或 `D` 启动参数。调用结果完全固定，不回显参数；A/B
为满足 MCP SDK 1.29 的 output validation，会附带固定且与参数无关的 V4-shaped
`structuredContent`。

`fixtures/` 保存本地 MCP `tools/list` 的 normalized JSON 和 SHA-256。测试从真实
Phase 3 本地 registration 生成 expected contract，再与独立 Probe 的 actual contract
比较。Probe 运行入口本身不导入 production Schema。

`/private/tmp/phase3r-local-schema-probe.mjs` 曾启动完整 `dist/server.js`，属于不满足
隔离要求的 unsafe prototype，禁止用于任何后续维护窗口。
