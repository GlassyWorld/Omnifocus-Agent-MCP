import { describe, expect, it } from "vitest";
import {
  createTaskPublicWireInputSchema,
  createTaskPublicWireSuccessSchema,
  parseCreateTaskPublicInput,
  parseCreateTaskPublicSuccessForInput,
} from "./createTaskTreePublicSchemas.js";

const key = "123e4567-e89b-42d3-a456-426614174000";
const v4 = { name: "Task", destination: { kind: "inbox" as const }, idempotencyKey: key };
const tree = {
  ...v4,
  tree: {
    rootNodeId: "root",
    nodes: [
      { nodeId: "group", parentNodeId: "root", name: "Group" },
      { nodeId: "leaf", parentNodeId: "group", name: "Leaf" },
    ],
  },
};
const task = (id: string, kind: "action" | "action_group") => ({
  id,
  name: id,
  note: "",
  location: { kind: "inbox" as const },
  plannedDate: null,
  dueDate: null,
  deferDate: null,
  flagged: false,
  estimatedMinutes: null,
  kind,
});
const baseSuccess = {
  success: true as const,
  created: (({ kind: _kind, ...created }) => created)(task("root-task", "action_group")),
  idempotency: { key, replayed: false, replayUntil: "2026-07-26T00:00:00.000Z" },
  warnings: [],
};

describe("create_task Tree public wire schemas", () => {
  it("keeps root, tree, node and destination strict", () => {
    expect(createTaskPublicWireInputSchema.safeParse({ ...tree, extra: true }).success).toBe(false);
    expect(createTaskPublicWireInputSchema.safeParse({
      ...tree, tree: { ...tree.tree, extra: true },
    }).success).toBe(false);
    expect(createTaskPublicWireInputSchema.safeParse({
      ...tree,
      tree: { ...tree.tree, nodes: [{ ...tree.tree.nodes[0], kind: "action" }] },
    }).success).toBe(false);
    expect(createTaskPublicWireInputSchema.safeParse({
      ...tree, destination: { kind: "inbox", projectId: "forbidden" },
    }).success).toBe(false);
  });

  it("publishes 1-4 non-root nodes while the runtime parser enforces relations", () => {
    expect(createTaskPublicWireInputSchema.safeParse({
      ...tree, tree: { rootNodeId: "root", nodes: [] },
    }).success).toBe(false);
    expect(createTaskPublicWireInputSchema.safeParse({
      ...tree,
      tree: {
        rootNodeId: "root",
        nodes: Array.from({ length: 5 }, (_, ordinal) => ({
          nodeId: `n-${ordinal}`,
          parentNodeId: "root",
          name: "Node",
        })),
      },
    }).success).toBe(false);
    expect(() => parseCreateTaskPublicInput({
      ...tree,
      tree: {
        rootNodeId: "root",
        nodes: [{ nodeId: "child", parentNodeId: "later", name: "Child" }],
      },
    })).toThrow();
    expect(parseCreateTaskPublicInput(v4).branch).toBe("v4");
    expect(parseCreateTaskPublicInput(tree).branch).toBe("tree");
  });

  it("requires createdTree only for Tree input and preserves canonical order", () => {
    const parsedV4 = parseCreateTaskPublicInput(v4);
    const parsedTree = parseCreateTaskPublicInput(tree);
    expect(parseCreateTaskPublicSuccessForInput(parsedV4, baseSuccess)).not.toHaveProperty("createdTree");
    expect(() => parseCreateTaskPublicSuccessForInput(parsedV4, {
      ...baseSuccess,
      createdTree: { nodes: [{ nodeId: "root", task: task("root-task", "action_group") }] },
    })).toThrow();
    expect(() => parseCreateTaskPublicSuccessForInput(parsedTree, baseSuccess)).toThrow();
    const complete = {
      ...baseSuccess,
      createdTree: {
        nodes: [
          { nodeId: "root", task: task("root-task", "action_group") },
          { nodeId: "group", task: task("group-task", "action_group") },
          { nodeId: "leaf", task: task("leaf-task", "action") },
        ],
      },
    };
    expect(parseCreateTaskPublicSuccessForInput(parsedTree, complete)).toEqual(complete);
    expect(() => parseCreateTaskPublicSuccessForInput(parsedTree, {
      ...complete,
      createdTree: { nodes: [...complete.createdTree.nodes].reverse() },
    })).toThrow();
    expect(createTaskPublicWireSuccessSchema.safeParse({
      ...complete,
      createdTree: { ...complete.createdTree, extra: true },
    }).success).toBe(false);
  });
});
