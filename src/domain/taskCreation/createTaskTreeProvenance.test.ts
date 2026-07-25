import { describe, expect, it } from "vitest";
import { CreateTaskOperationError } from "./createTaskErrors.js";
import {
  createTreeLedgerNodeEvidence,
  fingerprintCreateTaskTreePlan,
} from "./createTaskTreeCanonicalizer.js";
import {
  deriveVerifiedBatchParentPlacement,
  isVerifiedBatchParentPlacement,
} from "./createTaskTreeProvenance.js";
import type { TreeTaskLedgerRecord } from "./createTaskTreeLedger.js";
import type { TreeExecutionPlan } from "./createTaskTreeTopology.js";

const keyHash = "a".repeat(64);

function plan(): TreeExecutionPlan {
  return Object.freeze({
    version: 1 as const,
    destination: { kind: "inbox" as const },
    nodes: Object.freeze([
      Object.freeze({
        nodeId: "root",
        parentNodeId: null,
        ordinal: 0,
        parentOrdinal: null,
        depth: 1,
        siblingOrdinal: 0,
        expectedChildOrdinals: Object.freeze([1]),
        expectedKind: "action_group" as const,
        name: "Private root",
        note: "Private note",
        plannedDate: null,
        dueDate: null,
        deferDate: null,
        flagged: false,
        estimatedMinutes: null,
        tagIds: ["private-tag-id"],
      }),
      Object.freeze({
        nodeId: "child",
        parentNodeId: "root",
        ordinal: 1,
        parentOrdinal: 0,
        depth: 2,
        siblingOrdinal: 0,
        expectedChildOrdinals: Object.freeze([]),
        expectedKind: "action" as const,
        name: "Private child",
        note: "",
        plannedDate: null,
        dueDate: null,
        deferDate: null,
        flagged: false,
        estimatedMinutes: null,
        tagIds: [],
      }),
    ]),
  });
}

function record(value = plan()): TreeTaskLedgerRecord {
  const evidence = createTreeLedgerNodeEvidence(value);
  return {
    keyHash,
    payloadHash: fingerprintCreateTaskTreePlan(value),
    state: "writing",
    nodes: evidence.map((node, ordinal) => ({
      ...node,
      state: ordinal === 0 ? "field_verified" : "pending",
      lastVerifiedStage: ordinal === 0 ? "field_verified" : null,
      ...(ordinal === 0 ? { taskId: "batch-parent-task-id" } : {}),
    })),
    createdAt: "2026-07-25T00:00:00.000Z",
    updatedAt: "2026-07-25T00:00:00.000Z",
  };
}

function derive(overrides: Record<string, unknown> = {}) {
  const executionPlan = plan();
  return deriveVerifiedBatchParentPlacement({
    record: record(executionPlan),
    keyHash,
    payloadHash: fingerprintCreateTaskTreePlan(executionPlan),
    plan: executionPlan,
    childOrdinal: 1,
    expectedProjectId: null,
    ...overrides,
  });
}

describe("create_task Tree V5 batchParent provenance", () => {
  it("derives a frozen placement only from matching durable evidence", () => {
    const placement = derive();
    expect(placement).toEqual({
      kind: "batchParent",
      parentTaskId: "batch-parent-task-id",
      parentNodeOrdinal: 0,
      parentNodeSemanticHash: createTreeLedgerNodeEvidence(plan())[0].nodeSemanticHash,
      expectedProjectId: null,
    });
    expect(Object.isFrozen(placement)).toBe(true);
    expect(isVerifiedBatchParentPlacement(placement)).toBe(true);
    expect(isVerifiedBatchParentPlacement({ ...placement })).toBe(false);
  });

  it.each([
    ["key hash", () => derive({ keyHash: "b".repeat(64) })],
    ["payload fingerprint", () => derive({ payloadHash: "c".repeat(64) })],
    ["record fingerprint", () => derive({ record: { ...record(), payloadHash: "d".repeat(64) } })],
    ["child ordinal", () => derive({ childOrdinal: 0 })],
    ["topology", () => {
      const changed = structuredClone(plan());
      changed.nodes[1].parentOrdinal = null;
      return derive({ plan: changed });
    }],
    ["semantic hash", () => {
      const changed = record();
      changed.nodes[0].nodeSemanticHash = "e".repeat(64);
      return derive({ record: changed });
    }],
    ["batch state", () => derive({ record: { ...record(), state: "verification_failed" } })],
    ["node state", () => {
      const changed = record();
      changed.nodes[0].state = "task_created";
      changed.nodes[0].lastVerifiedStage = "task_created";
      return derive({ record: changed });
    }],
    ["last stage", () => {
      const changed = record();
      changed.nodes[0].lastVerifiedStage = "task_created";
      return derive({ record: changed });
    }],
    ["task ID", () => {
      const changed = record();
      delete changed.nodes[0].taskId;
      return derive({ record: changed });
    }],
  ])("rejects a %s mismatch without leaking provenance inputs", (_label, invoke) => {
    try {
      invoke();
      throw new Error("expected provenance rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(CreateTaskOperationError);
      expect((error as CreateTaskOperationError).detail).toMatchObject({
        code: "ledger_invariant_failed",
        reason: "batch_parent_provenance_failed",
        mayHaveWritten: true,
        retrySafe: false,
      });
      const serialized = JSON.stringify((error as CreateTaskOperationError).detail);
      for (const secret of [
        "Private root",
        "Private note",
        "private-tag-id",
        "batch-parent-task-id",
      ]) expect(serialized).not.toContain(secret);
    }
  });

  it.each([
    ["field_verified", "field_verified"],
    ["group_formed", "group_formed"],
    ["structure_verified", "group_formed"],
  ] as const)("accepts parent state %s with consistent stage", (state, stage) => {
    const changed = record();
    changed.nodes[0].state = state;
    changed.nodes[0].lastVerifiedStage = stage;
    expect(derive({ record: changed }).parentNodeOrdinal).toBe(0);
  });
});
