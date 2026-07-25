import { describe, expect, it } from "vitest";
import {
  calculateReadOnlyTreeRecovery,
  type TreeReadOnlyObservation,
} from "./createTaskTreeReplay.js";
import type { TreeTaskLedgerRecord } from "./createTaskTreeLedger.js";

function record(
  rootState: TreeTaskLedgerRecord["nodes"][number]["state"] = "verification_failed",
  childState: TreeTaskLedgerRecord["nodes"][number]["state"] = "field_verified",
): TreeTaskLedgerRecord {
  return {
    keyHash: "a".repeat(64),
    payloadHash: "b".repeat(64),
    state: "verification_failed",
    nodes: [
      {
        ordinal: 0,
        parentOrdinal: null,
        siblingOrdinal: 0,
        expectedKind: "action_group",
        nodeIdHash: "c".repeat(64),
        parentNodeIdHash: null,
        nodeSemanticHash: "d".repeat(64),
        state: rootState,
        lastVerifiedStage: "group_formed",
        taskId: "task-root",
      },
      {
        ordinal: 1,
        parentOrdinal: 0,
        siblingOrdinal: 0,
        expectedKind: "action",
        nodeIdHash: "e".repeat(64),
        parentNodeIdHash: "c".repeat(64),
        nodeSemanticHash: "f".repeat(64),
        state: childState,
        lastVerifiedStage: "field_verified",
        taskId: "task-child",
      },
    ],
    createdAt: "2026-07-25T00:00:00.000Z",
    updatedAt: "2026-07-25T00:00:00.000Z",
  };
}

describe("create_task Tree V5 read-only replay state calculation", () => {
  it.each([
    ["field_verified", null],
    ["group_formed", null],
    ["structure_verified", "verified"],
  ] as const)(
    "recovers an Action Group verification failure to %s",
    (stage, expectedBatchState) => {
      const decision = calculateReadOnlyTreeRecovery(record(), [{
        ordinal: 0,
        outcome: "verified",
        stage,
      }]);
      expect(decision.nodeTransitions).toEqual([{ ordinal: 0, nextState: stage }]);
      expect(decision.batchTransition).toBe(expectedBatchState);
      expect(decision.readOnly).toBe(true);
    },
  );

  it("recovers a leaf to field_verified and never requires group evidence", () => {
    const decision = calculateReadOnlyTreeRecovery(
      record("structure_verified", "verification_failed"),
      [{ ordinal: 1, outcome: "verified", stage: "field_verified" }],
    );
    expect(decision).toMatchObject({
      readOnly: true,
      nodeTransitions: [{ ordinal: 1, nextState: "field_verified" }],
      batchTransition: "verified",
    });
  });

  it("keeps unavailable nodes and the batch in verification_failed", () => {
    expect(calculateReadOnlyTreeRecovery(record(), [{
      ordinal: 0,
      outcome: "unavailable",
      reason: "readback_unavailable",
    }])).toEqual({
      readOnly: true,
      nodeTransitions: [],
      batchTransition: null,
      remainingVerificationFailedOrdinals: [0],
    });
  });

  it("turns deterministic mismatch into node mismatch and batch partial", () => {
    expect(calculateReadOnlyTreeRecovery(record(), [{
      ordinal: 0,
      outcome: "mismatch",
      resultCode: "direct_child_set_mismatch",
    }])).toEqual({
      readOnly: true,
      nodeTransitions: [{
        ordinal: 0,
        nextState: "verification_mismatch",
        resultCode: "direct_child_set_mismatch",
      }],
      batchTransition: "partial_success",
      remainingVerificationFailedOrdinals: [],
    });
  });

  it("recovers only created nodes and becomes partial when the plan has not_attempted nodes", () => {
    const value = record("verification_failed", "not_attempted");
    delete value.nodes[1].taskId;
    value.nodes[1].lastVerifiedStage = null;
    expect(calculateReadOnlyTreeRecovery(value, [{
      ordinal: 0,
      outcome: "verified",
      stage: "field_verified",
    }])).toEqual({
      readOnly: true,
      nodeTransitions: [{ ordinal: 0, nextState: "field_verified" }],
      batchTransition: "partial_success",
      remainingVerificationFailedOrdinals: [],
    });
  });

  it("never reports verified while any planned node is not_attempted", () => {
    const value = record("verification_failed", "not_attempted");
    delete value.nodes[1].taskId;
    value.nodes[1].lastVerifiedStage = null;
    expect(calculateReadOnlyTreeRecovery(value, [{
      ordinal: 0,
      outcome: "verified",
      stage: "field_verified",
    }]).batchTransition).toBe("partial_success");
  });

  it("does not discard other nodes when one recovers and another remains unavailable", () => {
    const value = record("verification_failed", "verification_failed");
    const observations: TreeReadOnlyObservation[] = [
      { ordinal: 0, outcome: "verified", stage: "structure_verified" },
      { ordinal: 1, outcome: "unavailable", reason: "readback_unavailable" },
    ];
    expect(calculateReadOnlyTreeRecovery(value, observations)).toEqual({
      readOnly: true,
      nodeTransitions: [{ ordinal: 0, nextState: "structure_verified" }],
      batchTransition: null,
      remainingVerificationFailedOrdinals: [1],
    });
  });

  it("rejects an Action leaf being recovered to an Action Group stage", () => {
    expect(() => calculateReadOnlyTreeRecovery(
      record("structure_verified", "verification_failed"),
      [{ ordinal: 1, outcome: "verified", stage: "group_formed" }],
    )).toThrow(/leaf Action/i);
  });

  it("rejects recovery calculation outside batch verification_failed", () => {
    expect(() => calculateReadOnlyTreeRecovery(
      { ...record(), state: "writing" },
      [],
    )).toThrow(/verification_failed/);
  });
});
