import { describe, expect, it } from "vitest";
import { classifyTreeCrashRecovery } from "./createTaskTreeCrashRecovery.js";
import type { TreeTaskLedgerRecord, TreeTaskLedgerNodeState } from "./createTaskTreeLedger.js";

function record(states: TreeTaskLedgerNodeState[], batch: TreeTaskLedgerRecord["state"] = "writing") {
  return {
    keyHash: "a".repeat(64),
    payloadHash: "b".repeat(64),
    state: batch,
    nodes: states.map((state, ordinal) => ({
      ordinal,
      parentOrdinal: ordinal === 0 ? null : 0,
      siblingOrdinal: ordinal === 0 ? 0 : ordinal - 1,
      expectedKind: ordinal === 0 ? "action_group" as const : "action" as const,
      nodeIdHash: String(ordinal + 1).repeat(64),
      parentNodeIdHash: ordinal === 0 ? null : "1".repeat(64),
      nodeSemanticHash: String(ordinal + 3).repeat(64),
      state,
      lastVerifiedStage: state === "task_created" ? "task_created" as const
        : state === "field_verified" ? "field_verified" as const
          : ["group_formed", "structure_verified"].includes(state) ? "group_formed" as const
            : null,
      ...(["task_created", "field_verified", "group_formed", "structure_verified", "verification_failed"]
        .includes(state) ? { taskId: `task-${ordinal}` } : {}),
    })),
    createdAt: "2026-07-25T00:00:00.000Z",
    updatedAt: "2026-07-25T00:00:00.000Z",
  } satisfies TreeTaskLedgerRecord;
}

describe("create_task Tree V5 crash recovery classification", () => {
  it.each([
    [record(["pending", "pending"], "reserved"), { action: "resume_mutation", reason: "reserved_zero_write" }],
    [record(["pending", "pending"]), { action: "normalize_terminal_zero_write" }],
    [record(["mutation_dispatched", "pending"]), { action: "normalize_outcome_unknown", uncertainOrdinal: 0 }],
    [record(["task_created", "pending"]), { action: "normalize_verification_failed" }],
    [record(["field_verified", "pending"]), { action: "normalize_partial_success" }],
    [record(["structure_verified", "field_verified"]), { action: "normalize_verification_failed" }],
    [record(["structure_verified", "field_verified"], "verified"), { action: "verified_replay" }],
    [record(["verification_failed", "not_attempted"], "verification_failed"), { action: "read_only_verification" }],
  ])("classifies the frozen crash boundary", (value, expected) => {
    expect(classifyTreeCrashRecovery(value)).toEqual(expected);
  });

  it("allows only zero-write allowlisted prewrite recovery", () => {
    const retryable = record(["prewrite_failed", "pending"]);
    retryable.nodes[0].resultCode = "query_failed";
    expect(classifyTreeCrashRecovery(retryable)).toEqual({
      action: "normalize_retryable_prewrite",
      failedOrdinal: 0,
    });
    retryable.nodes[0].resultCode = "not_found";
    expect(classifyTreeCrashRecovery(retryable)).toEqual({
      action: "normalize_terminal_prewrite",
      failedOrdinal: 0,
    });
  });
});
