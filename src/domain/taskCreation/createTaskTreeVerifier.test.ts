import { describe, expect, it } from "vitest";
import type { TreeTaskObservation } from "./createTaskTreeObservation.js";
import type { TreeExecutionPlan, TreeExecutionPlanNode } from "./createTaskTreeTopology.js";
import {
  verifyFullCreatedTree,
  verifyTreeGroupFormed,
  verifyTreeNodeFields,
  verifyTreeParentStructure,
  type TreeExpectedNodePlacement,
} from "./createTaskTreeVerifier.js";

const placement: TreeExpectedNodePlacement = {
  inInbox: true,
  projectId: null,
  parentId: null,
};

function node(overrides: Partial<TreeExecutionPlanNode> = {}): TreeExecutionPlanNode {
  return {
    nodeId: "root",
    parentNodeId: null,
    ordinal: 0,
    parentOrdinal: null,
    depth: 1,
    siblingOrdinal: 0,
    expectedChildOrdinals: [],
    expectedKind: "action",
    name: "Private task",
    note: "Private note",
    plannedDate: null,
    dueDate: null,
    deferDate: null,
    flagged: false,
    estimatedMinutes: null,
    tagIds: ["tag-a"],
    ...overrides,
  };
}

function observation(overrides: Partial<TreeTaskObservation> = {}): TreeTaskObservation {
  return {
    taskId: "task-root",
    kind: "action",
    placement: { ...placement },
    fields: {
      name: "Private task",
      note: "Private note",
      plannedDate: null,
      dueDate: null,
      deferDate: null,
      flagged: false,
      estimatedMinutes: null,
    },
    tagIds: ["tag-a"],
    directChildIds: [],
    ...overrides,
  };
}

function twoNodePlan(): TreeExecutionPlan {
  return {
    version: 1,
    destination: { kind: "inbox" },
    nodes: [
      node({ expectedKind: "action_group", expectedChildOrdinals: [1] }),
      node({
        nodeId: "child",
        parentNodeId: "root",
        ordinal: 1,
        parentOrdinal: 0,
        depth: 2,
        name: "Child",
        note: "",
        tagIds: [],
      }),
    ],
  };
}

describe("create_task Tree V5 verifiers", () => {
  it("verifies exact fields, Tag set and placement without returning private diffs", () => {
    expect(verifyTreeNodeFields(node(), "task-root", placement, observation()))
      .toEqual({ status: "verified" });
    const result = verifyTreeNodeFields(
      node(),
      "task-root",
      placement,
      observation({ fields: { ...observation().fields, note: "Changed" } }),
    );
    expect(result).toMatchObject({
      status: "mismatch",
      resultCode: "node_field_mismatch",
      failureScope: "node",
      failedOrdinal: 0,
    });
    expect(JSON.stringify(result)).not.toContain("Private note");
  });

  it("detects Project context drift as a node placement mismatch", () => {
    expect(verifyTreeNodeFields(
      node(),
      "task-root",
      { inInbox: false, projectId: "project-a", parentId: "parent-a" },
      observation({
        placement: { inInbox: false, projectId: "project-b", parentId: "parent-a" },
      }),
    )).toMatchObject({ status: "mismatch", resultCode: "node_field_mismatch" });
  });

  it("proves group formation from kind, exact edge and shared Project context", () => {
    const parent = node({ expectedKind: "action_group", expectedChildOrdinals: [1] });
    const child = node({ ordinal: 1, parentOrdinal: 0, parentNodeId: "root" });
    const parentRead = observation({ kind: "action_group", directChildIds: ["task-child"] });
    const childRead = observation({
      taskId: "task-child",
      placement: { inInbox: false, projectId: null, parentId: "task-root" },
      fields: { ...observation().fields, name: "Child" },
      tagIds: [],
    });
    expect(verifyTreeGroupFormed(parent, parentRead, child, childRead))
      .toEqual({ status: "verified" });
    expect(verifyTreeGroupFormed(parent, parentRead, child, {
      ...childRead,
      placement: { ...childRead.placement, parentId: "other-parent" },
    })).toMatchObject({
      status: "mismatch",
      failureScope: "parent_structure",
      failedOrdinal: 0,
    });
  });

  it("distinguishes exact child set from sibling order", () => {
    const parent = node({
      expectedKind: "action_group",
      expectedChildOrdinals: [1, 2],
    });
    expect(verifyTreeParentStructure(
      parent,
      observation({ kind: "action_group", directChildIds: ["child-a", "extra"] }),
      ["child-a", "child-b"],
    )).toMatchObject({ resultCode: "direct_child_set_mismatch" });
    expect(verifyTreeParentStructure(
      parent,
      observation({ kind: "action_group", directChildIds: ["child-b", "child-a"] }),
      ["child-a", "child-b"],
    )).toMatchObject({ resultCode: "sibling_order_mismatch" });
  });

  it("verifies the complete initial tree and excludes any external Parent child set", () => {
    const plan = twoNodePlan();
    const observations = new Map<number, TreeTaskObservation>([
      [0, observation({ kind: "action_group", directChildIds: ["task-child"] })],
      [1, observation({
        taskId: "task-child",
        placement: { inInbox: false, projectId: null, parentId: "task-root" },
        fields: { ...observation().fields, name: "Child", note: "" },
        tagIds: [],
      })],
    ]);
    const taskIds = new Map([[0, "task-root"], [1, "task-child"]]);
    const placements = new Map<number, TreeExpectedNodePlacement>([
      [0, placement],
      [1, { inInbox: false, projectId: null, parentId: "task-root" }],
    ]);
    expect(verifyFullCreatedTree({ plan, observations, taskIds, placements }))
      .toEqual({ status: "verified" });

    observations.set(0, observation({
      kind: "action_group",
      directChildIds: ["task-child", "unexpected-child"],
    }));
    expect(verifyFullCreatedTree({ plan, observations, taskIds, placements }))
      .toMatchObject({
        status: "mismatch",
        resultCode: "direct_child_set_mismatch",
        failureScope: "parent_structure",
      });
  });

  it("classifies aggregate missing evidence at tree scope without a fake failed node", () => {
    const plan = twoNodePlan();
    const result = verifyFullCreatedTree({
      plan,
      observations: new Map(),
      taskIds: new Map(),
      placements: new Map(),
    });
    expect(result).toMatchObject({
      status: "mismatch",
      resultCode: "tree_evidence_incomplete",
      failureScope: "tree",
    });
    expect(result).not.toHaveProperty("failedOrdinal");
  });
});
