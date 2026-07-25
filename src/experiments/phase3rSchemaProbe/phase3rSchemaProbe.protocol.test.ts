import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";
import {
  createPhase3rSchemaProbeServer,
  getPhase3rProbeDefinition,
  type Phase3rProbeLogEvent,
} from "./server.js";
import type { Phase3rProbeMode } from "./schemas.js";

const key = "123e4567-e89b-42d3-a456-426614174000";
const modes = ["A", "B", "C", "D"] as const;

function treeInput() {
  return {
    name: "private-root-name",
    note: "private-root-note",
    destination: { kind: "project", projectId: "private-project-id" },
    idempotencyKey: key,
    tagIds: ["private-root-tag"],
    tree: {
      rootNodeId: "private-root-node",
      nodes: [{
        nodeId: "private-child-node",
        parentNodeId: "private-root-node",
        name: "private-child-name",
        note: "private-child-note",
        tagIds: ["private-child-tag"],
      }],
    },
  };
}

function argumentsForMode(mode: Phase3rProbeMode): Record<string, unknown> {
  const input = treeInput();
  if (mode === "C") return { requestKind: "tree", tree: input };
  return input;
}

async function harness(mode: Phase3rProbeMode, events: Phase3rProbeLogEvent[] = []) {
  const { server, definition } = createPhase3rSchemaProbeServer(mode, event => events.push(event));
  const client = new Client({ name: `phase3r-test-client-${mode}`, version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { server, client, definition };
}

async function close(client: Client, server: McpServer): Promise<void> {
  await client.close();
  await server.close();
}

describe("Phase 3R isolated Schema Probe MCP protocol", () => {
  it.each(modes)("Probe %s initializes with a unique server and Tool identity", async mode => {
    const { server, client, definition } = await harness(mode);
    try {
      expect(client.getServerVersion()).toEqual({
        name: definition.serverName,
        version: definition.serverVersion,
      });
      expect(client.getInstructions()).toContain(`Schema-only probe ${mode}`);
      const listed = await client.listTools();
      expect(listed.tools).toHaveLength(1);
      expect(listed.tools[0].name).toBe(definition.toolName);
      expect(listed.tools[0].description).toContain(definition.descriptionMarker);
      expect(listed.tools[0].inputSchema.additionalProperties).toBe(false);
      expect(listed.tools[0].outputSchema?.additionalProperties).toBe(false);
      expect(listed.tools[0].annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
        idempotentHint: true,
      });
    } finally {
      await close(client, server);
    }
  });

  it("keeps root, tree, node, and destination objects strict in A and B", async () => {
    for (const mode of ["A", "B"] as const) {
      const { server, client } = await harness(mode);
      try {
        const [tool] = (await client.listTools()).tools as any[];
        expect(tool.inputSchema.additionalProperties).toBe(false);
        expect(tool.inputSchema.required).not.toContain("tree");
        expect(tool.inputSchema.properties.tree).toMatchObject({
          type: "object",
          additionalProperties: false,
          required: ["rootNodeId", "nodes"],
        });
        expect(tool.inputSchema.properties.tree.properties.nodes).toMatchObject({
          type: "array",
          minItems: 1,
          maxItems: 4,
        });
        expect(tool.inputSchema.properties.tree.properties.nodes.items.additionalProperties).toBe(false);
        const destinations = tool.inputSchema.properties.destination.anyOf;
        expect(destinations).toHaveLength(3);
        expect(destinations.every((item: any) => item.additionalProperties === false)).toBe(true);
      } finally {
        await close(client, server);
      }
    }
  });

  it.each(modes)("Probe %s returns only the fixed response and never echoes arguments", async mode => {
    const events: Phase3rProbeLogEvent[] = [];
    const { server, client, definition } = await harness(mode, events);
    try {
      const result = await client.callTool({
        name: definition.toolName,
        arguments: argumentsForMode(mode),
      });
      expect(result.isError).not.toBe(true);
      expect(result.content).toEqual([{
        type: "text",
        text: JSON.stringify({ success: true, probe: mode }),
      }]);
      expect(result.structuredContent).toBeDefined();
      const serialized = JSON.stringify({ result, events });
      for (const privateValue of [
        "private-root-name",
        "private-root-note",
        "private-project-id",
        "private-root-node",
        "private-child-node",
        "private-child-name",
        "private-child-note",
        "private-root-tag",
        "private-child-tag",
        key,
      ]) {
        expect(serialized).not.toContain(privateValue);
      }
      expect(events).toEqual([{
        mode,
        event: "call_succeeded",
        resultCode: "static_probe_success",
      }]);
    } finally {
      await close(client, server);
    }
  });

  it.each(modes)("Probe %s rejects unknown fields before a successful static call", async mode => {
    const events: Phase3rProbeLogEvent[] = [];
    const { server, client, definition } = await harness(mode, events);
    try {
      const result = await client.callTool({
        name: definition.toolName,
        arguments: { ...argumentsForMode(mode), unexpected: true },
      });
      expect(result.isError).toBe(true);
      expect(events).toEqual([]);
    } finally {
      await close(client, server);
    }
  });

  it.each(modes)("Probe %s publishes no Resources or prompts capability", async mode => {
    const { server, client } = await harness(mode);
    try {
      expect(client.getServerCapabilities()).not.toHaveProperty("resources");
      expect(client.getServerCapabilities()).not.toHaveProperty("prompts");
      await expect(client.listResources()).rejects.toThrow();
      await expect(client.listPrompts()).rejects.toThrow();
    } finally {
      await close(client, server);
    }
  });

  it("enforces C branch relations and D tree topology without any executor", async () => {
    const c = await harness("C");
    try {
      const missing = await c.client.callTool({
        name: c.definition.toolName,
        arguments: { requestKind: "tree" },
      });
      expect(missing.isError).toBe(true);
      const mismatched = await c.client.callTool({
        name: c.definition.toolName,
        arguments: { requestKind: "single", tree: treeInput() },
      });
      expect(mismatched.isError).toBe(true);
    } finally {
      await close(c.client, c.server);
    }

    const d = await harness("D");
    try {
      const input = treeInput();
      input.tree.nodes[0].parentNodeId = "future-node";
      const result = await d.client.callTool({
        name: d.definition.toolName,
        arguments: input,
      });
      expect(result.isError).toBe(true);
    } finally {
      await close(d.client, d.server);
    }
  });

  it.each(["A", "B"] as const)(
    "Probe %s revalidates V4 relations after strict wire parsing",
    async mode => {
      const events: Phase3rProbeLogEvent[] = [];
      const probe = await harness(mode, events);
      try {
        const result = await probe.client.callTool({
          name: probe.definition.toolName,
          arguments: {
            name: "Single",
            destination: { kind: "inbox" },
            idempotencyKey: key,
            tagIds: ["duplicate", "duplicate"],
          },
        });
        expect(result.isError).toBe(true);
        expect(events).toEqual([{
          mode,
          event: "call_rejected",
          resultCode: "invalid_arguments",
        }]);
      } finally {
        await close(probe.client, probe.server);
      }
    },
  );

  it("defines four unique server identities and markers", () => {
    const definitions = modes.map(getPhase3rProbeDefinition);
    expect(new Set(definitions.map(item => item.serverName)).size).toBe(4);
    expect(new Set(definitions.map(item => item.serverVersion)).size).toBe(4);
    expect(new Set(definitions.map(item => item.descriptionMarker)).size).toBe(4);
    expect(definitions.find(item => item.mode === "D")?.toolName)
      .toBe("phase3r_create_task_tree_schema_probe");
  });
});
