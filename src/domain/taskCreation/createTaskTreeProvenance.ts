import { CreateTaskOperationError } from "./createTaskErrors.js";
import {
  fingerprintCreateTaskTreePlan,
  hashTreeNodeId,
  hashTreeNodeSemantics,
} from "./createTaskTreeCanonicalizer.js";
import type { TreeTaskLedgerRecord } from "./createTaskTreeLedger.js";
import type { TreeExecutionPlan } from "./createTaskTreeTopology.js";

export interface VerifiedBatchParentPlacement {
  readonly kind: "batchParent";
  readonly parentTaskId: string;
  readonly parentNodeOrdinal: number;
  readonly parentNodeSemanticHash: string;
  readonly expectedProjectId: string | null;
}

export interface DeriveVerifiedBatchParentPlacementInput {
  record: TreeTaskLedgerRecord;
  keyHash: string;
  payloadHash: string;
  plan: TreeExecutionPlan;
  childOrdinal: number;
  expectedProjectId: string | null;
}

const verifiedBatchParentPlacements = new WeakSet<object>();

export function isVerifiedBatchParentPlacement(
  value: unknown,
): value is VerifiedBatchParentPlacement {
  return typeof value === "object"
    && value !== null
    && verifiedBatchParentPlacements.has(value);
}

function provenanceFailure(): never {
  throw new CreateTaskOperationError({
    code: "ledger_invariant_failed",
    message: "The Tree batch parent provenance could not be proven from durable evidence.",
    mayHaveWritten: true,
    retrySafe: false,
    reason: "batch_parent_provenance_failed",
  });
}

function hasConsistentVerifiedState(
  state: TreeTaskLedgerRecord["nodes"][number]["state"],
  lastVerifiedStage: TreeTaskLedgerRecord["nodes"][number]["lastVerifiedStage"],
): boolean {
  return (state === "field_verified" && lastVerifiedStage === "field_verified")
    || (state === "group_formed" && lastVerifiedStage === "group_formed")
    || (state === "structure_verified" && lastVerifiedStage === "group_formed");
}

export function deriveVerifiedBatchParentPlacement(
  input: DeriveVerifiedBatchParentPlacementInput,
): VerifiedBatchParentPlacement {
  const child = input.plan.nodes[input.childOrdinal];
  const parentOrdinal = child?.parentOrdinal;
  const parentPlanNode = parentOrdinal === null || parentOrdinal === undefined
    ? undefined
    : input.plan.nodes[parentOrdinal];
  const parentRecord = parentOrdinal === null || parentOrdinal === undefined
    ? undefined
    : input.record.nodes[parentOrdinal];
  const childRecord = input.record.nodes[input.childOrdinal];

  if (
    input.record.state !== "writing"
    || input.record.keyHash !== input.keyHash
    || input.record.payloadHash !== input.payloadHash
    || fingerprintCreateTaskTreePlan(input.plan) !== input.payloadHash
    || child === undefined
    || child.ordinal !== input.childOrdinal
    || parentOrdinal === null
    || parentOrdinal === undefined
    || parentPlanNode === undefined
    || parentPlanNode.ordinal !== parentOrdinal
    || parentRecord === undefined
    || parentRecord.ordinal !== parentOrdinal
    || childRecord === undefined
    || childRecord.ordinal !== input.childOrdinal
    || childRecord.parentOrdinal !== parentOrdinal
    || childRecord.nodeSemanticHash !== hashTreeNodeSemantics(child)
    || childRecord.parentNodeIdHash !== hashTreeNodeId(parentPlanNode.nodeId)
    || parentRecord.nodeSemanticHash !== hashTreeNodeSemantics(parentPlanNode)
    || parentRecord.nodeIdHash !== hashTreeNodeId(parentPlanNode.nodeId)
    || !hasConsistentVerifiedState(parentRecord.state, parentRecord.lastVerifiedStage)
    || typeof parentRecord.taskId !== "string"
    || parentRecord.taskId.length < 1
    || parentRecord.taskId.length > 512
    || (input.expectedProjectId !== null
      && (input.expectedProjectId.length < 1 || input.expectedProjectId.length > 512))
  ) provenanceFailure();

  const placement: VerifiedBatchParentPlacement = {
    kind: "batchParent" as const,
    parentTaskId: parentRecord.taskId,
    parentNodeOrdinal: parentOrdinal,
    parentNodeSemanticHash: parentRecord.nodeSemanticHash,
    expectedProjectId: input.expectedProjectId,
  };
  verifiedBatchParentPlacements.add(placement);
  return Object.freeze(placement);
}
