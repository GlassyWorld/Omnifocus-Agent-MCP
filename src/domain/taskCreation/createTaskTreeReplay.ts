/**
 * Pure Phase 1 replay calculation. It accepts only persisted evidence and
 * readback/verifier observations; there is deliberately no primitive,
 * mutation callback, Tool handler, or OmniFocus dependency.
 */
import type { TreeTaskLedgerRecord } from "./createTaskTreeLedger.js";

export type TreeRecoveryVerifiedStage =
  | "field_verified"
  | "group_formed"
  | "structure_verified";

export type TreeReadOnlyObservation =
  | {
      ordinal: number;
      outcome: "verified";
      stage: TreeRecoveryVerifiedStage;
    }
  | {
      ordinal: number;
      outcome: "mismatch";
      resultCode: string;
    }
  | {
      ordinal: number;
      outcome: "unavailable";
      reason: string;
    };

export interface TreeReadOnlyRecoveryDecision {
  readOnly: true;
  nodeTransitions: Array<{
    ordinal: number;
    nextState: TreeRecoveryVerifiedStage | "verification_mismatch";
    resultCode?: string;
  }>;
  batchTransition: "verified" | "partial_success" | null;
  remainingVerificationFailedOrdinals: number[];
}

function recoveryError(message: string): never {
  throw new Error(`Invalid read-only Tree verification recovery: ${message}`);
}

export function calculateReadOnlyTreeRecovery(
  record: TreeTaskLedgerRecord,
  observations: readonly TreeReadOnlyObservation[],
): TreeReadOnlyRecoveryDecision {
  if (record.state !== "verification_failed") {
    recoveryError("batch must be verification_failed");
  }
  const seen = new Set<number>();
  const projected = record.nodes.map(node => node.state);
  const nodeTransitions: TreeReadOnlyRecoveryDecision["nodeTransitions"] = [];
  let hasMismatch = false;

  for (const observation of observations) {
    if (seen.has(observation.ordinal)) recoveryError("duplicate node observation");
    seen.add(observation.ordinal);
    const node = record.nodes[observation.ordinal];
    if (node === undefined || node.ordinal !== observation.ordinal) {
      recoveryError("node ordinal does not exist");
    }
    if (node.state !== "verification_failed") {
      recoveryError("only verification_failed nodes can receive recovery observations");
    }
    if (observation.outcome === "unavailable") continue;
    if (observation.outcome === "mismatch") {
      projected[observation.ordinal] = "verification_mismatch";
      nodeTransitions.push({
        ordinal: observation.ordinal,
        nextState: "verification_mismatch",
        resultCode: observation.resultCode,
      });
      hasMismatch = true;
      continue;
    }
    if (
      node.expectedKind === "action"
      && observation.stage !== "field_verified"
    ) recoveryError("a leaf Action cannot recover to an Action Group evidence stage");
    projected[observation.ordinal] = observation.stage;
    nodeTransitions.push({ ordinal: observation.ordinal, nextState: observation.stage });
  }

  const remainingVerificationFailedOrdinals = projected
    .map((state, ordinal) => ({ state, ordinal }))
    .filter(item => item.state === "verification_failed")
    .map(item => item.ordinal);
  let batchTransition: TreeReadOnlyRecoveryDecision["batchTransition"] = null;
  const hasIncompletePlan = projected.includes("not_attempted");
  if (hasMismatch || projected.includes("verification_mismatch")) {
    batchTransition = "partial_success";
  } else {
    const allCreatedNodesVerified = record.nodes.every((node, ordinal) => {
      if (projected[ordinal] === "not_attempted") return true;
      if (node.taskId === undefined) return false;
      if (node.expectedKind === "action") return projected[ordinal] === "field_verified";
      if (!hasIncompletePlan) return projected[ordinal] === "structure_verified";
      const hasCreatedChild = record.nodes.some(child =>
        child.parentOrdinal === node.ordinal && child.taskId !== undefined,
      );
      return hasCreatedChild
        ? ["group_formed", "structure_verified"].includes(projected[ordinal])
        : projected[ordinal] === "field_verified";
    });
    if (allCreatedNodesVerified && remainingVerificationFailedOrdinals.length === 0) {
      batchTransition = hasIncompletePlan ? "partial_success" : "verified";
    }
  }

  return {
    readOnly: true,
    nodeTransitions,
    batchTransition,
    remainingVerificationFailedOrdinals,
  };
}
