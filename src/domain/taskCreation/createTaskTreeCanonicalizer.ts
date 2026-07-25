import { createHash } from "crypto";
import type { CreateTaskTreeInput } from "./createTaskTreeSchemas.js";
import {
  TREE_FINGERPRINT_NAMESPACE,
  TREE_MAX_CANONICAL_JSON_BYTES,
  TREE_NODE_ID_HASH_NAMESPACE,
  TREE_NODE_SEMANTIC_HASH_NAMESPACE,
} from "./createTaskTreeConstants.js";
import type { TreeExecutionPlan, TreeExecutionPlanNode } from "./createTaskTreeTopology.js";
import type { NewTreeLedgerNodeEvidence } from "./createTaskTreeLedgerTypes.js";

export interface CanonicalCreateTaskTreeNodeFields {
  name: string;
  note: string;
  plannedDate: string | null;
  dueDate: string | null;
  deferDate: string | null;
  flagged: boolean;
  estimatedMinutes: number | null;
  tagIds: string[];
}

export interface CanonicalCreateTaskTreeNode extends CanonicalCreateTaskTreeNodeFields {
  nodeId: string;
  parentNodeId: string;
}

export interface CanonicalCreateTaskTreePayload {
  destination: CreateTaskTreeInput["destination"];
  rootNodeId: string;
  root: CanonicalCreateTaskTreeNodeFields;
  nodes: CanonicalCreateTaskTreeNode[];
}

function canonicalDate(value: string | undefined): string | null {
  return value === undefined ? null : new Date(value).toISOString();
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalFields(
  input: Pick<
    CreateTaskTreeInput,
    "name" | "note" | "plannedDate" | "dueDate" | "deferDate" | "flagged" | "estimatedMinutes" | "tagIds"
  >,
): CanonicalCreateTaskTreeNodeFields {
  return {
    name: input.name.trim(),
    note: input.note ?? "",
    plannedDate: canonicalDate(input.plannedDate),
    dueDate: canonicalDate(input.dueDate),
    deferDate: canonicalDate(input.deferDate),
    flagged: input.flagged ?? false,
    estimatedMinutes: input.estimatedMinutes ?? null,
    tagIds: [...(input.tagIds ?? [])].sort(compareCodeUnits),
  };
}

export function canonicalizeCreateTaskTreeInput(
  input: CreateTaskTreeInput,
): CanonicalCreateTaskTreePayload {
  const payload: CanonicalCreateTaskTreePayload = {
    destination: structuredClone(input.destination),
    rootNodeId: input.tree.rootNodeId,
    root: canonicalFields(input),
    nodes: input.tree.nodes.map(node => ({
      nodeId: node.nodeId,
      parentNodeId: node.parentNodeId,
      ...canonicalFields(node),
    })),
  };
  if (Buffer.byteLength(JSON.stringify(payload), "utf8") > TREE_MAX_CANONICAL_JSON_BYTES) {
    throw new Error("Canonical create_task Tree payload exceeds 96 KiB.");
  }
  return payload;
}

export function fingerprintCreateTaskTreePlan(plan: TreeExecutionPlan): string {
  return createHash("sha256")
    .update(TREE_FINGERPRINT_NAMESPACE)
    .update("\0")
    .update(JSON.stringify(plan))
    .digest("hex");
}

export function hashTreeNodeId(nodeId: string): string {
  return createHash("sha256")
    .update(TREE_NODE_ID_HASH_NAMESPACE)
    .update("\0")
    .update(nodeId)
    .digest("hex");
}

export function hashTreeNodeSemantics(node: TreeExecutionPlanNode): string {
  return createHash("sha256")
    .update(TREE_NODE_SEMANTIC_HASH_NAMESPACE)
    .update("\0")
    .update(JSON.stringify(node))
    .digest("hex");
}

export function createTreeLedgerNodeEvidence(
  plan: TreeExecutionPlan,
): NewTreeLedgerNodeEvidence[] {
  return plan.nodes.map(node => ({
    ordinal: node.ordinal,
    parentOrdinal: node.parentOrdinal,
    siblingOrdinal: node.siblingOrdinal,
    expectedKind: node.expectedKind,
    nodeIdHash: hashTreeNodeId(node.nodeId),
    parentNodeIdHash: node.parentNodeId === null ? null : hashTreeNodeId(node.parentNodeId),
    nodeSemanticHash: hashTreeNodeSemantics(node),
  }));
}
