import type { TreeTaskLedgerRecord } from "./createTaskTreeLedger.js";

export type TreeCrashRecoveryDecision =
  | { action: "resume_mutation"; reason: "reserved_zero_write" | "retryable_zero_write" }
  | { action: "normalize_outcome_unknown"; uncertainOrdinal: number }
  | { action: "normalize_verification_failed" }
  | { action: "normalize_partial_success" }
  | { action: "normalize_retryable_prewrite"; failedOrdinal: number }
  | { action: "normalize_terminal_prewrite"; failedOrdinal: number }
  | { action: "normalize_terminal_zero_write" }
  | { action: "verified_replay" }
  | { action: "terminal_replay" }
  | { action: "read_only_verification" };

const createdStates = new Set([
  "task_created",
  "field_verified",
  "group_formed",
  "structure_verified",
  "verification_failed",
  "verification_mismatch",
]);

export function classifyTreeCrashRecovery(
  record: TreeTaskLedgerRecord,
): TreeCrashRecoveryDecision {
  if (record.state === "reserved" && record.nodes.every(node => node.state === "pending")) {
    return { action: "resume_mutation", reason: "reserved_zero_write" };
  }
  if (record.state === "retryable_validation_error") {
    return { action: "resume_mutation", reason: "retryable_zero_write" };
  }
  if (record.state === "verified") return { action: "verified_replay" };
  if (record.state === "verification_failed") return { action: "read_only_verification" };
  if (["partial_success", "outcome_unknown", "terminal_prewrite_error"].includes(record.state)) {
    return { action: "terminal_replay" };
  }
  if (record.state !== "writing") return { action: "terminal_replay" };

  const uncertain = record.nodes.find(node => node.state === "mutation_dispatched");
  if (uncertain !== undefined) {
    return { action: "normalize_outcome_unknown", uncertainOrdinal: uncertain.ordinal };
  }
  const unknown = record.nodes.find(node => node.state === "outcome_unknown");
  if (unknown !== undefined) {
    return { action: "normalize_outcome_unknown", uncertainOrdinal: unknown.ordinal };
  }
  const failed = record.nodes.find(node => node.state === "prewrite_failed");
  if (failed !== undefined) {
    const hasPreviousWrite = record.nodes.some(node =>
      node.ordinal !== failed.ordinal && createdStates.has(node.state),
    );
    if (hasPreviousWrite) return { action: "normalize_partial_success" };
    return ["query_failed", "lookup_failed", "parent_unreadable", "property_unreadable"]
      .includes(failed.resultCode ?? "")
      ? { action: "normalize_retryable_prewrite", failedOrdinal: failed.ordinal }
      : { action: "normalize_terminal_prewrite", failedOrdinal: failed.ordinal };
  }

  const createdNodes = record.nodes.filter(node => createdStates.has(node.state));
  const pendingNodes = record.nodes.filter(node => node.state === "pending");
  if (createdNodes.length === 0 && pendingNodes.length === record.nodes.length) {
    return { action: "normalize_terminal_zero_write" };
  }
  if (createdNodes.length === record.nodes.length) {
    return { action: "normalize_verification_failed" };
  }
  if (createdNodes.some(node => node.state === "task_created" || node.state === "verification_failed")) {
    return { action: "normalize_verification_failed" };
  }
  if (createdNodes.length > 0 && pendingNodes.length > 0) {
    return { action: "normalize_partial_success" };
  }
  return { action: "terminal_replay" };
}
