import { describe, expect, it } from "vitest";
import { TREE_ABSOLUTE_DESIGN_NODE_LIMIT } from "./createTaskTreeConstants.js";
import { createTaskTreeInputSchema } from "./createTaskTreeSchemas.js";
import { canonicalizeCreateTaskTreeInput } from "./createTaskTreeCanonicalizer.js";
import { buildTreeExecutionPlan } from "./createTaskTreeTopology.js";

const key = "123e4567-e89b-42d3-a456-426614174000";

function input(nodes: Array<Record<string, unknown>>) {
  return {
    name: "Root",
    destination: { kind: "inbox" as const },
    idempotencyKey: key,
    tree: { rootNodeId: "root", nodes },
  };
}

function plan(raw: unknown) {
  const parsed = createTaskTreeInputSchema.parse(raw);
  return buildTreeExecutionPlan(canonicalizeCreateTaskTreeInput(parsed));
}

describe("create_task Tree V5 strict Domain and topology", () => {
  it.each([
    "",
    "with space",
    "slash/id",
    "é",
    "a".repeat(65),
  ])("rejects invalid nodeId %j", nodeId => {
    expect(createTaskTreeInputSchema.safeParse(input([
      { nodeId, parentNodeId: "root", name: "Child" },
    ])).success).toBe(false);
  });

  it("treats nodeId uniqueness as case-sensitive", () => {
    expect(() => plan(input([
      { nodeId: "Child", parentNodeId: "root", name: "Upper" },
      { nodeId: "child", parentNodeId: "root", name: "Lower" },
    ]))).not.toThrow();
    expect(() => plan(input([
      { nodeId: "child", parentNodeId: "root", name: "One" },
      { nodeId: "child", parentNodeId: "root", name: "Two" },
    ]))).toThrow(/unique/i);
  });

  it.each([
    { nodes: [
      { nodeId: "child", parentNodeId: "later", name: "Forward" },
      { nodeId: "later", parentNodeId: "root", name: "Later" },
    ] },
    { nodes: [{ nodeId: "child", parentNodeId: "missing", name: "Orphan" }] },
    { nodes: [
      { nodeId: "a", parentNodeId: "b", name: "Cycle A" },
      { nodeId: "b", parentNodeId: "a", name: "Cycle B" },
    ] },
  ])("rejects forward references, orphans and cycles", ({ nodes }) => {
    expect(() => plan(input(nodes))).toThrow(/parent-first|parent/i);
  });

  it("rejects depth greater than five", () => {
    expect(() => plan(input([
      { nodeId: "n1", parentNodeId: "root", name: "1" },
      { nodeId: "n2", parentNodeId: "n1", name: "2" },
      { nodeId: "n3", parentNodeId: "n2", name: "3" },
      { nodeId: "n4", parentNodeId: "n3", name: "4" },
      { nodeId: "n5", parentNodeId: "n4", name: "5" },
    ]))).toThrow(/depth/i);
  });

  it("accepts exactly 20 nodes and rejects 21", () => {
    const atLimit = Array.from({ length: TREE_ABSOLUTE_DESIGN_NODE_LIMIT - 1 }, (_, index) => ({
      nodeId: `n${index + 1}`,
      parentNodeId: "root",
      name: `Node ${index + 1}`,
    }));
    expect(() => plan(input(atLimit))).not.toThrow();
    expect(createTaskTreeInputSchema.safeParse(input([
      ...atLimit,
      { nodeId: "overflow", parentNodeId: "root", name: "Overflow" },
    ])).success).toBe(false);
  });

  it("preserves parent-first order and sibling order in an immutable plan", () => {
    const result = plan(input([
      { nodeId: "b", parentNodeId: "root", name: "B" },
      { nodeId: "a", parentNodeId: "root", name: "A" },
      { nodeId: "b2", parentNodeId: "b", name: "B2" },
      { nodeId: "b1", parentNodeId: "b", name: "B1" },
    ]));
    expect(result.nodes.map(node => node.nodeId)).toEqual(["root", "b", "a", "b2", "b1"]);
    expect(result.nodes[0].expectedChildOrdinals).toEqual([1, 2]);
    expect(result.nodes[1].expectedChildOrdinals).toEqual([3, 4]);
    expect(result.nodes.map(node => node.siblingOrdinal)).toEqual([0, 0, 1, 0, 1]);
    expect(result.nodes.map(node => node.expectedKind)).toEqual([
      "action_group",
      "action_group",
      "action",
      "action",
      "action",
    ]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.nodes)).toBe(true);
    expect(Object.isFrozen(result.nodes[0].expectedChildOrdinals)).toBe(true);
  });

  it("keeps the internal tree schema registration-unreachable and strict", () => {
    expect(createTaskTreeInputSchema.safeParse({
      ...input([{ nodeId: "child", parentNodeId: "root", name: "Child" }]),
      unknown: true,
    }).success).toBe(false);
    expect(createTaskTreeInputSchema.safeParse(input([
      { nodeId: "child", parentNodeId: "root", name: "Child", destination: { kind: "inbox" } },
    ])).success).toBe(false);
  });
});
