import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { registerToolsForProfile } from "../../serverRegistration.js";
import { createPhase3rSchemaProbeServer, getPhase3rProbeDefinition } from "./server.js";
import { normalizeJson, normalizedJson, normalizedSha256 } from "./normalize.js";
import { PHASE3R_PROBE_TOOLS_LIST_SHA256 } from "./hashes.js";
import type { Phase3rProbeMode } from "./schemas.js";

async function listPhase3CreateTask() {
  const server = new McpServer({ name: "phase3-contract-source", version: "1.0.0" });
  const client = new Client({ name: "phase3-contract-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  registerToolsForProfile(server, "personal-production");
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const tool = (await client.listTools()).tools.find(item => item.name === "create_task");
    if (tool === undefined) throw new Error("Phase 3 create_task is not registered");
    return normalizeJson(tool) as Record<string, any>;
  } finally {
    await client.close();
    await server.close();
  }
}

async function listProbeTool(mode: Phase3rProbeMode) {
  const { server, definition } = createPhase3rSchemaProbeServer(mode);
  const client = new Client({ name: `phase3r-contract-${mode}`, version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const listed = normalizeJson(await client.listTools()) as { tools: Array<Record<string, any>> };
    return { listed, tool: listed.tools[0], definition };
  } finally {
    await client.close();
    await server.close();
  }
}

function removeProbeMarker(tool: Record<string, any>, marker: string): Record<string, any> {
  return normalizeJson({
    ...tool,
    description: String(tool.description).replace(` ${marker}`, ""),
  }) as Record<string, any>;
}

function phase3WithoutCreatedTree(tool: Record<string, any>): Record<string, any> {
  const copy = structuredClone(tool);
  delete copy.outputSchema.properties.createdTree;
  return normalizeJson(copy) as Record<string, any>;
}

function readFixture(name: string): any {
  return JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8"));
}

describe("Phase 3R Probe offline contract equivalence", () => {
  it("keeps A-D annotations at exact mutation-Tool parity", async () => {
    const phase3 = await listPhase3CreateTask();
    expect(phase3.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
      idempotentHint: true,
    });
    for (const mode of ["A", "B", "C", "D"] as const) {
      const probe = await listProbeTool(mode);
      expect(probe.tool.annotations).toEqual(phase3.annotations);
      expect(probe.tool.annotations.readOnlyHint).toBe(false);
    }
  });

  it("Probe B input and output equal the Phase 3 create_task tools/list contract", async () => {
    const expected = await listPhase3CreateTask();
    const actual = await listProbeTool("B");
    expect(removeProbeMarker(actual.tool, actual.definition.descriptionMarker)).toEqual(expected);
    expect(normalizedSha256(actual.tool.inputSchema)).toBe(normalizedSha256(expected.inputSchema));
    expect(normalizedSha256(actual.tool.outputSchema)).toBe(normalizedSha256(expected.outputSchema));
  });

  it("Probe A equals Phase 3 except for the intentional createdTree output removal", async () => {
    const expected = phase3WithoutCreatedTree(await listPhase3CreateTask());
    const actual = await listProbeTool("A");
    expect(removeProbeMarker(actual.tool, actual.definition.descriptionMarker)).toEqual(expected);
    expect(actual.tool.outputSchema.properties).not.toHaveProperty("createdTree");
  });

  it("A and B have identical input and differ in output only by createdTree", async () => {
    const a = await listProbeTool("A");
    const b = await listProbeTool("B");
    expect(a.tool.inputSchema).toEqual(b.tool.inputSchema);
    expect(phase3WithoutCreatedTree({ outputSchema: b.tool.outputSchema }).outputSchema)
      .toEqual(a.tool.outputSchema);
  });

  it("C is a strict explicit branch wrapper and D is a strict standalone Tree shape", async () => {
    const c = await listProbeTool("C");
    expect(c.tool.inputSchema).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: ["requestKind"],
      properties: {
        requestKind: { type: "string", enum: ["single", "tree"] },
        single: { type: "object", additionalProperties: false },
        tree: { type: "object", additionalProperties: false },
      },
    });
    const d = await listProbeTool("D");
    expect(d.tool.inputSchema.required).toEqual(expect.arrayContaining([
      "name", "destination", "idempotencyKey", "tree",
    ]));
    expect(d.tool.inputSchema.properties.tree.properties.nodes).toMatchObject({
      minItems: 1,
      maxItems: 4,
    });
  });

  it("produces stable non-colliding local tools/list hashes for A-D", async () => {
    const hashes: string[] = [];
    for (const mode of ["A", "B", "C", "D"] as const) {
      const probe = await listProbeTool(mode);
      hashes.push(normalizedSha256(probe.listed));
      expect(normalizedSha256(probe.listed)).toMatch(/^[a-f0-9]{64}$/);
    }
    expect(new Set(hashes).size).toBe(4);
  });

  it("matches the saved normalized Phase 3 expected fixture and hash", async () => {
    const expected = await listPhase3CreateTask();
    const fixture = readFixture("phase3-create-task.expected.normalized.json");
    const hashes = readFixture("schema-hashes.json");
    expect(JSON.parse(normalizedJson(expected))).toEqual(fixture);
    expect(normalizedSha256(expected.inputSchema)).toBe(hashes.phase3Expected.inputSchema);
    expect(normalizedSha256(expected.outputSchema)).toBe(hashes.phase3Expected.outputSchema);
    expect(normalizedSha256(expected)).toBe(hashes.phase3Expected.tool);
  });

  it("persists expected === actual for B and the one-field A projection", async () => {
    const expected = await listPhase3CreateTask();
    const a = readFixture("probe-a-create-task.contract.normalized.json");
    const b = readFixture("probe-b-create-task.contract.normalized.json");
    const hashes = readFixture("schema-hashes.json");
    expect(b).toEqual(JSON.parse(normalizedJson(expected)));
    expect(a).toEqual(JSON.parse(normalizedJson(phase3WithoutCreatedTree(expected))));
    expect(normalizedSha256(a)).toBe(hashes.probes.A.contractTool);
    expect(normalizedSha256(b)).toBe(hashes.probes.B.contractTool);
    expect(hashes.probes.B.contractTool).toBe(hashes.phase3Expected.tool);
  });

  it.each(["A", "B", "C", "D"] as const)(
    "matches the saved normalized Probe %s tools/list fixture and hashes",
    async mode => {
      const actual = await listProbeTool(mode);
      const fixture = readFixture(`probe-${mode.toLowerCase()}-tools-list.normalized.json`);
      const hashes = readFixture("schema-hashes.json").probes[mode];
      expect(JSON.parse(normalizedJson(actual.listed))).toEqual(fixture);
      expect(normalizedSha256(actual.tool.inputSchema)).toBe(hashes.inputSchema);
      expect(normalizedSha256(actual.tool.outputSchema)).toBe(hashes.outputSchema);
      expect(normalizedSha256(actual.listed)).toBe(hashes.toolsList);
      expect(PHASE3R_PROBE_TOOLS_LIST_SHA256[mode]).toBe(hashes.toolsList);
    },
  );
});
