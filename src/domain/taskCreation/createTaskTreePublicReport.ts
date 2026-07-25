import { fingerprintCreateTaskTreePlan } from "./createTaskTreeCanonicalizer.js";
import type { TreeTaskLedgerNodeRecord } from "./createTaskTreeLedgerTypes.js";
import type { TreeVerificationFailureScope } from "./createTaskTreeVerifier.js";
import type { TreeExecutionPlan } from "./createTaskTreeTopology.js";

export interface TreePublicEvidenceNode {
  ordinal: number;
  state: TreeTaskLedgerNodeRecord["state"] | "not_attempted";
  taskId?: string;
}

export interface TreeFingerprintMatchedEvidence {
  payloadHash: string;
  nodes: readonly TreePublicEvidenceNode[];
  notAttemptedOrdinals: readonly number[];
  failedOrdinal?: number;
  failureScope?: TreeVerificationFailureScope;
}

export interface TreePublicKnownNode extends Omit<TreePublicEvidenceNode, "ordinal"> {
  nodeId: string;
}

export interface TreePublicReport {
  knownNodes: TreePublicKnownNode[];
  notAttemptedNodeIds: string[];
  failedNodeId?: string;
  failureScope?: TreeVerificationFailureScope;
}

/**
 * The only boundary allowed to convert durable ordinal evidence into caller-provided node IDs.
 * A mismatch throws before any public node ID can be returned.
 */
export function mapTreeEvidenceToPublicReport({
  plan,
  evidence,
}: {
  plan: TreeExecutionPlan;
  evidence: TreeFingerprintMatchedEvidence;
}): TreePublicReport {
  if (fingerprintCreateTaskTreePlan(plan) !== evidence.payloadHash) {
    throw new Error("Tree evidence payload identity is not proven.");
  }
  const nodeAt = (ordinal: number) => {
    const node = plan.nodes[ordinal];
    if (node === undefined || node.ordinal !== ordinal) {
      throw new Error(`Tree evidence ordinal ${ordinal} is outside the frozen plan.`);
    }
    return node;
  };
  const report: TreePublicReport = {
    knownNodes: evidence.nodes.map(node => ({
      nodeId: nodeAt(node.ordinal).nodeId,
      state: node.state,
      ...(node.taskId === undefined ? {} : { taskId: node.taskId }),
    })),
    notAttemptedNodeIds: evidence.notAttemptedOrdinals.map(ordinal => nodeAt(ordinal).nodeId),
    ...(evidence.failureScope === undefined ? {} : { failureScope: evidence.failureScope }),
  };
  if (evidence.failedOrdinal !== undefined) {
    report.failedNodeId = nodeAt(evidence.failedOrdinal).nodeId;
  }
  return report;
}

export function mapTreeEvidenceToOrdinalReport(
  evidence: Pick<TreeFingerprintMatchedEvidence, "nodes" | "notAttemptedOrdinals" | "failedOrdinal" | "failureScope">,
) {
  return {
    knownOrdinals: evidence.nodes.map(({ ordinal, state }) => ({ ordinal, state })),
    notAttemptedOrdinals: [...evidence.notAttemptedOrdinals],
    ...(evidence.failedOrdinal === undefined ? {} : { failedOrdinal: evidence.failedOrdinal }),
    ...(evidence.failureScope === undefined ? {} : { failureScope: evidence.failureScope }),
  };
}
