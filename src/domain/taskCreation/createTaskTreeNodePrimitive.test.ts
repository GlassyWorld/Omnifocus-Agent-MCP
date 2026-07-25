import { readFile } from "fs/promises";
import { describe, expect, it, vi } from "vitest";
import type { TreeTaskLedgerRecord } from "./createTaskTreeLedger.js";
import {
  createTreeLedgerNodeEvidence,
  fingerprintCreateTaskTreePlan,
} from "./createTaskTreeCanonicalizer.js";
import {
  createTaskTreeNode,
  resolveTreeNodeScriptPath,
  type TreeNodePrimitiveExecutor,
  type TreeNodePrimitiveRequest,
} from "./createTaskTreeNodePrimitive.js";
import { deriveVerifiedBatchParentPlacement } from "./createTaskTreeProvenance.js";
import type { TreeExecutionPlan } from "./createTaskTreeTopology.js";

function request(overrides: Partial<TreeNodePrimitiveRequest> = {}): TreeNodePrimitiveRequest {
  return {
    placement: { kind: "externalInbox", expectedProjectId: null },
    name: "Private ${userText}",
    note: "Private `note`",
    plannedDate: null,
    dueDate: null,
    deferDate: null,
    flagged: false,
    estimatedMinutes: null,
    tagIds: ["tag-b", "tag-a"],
    ...overrides,
  };
}

function executor(result: unknown) {
  return {
    execute: vi.fn(async () => result),
  } satisfies TreeNodePrimitiveExecutor;
}

function batchPlacement() {
  const plan: TreeExecutionPlan = {
    version: 1,
    destination: { kind: "inbox" },
    nodes: [
      {
        nodeId: "root", parentNodeId: null, ordinal: 0, parentOrdinal: null,
        depth: 1, siblingOrdinal: 0, expectedChildOrdinals: [1],
        expectedKind: "action_group", name: "Root", note: "", plannedDate: null,
        dueDate: null, deferDate: null, flagged: false, estimatedMinutes: null, tagIds: [],
      },
      {
        nodeId: "child", parentNodeId: "root", ordinal: 1, parentOrdinal: 0,
        depth: 2, siblingOrdinal: 0, expectedChildOrdinals: [],
        expectedKind: "action", name: "Child", note: "", plannedDate: null,
        dueDate: null, deferDate: null, flagged: false, estimatedMinutes: null, tagIds: [],
      },
    ],
  };
  const evidence = createTreeLedgerNodeEvidence(plan);
  const payloadHash = fingerprintCreateTaskTreePlan(plan);
  const record: TreeTaskLedgerRecord = {
    keyHash: "a".repeat(64), payloadHash, state: "writing",
    nodes: evidence.map((item, ordinal) => ({
      ...item,
      state: ordinal === 0 ? "field_verified" : "pending",
      lastVerifiedStage: ordinal === 0 ? "field_verified" : null,
      ...(ordinal === 0 ? { taskId: "task-root" } : {}),
    })),
    createdAt: "2026-07-25T00:00:00.000Z",
    updatedAt: "2026-07-25T00:00:00.000Z",
  };
  return deriveVerifiedBatchParentPlacement({
    record,
    keyHash: record.keyHash,
    payloadHash,
    plan,
    childOrdinal: 1,
    expectedProjectId: null,
  });
}

describe("create_task Tree V5 single-node primitive wrapper", () => {
  it("passes user text only as JSON data and validates exact success context", async () => {
    const fake = executor({
      success: true,
      taskId: "task-id",
      placement: { inInbox: true, projectId: null, parentId: null },
      tagIds: ["tag-a", "tag-b"],
    });
    await expect(createTaskTreeNode(request(), fake)).resolves.toEqual({
      success: true,
      taskId: "task-id",
      placement: { inInbox: true, projectId: null, parentId: null },
      tagIds: ["tag-a", "tag-b"],
    });
    expect(fake.execute).toHaveBeenCalledTimes(1);
    const [path, payload] = fake.execute.mock.calls[0];
    expect(path).toBe(resolveTreeNodeScriptPath());
    expect(JSON.stringify(payload)).toContain("Private ${userText}");
    expect(path).not.toContain("Private");
  });

  it("has no default executor and rejects a forged batchParent capability before dispatch", async () => {
    const fake = executor({ success: true });
    const forged = { ...batchPlacement() };
    await expect(createTaskTreeNode(request({ placement: forged }), fake)).resolves.toMatchObject({
      success: false,
      phase: "prewrite",
      errorCategory: "payload_validation_failed",
    });
    expect(fake.execute).not.toHaveBeenCalled();
  });

  it("accepts a derived batchParent and detects returned Project context drift", async () => {
    const fake = executor({
      success: true,
      taskId: "task-child",
      placement: { inInbox: false, projectId: "other-project", parentId: "task-root" },
      tagIds: [],
    });
    await expect(createTaskTreeNode(request({
      placement: batchPlacement(),
      tagIds: [],
    }), fake)).resolves.toEqual({
      success: false,
      phase: "postcreate",
      errorCategory: "postcreate_failure",
      taskId: "task-child",
    });
  });

  it("detects external Parent Project context drift after creation", async () => {
    const fake = executor({
      success: true,
      taskId: "task-child",
      placement: { inInbox: false, projectId: "project-b", parentId: "external-parent" },
      tagIds: [],
    });
    await expect(createTaskTreeNode(request({
      placement: {
        kind: "externalParent",
        parentTaskId: "external-parent",
        expectedProjectId: "project-a",
      },
      tagIds: [],
    }), fake)).resolves.toEqual({
      success: false,
      phase: "postcreate",
      errorCategory: "postcreate_failure",
      taskId: "task-child",
    });
  });

  it("preserves a trusted per-node mutual exclusion prewrite failure", async () => {
    const fake = executor({
      success: false,
      phase: "prewrite",
      errorCategory: "mutually_exclusive_tags",
      taskId: null,
      reason: "mutually_exclusive",
    });
    await expect(createTaskTreeNode(request(), fake)).resolves.toEqual({
      success: false,
      phase: "prewrite",
      errorCategory: "mutually_exclusive_tags",
      reason: "mutually_exclusive",
    });
  });

  it.each([
    ["throw", () => { throw new Error("timeout"); }],
    ["malformed", () => ({ success: true, taskId: "task-id", extra: true })],
    ["untrusted phase", () => ({
      success: false,
      phase: "prewrite",
      errorCategory: "postcreate_failure",
      reason: "schema_drift",
    })],
  ])("classifies %s executor output as unknown", async (_label, produce) => {
    const fake = { execute: vi.fn(async () => produce()) };
    await expect(createTaskTreeNode(request(), fake)).resolves.toEqual({
      success: false,
      phase: "unknown",
      errorCategory: "unknown",
    });
  });

  it("keeps the fixed JXA source Base64/data-only and free of Ledger or batch loops", async () => {
    const source = await readFile(resolveTreeNodeScriptPath(), "utf8");
    expect(source).toContain("Data.fromBase64");
    expect(source).toContain("exactKeys");
    expect(source).toContain("new Task");
    expect(source).not.toContain("tree-records");
    expect(source).not.toContain("mutation.lock");
    expect(source).not.toMatch(/for\s*\([^)]*nodes/);
    expect(source.match(/writeStarted = true/g)).toHaveLength(1);
    expect(source.match(/const task = target\.container \?/g)).toHaveLength(1);
  });
});
