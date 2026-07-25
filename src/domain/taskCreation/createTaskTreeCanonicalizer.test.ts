import { describe, expect, it } from "vitest";
import { createTaskTreeInputSchema } from "./createTaskTreeSchemas.js";
import {
  canonicalizeCreateTaskTreeInput,
  createTreeLedgerNodeEvidence,
  fingerprintCreateTaskTreePlan,
} from "./createTaskTreeCanonicalizer.js";
import { buildTreeExecutionPlan } from "./createTaskTreeTopology.js";

const key = "123e4567-e89b-42d3-a456-426614174000";

function raw(overrides: Record<string, unknown> = {}) {
  return {
    name: "  Root  ",
    note: undefined,
    plannedDate: "2026-07-25T08:00:00+08:00",
    destination: { kind: "project" as const, projectId: "project-id" },
    tagIds: ["tag-z", "tag-a"],
    idempotencyKey: key,
    tree: {
      rootNodeId: "root",
      nodes: [{
        nodeId: "child",
        parentNodeId: "root",
        name: " Child ",
        dueDate: "2026-07-26T00:00:00Z",
        tagIds: ["tag-b", "tag-a"],
      }],
    },
    ...overrides,
  };
}

function canonical(value = raw()) {
  return canonicalizeCreateTaskTreeInput(createTaskTreeInputSchema.parse(value));
}

function fingerprint(value = raw()) {
  return fingerprintCreateTaskTreePlan(buildTreeExecutionPlan(canonical(value)));
}

describe("create_task Tree V5 canonical payload and fingerprint", () => {
  it("normalizes UTC instants, defaults, names and per-node Tag order", () => {
    expect(canonical()).toEqual({
      destination: { kind: "project", projectId: "project-id" },
      rootNodeId: "root",
      root: {
        name: "Root",
        note: "",
        plannedDate: "2026-07-25T00:00:00.000Z",
        dueDate: null,
        deferDate: null,
        flagged: false,
        estimatedMinutes: null,
        tagIds: ["tag-a", "tag-z"],
      },
      nodes: [{
        nodeId: "child",
        parentNodeId: "root",
        name: "Child",
        note: "",
        plannedDate: null,
        dueDate: "2026-07-26T00:00:00.000Z",
        deferDate: null,
        flagged: false,
        estimatedMinutes: null,
        tagIds: ["tag-a", "tag-b"],
      }],
    });
  });

  it("produces a stable hash for semantically equivalent input", () => {
    const equivalent = raw({
      name: "Root",
      plannedDate: "2026-07-25T00:00:00Z",
      tagIds: ["tag-a", "tag-z"],
      tree: {
        rootNodeId: "root",
        nodes: [{
          nodeId: "child",
          parentNodeId: "root",
          name: "Child",
          dueDate: "2026-07-26T08:00:00+08:00",
          tagIds: ["tag-a", "tag-b"],
        }],
      },
    });
    expect(fingerprint(equivalent)).toBe(fingerprint());
  });

  it("composes Ledger evidence with hashes and ordinals but no raw identity or task content", () => {
    const executionPlan = buildTreeExecutionPlan(canonical());
    const evidence = createTreeLedgerNodeEvidence(executionPlan);
    expect(evidence).toHaveLength(2);
    expect(evidence).toEqual([
      expect.objectContaining({
        ordinal: 0,
        parentOrdinal: null,
        siblingOrdinal: 0,
        expectedKind: "action_group",
        parentNodeIdHash: null,
      }),
      expect.objectContaining({
        ordinal: 1,
        parentOrdinal: 0,
        siblingOrdinal: 0,
        expectedKind: "action",
      }),
    ]);
    const persistedEvidence = JSON.stringify(evidence);
    for (const privateValue of [
      "root",
      "child",
      "Root",
      "Child",
      "project-id",
      "tag-a",
      "tag-b",
      "tag-z",
    ]) expect(persistedEvidence).not.toContain(privateValue);
  });

  it.each([
    ["nodeId", raw({ tree: {
      rootNodeId: "different",
      nodes: raw().tree.nodes.map(node => ({ ...node, parentNodeId: "different" })),
    } })],
    ["ordinal", raw({ tree: {
      rootNodeId: "root",
      nodes: [
        { nodeId: "other", parentNodeId: "root", name: "Other" },
        ...raw().tree.nodes,
      ],
    } })],
    ["topology", raw({ tree: {
      rootNodeId: "root",
      nodes: [
        { nodeId: "parent", parentNodeId: "root", name: "Parent" },
        { ...raw().tree.nodes[0], parentNodeId: "parent" },
      ],
    } })],
    ["sibling order", raw({ tree: {
      rootNodeId: "root",
      nodes: [
        { nodeId: "other", parentNodeId: "root", name: "Other" },
        ...raw().tree.nodes,
      ].reverse(),
    } })],
    ["destination", raw({ destination: { kind: "inbox" } })],
    ["node field", raw({ tree: {
      rootNodeId: "root",
      nodes: [{ ...raw().tree.nodes[0], flagged: true }],
    } })],
  ])("fingerprint is sensitive to %s", (_label, changed) => {
    expect(fingerprint(changed)).not.toBe(fingerprint());
  });
});
