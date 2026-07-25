import type { TreeExecutionPlan, TreeExecutionPlanNode } from "./createTaskTreeTopology.js";
import type { TreeTaskObservation } from "./createTaskTreeObservation.js";

export type TreeVerificationFailureScope = "node" | "parent_structure" | "tree";

export type TreeVerificationResult =
  | { status: "verified" }
  | {
      status: "mismatch";
      resultCode: string;
      failureScope: TreeVerificationFailureScope;
      failedOrdinal?: number;
      affectedOrdinals: number[];
    };

export interface TreeExpectedNodePlacement {
  inInbox: boolean;
  projectId: string | null;
  parentId: string | null;
}

export interface VerifyFullCreatedTreeInput {
  plan: TreeExecutionPlan;
  observations: ReadonlyMap<number, TreeTaskObservation>;
  taskIds: ReadonlyMap<number, string>;
  placements: ReadonlyMap<number, TreeExpectedNodePlacement>;
}

function verified(): TreeVerificationResult {
  return { status: "verified" };
}

function mismatch(
  resultCode: string,
  failureScope: TreeVerificationFailureScope,
  affectedOrdinals: number[],
  failedOrdinal?: number,
): TreeVerificationResult {
  return {
    status: "mismatch",
    resultCode,
    failureScope,
    ...(failedOrdinal === undefined ? {} : { failedOrdinal }),
    affectedOrdinals: [...new Set(affectedOrdinals)].sort((left, right) => left - right),
  };
}

function datesMatch(expected: string | null, actual: string | null): boolean {
  if (expected === null || actual === null) return expected === actual;
  return Math.abs(Date.parse(expected) - Date.parse(actual)) <= 1_000;
}

function setsEqual(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length
    && left.every(value => right.includes(value));
}

export function verifyTreeNodeFields(
  expected: TreeExecutionPlanNode,
  expectedTaskId: string,
  expectedPlacement: TreeExpectedNodePlacement,
  actual: TreeTaskObservation,
): TreeVerificationResult {
  const fieldsMatch = actual.taskId === expectedTaskId
    && actual.fields.name === expected.name
    && actual.fields.note === expected.note
    && datesMatch(expected.plannedDate, actual.fields.plannedDate)
    && datesMatch(expected.dueDate, actual.fields.dueDate)
    && datesMatch(expected.deferDate, actual.fields.deferDate)
    && actual.fields.flagged === expected.flagged
    && actual.fields.estimatedMinutes === expected.estimatedMinutes
    && actual.placement.inInbox === expectedPlacement.inInbox
    && actual.placement.projectId === expectedPlacement.projectId
    && actual.placement.parentId === expectedPlacement.parentId
    && setsEqual(expected.tagIds, actual.tagIds);
  if (!fieldsMatch) {
    return mismatch("node_field_mismatch", "node", [expected.ordinal], expected.ordinal);
  }
  if (expected.expectedKind === "action" && actual.kind !== "action") {
    return mismatch("node_kind_mismatch", "node", [expected.ordinal], expected.ordinal);
  }
  return verified();
}

export function verifyTreeGroupFormed(
  parent: TreeExecutionPlanNode,
  parentObservation: TreeTaskObservation,
  firstChild: TreeExecutionPlanNode,
  childObservation: TreeTaskObservation,
): TreeVerificationResult {
  if (
    parent.expectedKind !== "action_group"
    || parentObservation.kind !== "action_group"
    || childObservation.placement.parentId !== parentObservation.taskId
    || childObservation.placement.projectId !== parentObservation.placement.projectId
    || firstChild.parentOrdinal !== parent.ordinal
  ) {
    return mismatch(
      "group_formation_mismatch",
      "parent_structure",
      [parent.ordinal, firstChild.ordinal],
      parent.ordinal,
    );
  }
  return verified();
}

export function verifyTreeParentStructure(
  parent: TreeExecutionPlanNode,
  parentObservation: TreeTaskObservation,
  expectedChildTaskIds: readonly string[],
): TreeVerificationResult {
  if (parent.expectedKind !== "action_group" || parentObservation.kind !== "action_group") {
    return mismatch("parent_kind_mismatch", "parent_structure", [parent.ordinal], parent.ordinal);
  }
  if (!setsEqual(expectedChildTaskIds, parentObservation.directChildIds)) {
    return mismatch(
      "direct_child_set_mismatch",
      "parent_structure",
      [parent.ordinal, ...parent.expectedChildOrdinals],
      parent.ordinal,
    );
  }
  if (JSON.stringify(expectedChildTaskIds) !== JSON.stringify(parentObservation.directChildIds)) {
    return mismatch(
      "sibling_order_mismatch",
      "parent_structure",
      [parent.ordinal, ...parent.expectedChildOrdinals],
      parent.ordinal,
    );
  }
  return verified();
}

export function verifyFullCreatedTree(input: VerifyFullCreatedTreeInput): TreeVerificationResult {
  if (
    input.observations.size !== input.plan.nodes.length
    || input.taskIds.size !== input.plan.nodes.length
    || input.placements.size !== input.plan.nodes.length
  ) return mismatch("tree_evidence_incomplete", "tree", input.plan.nodes.map(node => node.ordinal));

  for (const node of input.plan.nodes) {
    const observation = input.observations.get(node.ordinal);
    const taskId = input.taskIds.get(node.ordinal);
    const placement = input.placements.get(node.ordinal);
    if (observation === undefined || taskId === undefined || placement === undefined) {
      return mismatch("tree_evidence_incomplete", "tree", [node.ordinal]);
    }
    const fieldResult = verifyTreeNodeFields(node, taskId, placement, observation);
    if (fieldResult.status === "mismatch") return fieldResult;
    if (node.expectedKind === "action") {
      if (observation.directChildIds.length > 0) {
        return mismatch("leaf_has_children", "node", [node.ordinal], node.ordinal);
      }
      continue;
    }
    const childIds = node.expectedChildOrdinals.map(ordinal => input.taskIds.get(ordinal));
    if (childIds.some(value => value === undefined)) {
      return mismatch("tree_evidence_incomplete", "tree", [node.ordinal]);
    }
    const structure = verifyTreeParentStructure(
      node,
      observation,
      childIds as string[],
    );
    if (structure.status === "mismatch") return structure;
  }
  return verified();
}
