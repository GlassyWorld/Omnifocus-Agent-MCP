import type {
  CanonicalCreateTaskTreeNodeFields,
  CanonicalCreateTaskTreePayload,
} from "./createTaskTreeCanonicalizer.js";
import { TREE_MAX_DEPTH } from "./createTaskTreeConstants.js";

export type TreeExpectedKind = "action" | "action_group";

export interface TreeExecutionPlanNode extends CanonicalCreateTaskTreeNodeFields {
  readonly nodeId: string;
  readonly parentNodeId: string | null;
  readonly ordinal: number;
  readonly parentOrdinal: number | null;
  readonly depth: number;
  readonly siblingOrdinal: number;
  readonly expectedChildOrdinals: readonly number[];
  readonly expectedKind: TreeExpectedKind;
}

export interface TreeExecutionPlan {
  readonly version: 1;
  readonly destination: CanonicalCreateTaskTreePayload["destination"];
  readonly nodes: readonly TreeExecutionPlanNode[];
}

function topologyError(message: string): never {
  throw new Error(`Invalid create_task tree topology: ${message}`);
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export function buildTreeExecutionPlan(
  payload: CanonicalCreateTaskTreePayload,
): Readonly<TreeExecutionPlan> {
  const knownOrdinals = new Map<string, number>([[payload.rootNodeId, 0]]);
  const depths = new Map<string, number>([[payload.rootNodeId, 1]]);
  const siblingCounts = new Map<string, number>();
  const childOrdinals = new Map<number, number[]>();

  const mutableNodes: Array<Omit<TreeExecutionPlanNode, "expectedChildOrdinals" | "expectedKind">> = [{
    nodeId: payload.rootNodeId,
    parentNodeId: null,
    ordinal: 0,
    parentOrdinal: null,
    depth: 1,
    siblingOrdinal: 0,
    ...structuredClone(payload.root),
  }];

  payload.nodes.forEach((node, index) => {
    if (knownOrdinals.has(node.nodeId)) {
      topologyError(`rootNodeId and nodeId values must be unique; duplicate ${node.nodeId}`);
    }
    const parentOrdinal = knownOrdinals.get(node.parentNodeId);
    const parentDepth = depths.get(node.parentNodeId);
    if (parentOrdinal === undefined || parentDepth === undefined) {
      topologyError(`parent-first reference required for ${node.nodeId}`);
    }
    const depth = parentDepth + 1;
    if (depth > TREE_MAX_DEPTH) topologyError(`depth ${depth} exceeds ${TREE_MAX_DEPTH}`);
    const ordinal = index + 1;
    const siblingOrdinal = siblingCounts.get(node.parentNodeId) ?? 0;
    siblingCounts.set(node.parentNodeId, siblingOrdinal + 1);
    knownOrdinals.set(node.nodeId, ordinal);
    depths.set(node.nodeId, depth);
    const children = childOrdinals.get(parentOrdinal) ?? [];
    children.push(ordinal);
    childOrdinals.set(parentOrdinal, children);
    mutableNodes.push({
      ...structuredClone(node),
      ordinal,
      parentOrdinal,
      depth,
      siblingOrdinal,
    });
  });

  const nodes: TreeExecutionPlanNode[] = mutableNodes.map(node => {
    const expectedChildOrdinals = childOrdinals.get(node.ordinal) ?? [];
    return {
      ...node,
      expectedChildOrdinals,
      expectedKind: expectedChildOrdinals.length === 0 ? "action" : "action_group",
    };
  });
  return deepFreeze({
    version: 1 as const,
    destination: structuredClone(payload.destination),
    nodes,
  });
}
