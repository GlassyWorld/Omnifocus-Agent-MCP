import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it } from "vitest";
import {
  makePhase0Success,
  parsePhase0ResultForInput,
  parsePhase0SuccessForInput,
  phase0OutputSchema,
  phase0RelationAwareInputSchema,
  phase0WireInputSchema,
} from "./phase0Schemas.js";

const key = "123e4567-e89b-42d3-a456-426614174000";

function makeTreeInput(nodeCount: number) {
  return {
    name: "Root",
    destination: { kind: "inbox" as const },
    idempotencyKey: key,
    tree: {
      rootNodeId: "n0",
      nodes: Array.from({ length: nodeCount - 1 }, (_, index) => ({
        nodeId: `n${index + 1}`,
        parentNodeId: "n0",
        name: `Node ${index + 1}`,
      })),
    },
  };
}

async function createLocalProtocolHarness(
  resultMode: "success" | "partial" | "unknown" = "success",
) {
  const server = new McpServer({ name: "phase0-tree-v5-server", version: "0.0.0" });
  server.registerTool(
    "phase0_create_task_tree_v5",
    {
      description: "Unregistered Phase 0 protocol spike; no mutation capability.",
      inputSchema: phase0WireInputSchema,
      outputSchema: phase0OutputSchema,
    },
    async raw => {
      const input = phase0RelationAwareInputSchema.parse(raw);
      if (resultMode === "partial") {
        const result = {
          success: false as const,
          error: {
            code: "partial_success" as const,
            reportComplete: true as const,
            mayHaveWritten: true as const,
            retrySafe: false as const,
            failureScope: "parent_structure" as const,
            knownNodes: [{ nodeId: input.tree!.rootNodeId, state: "group_formed" as const, taskId: "fake-task-n0" }],
            notAttemptedNodeIds: input.tree!.nodes.map(node => node.nodeId),
          },
        };
        parsePhase0ResultForInput(input, result);
        return {
          isError: true,
          content: [{ type: "text" as const, text: JSON.stringify(result) }],
        };
      }
      if (resultMode === "unknown") {
        const result = {
          success: false as const,
          error: {
            code: "outcome_unknown" as const,
            reason: "outcome_unknown" as const,
            reportComplete: false as const,
            mayHaveWritten: true as const,
            retrySafe: false as const,
            uncertainNodeId: input.tree!.rootNodeId,
            knownNodes: [{ nodeId: input.tree!.rootNodeId, state: "outcome_unknown" as const }],
            notAttemptedNodeIds: input.tree!.nodes.map(node => node.nodeId),
          },
        };
        parsePhase0ResultForInput(input, result);
        return {
          isError: true,
          content: [{ type: "text" as const, text: JSON.stringify(result) }],
        };
      }
      const output = makePhase0Success(input);
      parsePhase0SuccessForInput(input, output);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(output) }],
        structuredContent: output,
      };
    },
  );
  const client = new Client({ name: "phase0-tree-v5-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, server };
}

describe("create_task Tree V5 Phase 0 SDK/protocol spike", () => {
  it("publishes optional strict tree input and optional strict createdTree output", async () => {
    const { client, server } = await createLocalProtocolHarness();
    try {
      const listed = await client.listTools();
      const tool = listed.tools.find(item => item.name === "phase0_create_task_tree_v5");
      expect(tool).toBeDefined();

      const input = tool!.inputSchema as Record<string, any>;
      expect(input.additionalProperties).toBe(false);
      expect(input.required).not.toContain("tree");
      const tree = input.properties.tree;
      expect(tree.additionalProperties).toBe(false);
      expect(tree.required).toEqual(["rootNodeId", "nodes"]);
      const node = tree.properties.nodes.items;
      expect(node.additionalProperties).toBe(false);
      expect(node.required).toEqual(expect.arrayContaining(["nodeId", "parentNodeId", "name"]));

      const output = tool!.outputSchema as Record<string, any>;
      expect(output.additionalProperties).toBe(false);
      expect(output.required).not.toContain("createdTree");
      const createdTree = output.properties.createdTree;
      expect(createdTree.additionalProperties).toBe(false);
      expect(createdTree.properties.nodes.items.additionalProperties).toBe(false);
      expect(createdTree.properties.nodes.items.properties.task.additionalProperties).toBe(false);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it.each([2, 5, 10, 20])(
    "roundtrips a %i-node V5 tree through local callTool",
    async nodeCount => {
      const { client, server } = await createLocalProtocolHarness();
      try {
        const input = makeTreeInput(nodeCount);
        const result = await client.callTool({
          name: "phase0_create_task_tree_v5",
          arguments: input,
        });
        expect(result.isError).not.toBe(true);
        expect(result.structuredContent).toEqual(
          JSON.parse((result.content as Array<{ text: string }>)[0].text),
        );
        expect((result.structuredContent as any).createdTree.nodes).toHaveLength(nodeCount);
        expect(() => parsePhase0SuccessForInput(input, result.structuredContent)).not.toThrow();
      } finally {
        await client.close();
        await server.close();
      }
    },
  );

  it.each([
    { kind: "inbox" as const },
    { kind: "project" as const, projectId: "project-1" },
    { kind: "parentTask" as const, parentTaskId: "parent-1" },
  ])("roundtrips each V4 root destination with per-node Tags", async destination => {
    const { client, server } = await createLocalProtocolHarness();
    try {
      const tagged = {
        ...makeTreeInput(2),
        destination,
        tagIds: ["tag-root"],
        tree: {
          ...makeTreeInput(2).tree,
          nodes: [{ ...makeTreeInput(2).tree.nodes[0], tagIds: ["tag-child"] }],
        },
      };
      const result = await client.callTool({
        name: "phase0_create_task_tree_v5",
        arguments: tagged,
      });
      expect(result.isError).not.toBe(true);
      expect(() => parsePhase0ResultForInput(tagged, result.structuredContent)).not.toThrow();
    } finally {
      await client.close();
      await server.close();
    }
  });

  it.each(["partial", "unknown"] as const)(
    "roundtrips a strict %s MCP error report without structured success",
    async resultMode => {
      const { client, server } = await createLocalProtocolHarness(resultMode);
      try {
        const treeInput = makeTreeInput(2);
        const result = await client.callTool({
          name: "phase0_create_task_tree_v5",
          arguments: treeInput,
        });
        expect(result.isError).toBe(true);
        expect(result).not.toHaveProperty("structuredContent");
        const parsedText = JSON.parse((result.content as Array<{ text: string }>)[0].text);
        expect(() => parsePhase0ResultForInput(treeInput, parsedText)).not.toThrow();
      } finally {
        await client.close();
        await server.close();
      }
    },
  );

  it("roundtrips V4 and enforces V4/V5 output relations", async () => {
    const v4Input = {
      name: "One task",
      destination: { kind: "inbox" as const },
      idempotencyKey: key,
    };
    const v4Output = makePhase0Success(phase0RelationAwareInputSchema.parse(v4Input));
    expect(v4Output).not.toHaveProperty("createdTree");
    expect(() => parsePhase0SuccessForInput(v4Input, v4Output)).not.toThrow();

    expect(() => parsePhase0SuccessForInput(v4Input, {
      ...v4Output,
      createdTree: makePhase0Success(
        phase0RelationAwareInputSchema.parse(makeTreeInput(2)),
      ).createdTree,
    })).toThrow(/branch relation/);

    const v5Input = makeTreeInput(2);
    const v5Output = makePhase0Success(phase0RelationAwareInputSchema.parse(v5Input));
    const { createdTree: _createdTree, ...missingTreeOutput } = v5Output;
    expect(() => parsePhase0SuccessForInput(v5Input, missingTreeOutput)).toThrow(/branch relation/);
    expect(() => parsePhase0SuccessForInput(v5Input, {
      ...v5Output,
      createdTree: {
        nodes: v5Output.createdTree!.nodes.map((node, index) => index === 1
          ? { ...node, nodeId: "different" }
          : node),
      },
    })).toThrow(/exactly match/);
  });

  it("rejects unknown root, tree and node properties plus relation violations", () => {
    expect(phase0RelationAwareInputSchema.safeParse({
      ...makeTreeInput(2),
      unknown: true,
    }).success).toBe(false);
    expect(phase0RelationAwareInputSchema.safeParse({
      ...makeTreeInput(2),
      tree: { ...makeTreeInput(2).tree, unknown: true },
    }).success).toBe(false);
    expect(phase0RelationAwareInputSchema.safeParse({
      ...makeTreeInput(2),
      tree: {
        rootNodeId: "n0",
        nodes: [{ ...makeTreeInput(2).tree.nodes[0], unknown: true }],
      },
    }).success).toBe(false);
    expect(phase0RelationAwareInputSchema.safeParse({
      ...makeTreeInput(2),
      tree: {
        rootNodeId: "n0",
        nodes: [{ nodeId: "n1", parentNodeId: "later", name: "bad order" }],
      },
    }).success).toBe(false);
  });

  it("fails closed on node, depth, aggregate note and aggregate Tag limits", () => {
    expect(phase0RelationAwareInputSchema.safeParse(makeTreeInput(21)).success).toBe(false);

    const depthSixNodes = Array.from({ length: 5 }, (_, index) => ({
      nodeId: `n${index + 1}`,
      parentNodeId: `n${index}`,
      name: `Depth ${index + 2}`,
    }));
    expect(phase0RelationAwareInputSchema.safeParse({
      ...makeTreeInput(2),
      tree: { rootNodeId: "n0", nodes: depthSixNodes },
    }).success).toBe(false);

    expect(phase0RelationAwareInputSchema.safeParse({
      ...makeTreeInput(3),
      note: "a".repeat(20_000),
      tree: {
        ...makeTreeInput(3).tree,
        nodes: makeTreeInput(3).tree.nodes.map(node => ({
          ...node,
          note: "b".repeat(20_000),
        })),
      },
    }).success).toBe(false);

    const fiveTags = ["t0", "t1", "t2", "t3", "t4"];
    expect(phase0RelationAwareInputSchema.safeParse({
      ...makeTreeInput(11),
      tagIds: fiveTags,
      tree: {
        ...makeTreeInput(11).tree,
        nodes: makeTreeInput(11).tree.nodes.map(node => ({ ...node, tagIds: fiveTags })),
      },
    }).success).toBe(false);

    expect(phase0RelationAwareInputSchema.safeParse({
      ...makeTreeInput(5),
      tagIds: ["root-0", "root-1", "root-2", "root-3", "root-4"],
      tree: {
        ...makeTreeInput(5).tree,
        nodes: makeTreeInput(5).tree.nodes.map((node, index) => ({
          ...node,
          tagIds: Array.from({ length: 5 }, (_, tagIndex) => `n${index}-tag-${tagIndex}`),
        })),
      },
    }).success).toBe(false);
  });

  it("requires failedNodeId only for node-scoped partial reports", () => {
    const base = {
      success: false as const,
      error: {
        code: "partial_success" as const,
        reportComplete: true as const,
        mayHaveWritten: true as const,
        retrySafe: false as const,
        knownNodes: [],
        notAttemptedNodeIds: [],
      },
    };
    expect(() => parsePhase0ResultForInput(makeTreeInput(2), {
      ...base,
      error: { ...base.error, failureScope: "node" },
    })).toThrow(/failedNodeId/);
    expect(() => parsePhase0ResultForInput(makeTreeInput(2), {
      ...base,
      error: { ...base.error, failureScope: "parent_structure" },
    })).not.toThrow();
    expect(() => parsePhase0ResultForInput(makeTreeInput(2), {
      ...base,
      error: { ...base.error, failureScope: "tree" },
    })).not.toThrow();
  });
});
