import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CreateTaskOperationError } from "./createTaskErrors.js";
import { hashIdempotencyKey } from "./createTaskLedger.js";
import { treeRecordChecksum } from "./createTaskNamespaceClaim.js";
import {
  aggregateTreeLedgerEvidence,
  CreateTaskTreeLedger,
  isTreeBatchTransitionAllowed,
  isTreeNodeTransitionAllowed,
  type NewTreeLedgerNodeEvidence,
  type TreeTaskLedgerRecord,
} from "./createTaskTreeLedger.js";
import type {
  TreeTaskLedgerBatchState,
  TreeTaskLedgerNodeState,
} from "./createTaskTreeLedger.js";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "create-task-tree-ledger-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function ledger() {
  return new CreateTaskTreeLedger({
    stateDirectory: directory,
    lockTimeoutMs: 100,
    pollIntervalMs: 5,
    staleLockMs: 50,
    now: () => new Date("2026-07-25T00:00:00.000Z"),
  });
}

function evidence(): NewTreeLedgerNodeEvidence[] {
  return [
    {
      ordinal: 0,
      parentOrdinal: null,
      siblingOrdinal: 0,
      expectedKind: "action_group",
      nodeIdHash: "a".repeat(64),
      parentNodeIdHash: null,
      nodeSemanticHash: "b".repeat(64),
    },
    {
      ordinal: 1,
      parentOrdinal: 0,
      siblingOrdinal: 0,
      expectedKind: "action",
      nodeIdHash: "c".repeat(64),
      parentNodeIdHash: "a".repeat(64),
      nodeSemanticHash: "d".repeat(64),
    },
  ];
}

async function reserve(store = ledger(), suffix = "default") {
  const keyHash = hashIdempotencyKey(`tree-${suffix}`);
  await store.withGlobalLock(() => store.reserve(keyHash, "e".repeat(64), evidence()));
  return { store, keyHash };
}

async function advanceToVerifiedNodeEvidence(store: CreateTaskTreeLedger, keyHash: string) {
  await store.transitionBatch(keyHash, "writing");
  await store.transitionNode(keyHash, 0, "mutation_dispatched");
  await store.transitionNode(keyHash, 0, "task_created", { taskId: "task-root" });
  await store.transitionNode(keyHash, 0, "field_verified");
  await store.transitionNode(keyHash, 1, "mutation_dispatched");
  await store.transitionNode(keyHash, 1, "task_created", { taskId: "task-child" });
  await store.transitionNode(keyHash, 1, "field_verified");
  await store.transitionNode(keyHash, 0, "group_formed");
  await store.transitionNode(keyHash, 0, "structure_verified");
}

describe("create_task Tree Ledger version 2", () => {
  it("freezes the complete legal batch and node transition matrices", () => {
    const batchStates: TreeTaskLedgerBatchState[] = [
      "reserved",
      "retryable_validation_error",
      "terminal_prewrite_error",
      "writing",
      "verified",
      "verification_failed",
      "partial_success",
      "outcome_unknown",
    ];
    const expectedBatch: Record<TreeTaskLedgerBatchState, TreeTaskLedgerBatchState[]> = {
      reserved: ["retryable_validation_error", "terminal_prewrite_error", "writing"],
      retryable_validation_error: ["writing", "retryable_validation_error", "terminal_prewrite_error"],
      terminal_prewrite_error: [],
      writing: ["retryable_validation_error", "terminal_prewrite_error", "verified", "verification_failed", "partial_success", "outcome_unknown"],
      verified: [],
      verification_failed: ["verified", "partial_success"],
      partial_success: [],
      outcome_unknown: [],
    };
    for (const from of batchStates) {
      for (const to of batchStates) {
        expect(isTreeBatchTransitionAllowed(from, to), `${from} -> ${to}`)
          .toBe(expectedBatch[from].includes(to));
      }
    }

    const nodeStates: TreeTaskLedgerNodeState[] = [
      "pending",
      "mutation_dispatched",
      "prewrite_failed",
      "task_created",
      "field_verified",
      "group_formed",
      "structure_verified",
      "verification_failed",
      "verification_mismatch",
      "not_attempted",
      "outcome_unknown",
    ];
    const expectedNode: Record<TreeTaskLedgerNodeState, TreeTaskLedgerNodeState[]> = {
      pending: ["mutation_dispatched", "not_attempted"],
      mutation_dispatched: ["prewrite_failed", "task_created", "outcome_unknown"],
      prewrite_failed: ["mutation_dispatched"],
      task_created: ["field_verified", "verification_failed"],
      field_verified: ["group_formed", "verification_failed"],
      group_formed: ["structure_verified", "verification_failed"],
      structure_verified: ["verification_failed"],
      verification_failed: ["field_verified", "group_formed", "structure_verified", "verification_mismatch"],
      verification_mismatch: [],
      not_attempted: [],
      outcome_unknown: [],
    };
    for (const from of nodeStates) {
      for (const to of nodeStates) {
        expect(isTreeNodeTransitionAllowed(from, to), `${from} -> ${to}`)
          .toBe(expectedNode[from].includes(to));
      }
    }
  });

  it("persists an atomic, checksummed, permission-bounded and privacy-safe record", async () => {
    const { keyHash } = await reserve();
    const recordPath = join(directory, "tree-records", `${keyHash}.json`);
    const raw = await readFile(recordPath, "utf8");
    const parsed = JSON.parse(raw);
    expect(parsed.version).toBe(2);
    expect(parsed.checksum).toBe(treeRecordChecksum(parsed.record));
    expect((await stat(directory)).mode & 0o777).toBe(0o700);
    expect((await stat(join(directory, "tree-records"))).mode & 0o777).toBe(0o700);
    expect((await stat(recordPath)).mode & 0o777).toBe(0o600);
    expect(await readdir(join(directory, "tree-records"))).toEqual([`${keyHash}.json`]);
    for (const secret of [
      "Private task name",
      "Private note",
      "raw-node-id",
      "private-tag-id",
      "private-destination-id",
      "Private/Project/Path",
    ]) expect(raw).not.toContain(secret);
  });

  it("accepts the complete legal node and batch path to verified", async () => {
    const { store, keyHash } = await reserve();
    await store.withGlobalLock(async () => {
      await advanceToVerifiedNodeEvidence(store, keyHash);
      await store.transitionBatch(keyHash, "verified", {
        resultCode: "success",
        replayUntil: "2026-07-26T00:00:00.000Z",
      });
    });
    expect(await store.read(keyHash)).toMatchObject({
      state: "verified",
      nodes: [
        { state: "structure_verified", lastVerifiedStage: "group_formed" },
        { state: "field_verified", lastVerifiedStage: "field_verified" },
      ],
    });
  });

  it("closes node verification recovery through field, group and structure stages", async () => {
    const { store, keyHash } = await reserve();
    await store.withGlobalLock(async () => {
      await advanceToVerifiedNodeEvidence(store, keyHash);
      await store.transitionNode(keyHash, 0, "verification_failed", {
        resultCode: "final_verifier_unavailable",
      });
      expect((await store.read(keyHash))!.nodes[0]).toMatchObject({
        state: "verification_failed",
        lastVerifiedStage: "group_formed",
      });
      await store.transitionBatch(keyHash, "verification_failed", {
        resultCode: "final_verifier_unavailable",
      });
      await store.transitionNode(keyHash, 0, "field_verified");
      await store.transitionNode(keyHash, 0, "group_formed");
      await store.transitionNode(keyHash, 0, "structure_verified");
      await store.transitionBatch(keyHash, "verified", {
        resultCode: "success",
        replayUntil: "2026-07-26T00:00:00.000Z",
      });
    });
    expect((await store.read(keyHash))!.state).toBe("verified");
  });

  it("moves a deterministic verification mismatch to partial_success", async () => {
    const { store, keyHash } = await reserve();
    await store.withGlobalLock(async () => {
      await advanceToVerifiedNodeEvidence(store, keyHash);
      await store.transitionNode(keyHash, 0, "verification_failed", {
        resultCode: "readback_unavailable",
      });
      await store.transitionBatch(keyHash, "verification_failed");
      await store.transitionNode(keyHash, 0, "verification_mismatch", {
        resultCode: "direct_child_set_mismatch",
      });
      await store.transitionBatch(keyHash, "partial_success", {
        resultCode: "partial_success.parent_structure",
      });
    });
    const result = await store.read(keyHash);
    expect(result?.state).toBe("partial_success");
    expect(result?.nodes[0].state).toBe("verification_mismatch");
  });

  it("allows a deterministic tree-scope mismatch without inventing a failed node", async () => {
    const { store, keyHash } = await reserve(ledger(), "tree-scope-mismatch");
    await store.withGlobalLock(async () => {
      await advanceToVerifiedNodeEvidence(store, keyHash);
      await store.transitionBatch(keyHash, "verification_failed", {
        resultCode: "deterministic_mismatch.aggregate_node_count",
      });
      await expect(store.transitionBatch(keyHash, "partial_success", {
        resultCode: "aggregate_node_count",
      })).resolves.toMatchObject({ state: "partial_success" });
    });
    expect((await store.read(keyHash))?.nodes.some(node =>
      node.state === "verification_mismatch",
    )).toBe(false);
  });

  it("rejects batch verified while any node lacks its required final evidence", async () => {
    const { store, keyHash } = await reserve();
    await store.withGlobalLock(async () => {
      await store.transitionBatch(keyHash, "writing");
      await expect(store.transitionBatch(keyHash, "verified", {
        replayUntil: "2026-07-26T00:00:00.000Z",
      })).rejects.toMatchObject<CreateTaskOperationError>({
        detail: { code: "ledger_invariant_failed", reason: "invalid_transition" },
      });
    });
  });

  it("allows mid-tree verification_failed with durable not_attempted nodes", async () => {
    const verification = await reserve(ledger(), "incomplete-verification");
    await verification.store.withGlobalLock(async () => {
      await verification.store.transitionBatch(verification.keyHash, "writing");
      await verification.store.transitionNode(verification.keyHash, 0, "mutation_dispatched");
      await verification.store.transitionNode(verification.keyHash, 0, "task_created", {
        taskId: "task-root",
      });
      await verification.store.transitionNode(verification.keyHash, 0, "verification_failed");
      await verification.store.transitionNode(verification.keyHash, 1, "not_attempted");
      await expect(verification.store.transitionBatch(
        verification.keyHash,
        "verification_failed",
      )).resolves.toMatchObject({
        state: "verification_failed",
        nodes: [
          { state: "verification_failed", taskId: "task-root" },
          { state: "not_attempted" },
        ],
      });
    });
  });

  it("rejects verification_failed with pending, dispatched, unknown or missing created IDs", async () => {
    for (const [suffix, prepare] of [
      ["pending", async (store: CreateTaskTreeLedger, keyHash: string) => {
        await store.transitionNode(keyHash, 0, "mutation_dispatched");
        await store.transitionNode(keyHash, 0, "task_created", { taskId: "task-root" });
        await store.transitionNode(keyHash, 0, "verification_failed");
      }],
      ["dispatched", async (store: CreateTaskTreeLedger, keyHash: string) => {
        await store.transitionNode(keyHash, 0, "mutation_dispatched");
      }],
      ["unknown", async (store: CreateTaskTreeLedger, keyHash: string) => {
        await store.transitionNode(keyHash, 0, "mutation_dispatched");
        await store.transitionNode(keyHash, 0, "outcome_unknown");
        await store.transitionNode(keyHash, 1, "not_attempted");
      }],
    ] as const) {
      const value = await reserve(ledger(), `bad-verification-${suffix}`);
      await value.store.withGlobalLock(async () => {
        await value.store.transitionBatch(value.keyHash, "writing");
        await prepare(value.store, value.keyHash);
        await expect(value.store.transitionBatch(value.keyHash, "verification_failed"))
          .rejects.toBeInstanceOf(CreateTaskOperationError);
      });
    }
  });

  it("requires node evidence for outcome_unknown", async () => {

    const unknown = await reserve(ledger(), "unknown-without-node");
    await unknown.store.withGlobalLock(async () => {
      await unknown.store.transitionBatch(unknown.keyHash, "writing");
      await expect(unknown.store.transitionBatch(unknown.keyHash, "outcome_unknown"))
        .rejects.toBeInstanceOf(CreateTaskOperationError);
      await unknown.store.transitionNode(unknown.keyHash, 0, "mutation_dispatched");
      await unknown.store.transitionNode(unknown.keyHash, 0, "outcome_unknown");
      await expect(unknown.store.transitionBatch(unknown.keyHash, "outcome_unknown"))
        .resolves.toMatchObject({ state: "outcome_unknown" });
    });
  });

  it("permits only allowlisted, zero-write, zero-unknown prewrite retry evidence", async () => {
    const { store, keyHash } = await reserve();
    await store.withGlobalLock(async () => {
      await store.transitionBatch(keyHash, "writing");
      await store.transitionNode(keyHash, 0, "mutation_dispatched");
      await store.transitionNode(keyHash, 0, "prewrite_failed", { resultCode: "query_failed" });
      await store.transitionBatch(keyHash, "retryable_validation_error", {
        resultCode: "query_failed",
      });
      await expect(store.retryPrewriteNode(keyHash, "f".repeat(64), 0))
        .rejects.toMatchObject<CreateTaskOperationError>({
          detail: { code: "idempotency_conflict", mayHaveWritten: false },
        });
      const retried = await store.retryPrewriteNode(keyHash, "e".repeat(64), 0);
      expect(retried.state).toBe("writing");
      expect(retried.nodes[0]).toMatchObject({ state: "mutation_dispatched" });
      expect(retried.nodes[0]).not.toHaveProperty("taskId");
    });
  });

  it("rejects non-allowlisted or non-zero-write prewrite retries", async () => {
    const badReason = await reserve(ledger(), "bad-reason");
    await badReason.store.withGlobalLock(async () => {
      await badReason.store.transitionBatch(badReason.keyHash, "writing");
      await badReason.store.transitionNode(badReason.keyHash, 0, "mutation_dispatched");
      await badReason.store.transitionNode(badReason.keyHash, 0, "prewrite_failed", {
        resultCode: "tag_inactive",
      });
      await expect(badReason.store.transitionBatch(
        badReason.keyHash,
        "retryable_validation_error",
      )).rejects.toBeInstanceOf(CreateTaskOperationError);
    });

    const afterWrite = await reserve(ledger(), "after-write");
    await afterWrite.store.withGlobalLock(async () => {
      await afterWrite.store.transitionBatch(afterWrite.keyHash, "writing");
      await afterWrite.store.transitionNode(afterWrite.keyHash, 0, "mutation_dispatched");
      await afterWrite.store.transitionNode(afterWrite.keyHash, 0, "task_created", {
        taskId: "task-root",
      });
      await afterWrite.store.transitionNode(afterWrite.keyHash, 1, "mutation_dispatched");
      await afterWrite.store.transitionNode(afterWrite.keyHash, 1, "prewrite_failed", {
        resultCode: "query_failed",
      });
      await expect(afterWrite.store.transitionBatch(
        afterWrite.keyHash,
        "retryable_validation_error",
      )).rejects.toBeInstanceOf(CreateTaskOperationError);
    });
  });

  it.each([
    ["reserved", "verified"],
    ["terminal_prewrite_error", "writing"],
    ["verified", "verification_failed"],
    ["partial_success", "writing"],
    ["outcome_unknown", "writing"],
  ] as const)("rejects illegal batch transition %s -> %s", async (from, to) => {
    const { store, keyHash } = await reserve(ledger(), `${from}-${to}`);
    if (from !== "reserved") {
      const record = await store.read(keyHash) as TreeTaskLedgerRecord;
      const rawPath = join(directory, "tree-records", `${keyHash}.json`);
      const mutated = { ...record, state: from };
      await writeFile(rawPath, JSON.stringify({
        version: 2,
        record: mutated,
        checksum: treeRecordChecksum(mutated),
      }));
    }
    await expect(store.withGlobalLock(() => store.transitionBatch(keyHash, to)))
      .rejects.toBeInstanceOf(CreateTaskOperationError);
  });

  it("rejects corrupted checksum, unknown version, illegal shape and sensitive extra fields", async () => {
    const { store, keyHash } = await reserve();
    const path = join(directory, "tree-records", `${keyHash}.json`);
    const original = JSON.parse(await readFile(path, "utf8"));

    await writeFile(path, JSON.stringify({ ...original, checksum: "0".repeat(64) }));
    await expect(store.read(keyHash)).rejects.toMatchObject<CreateTaskOperationError>({
      detail: { code: "ledger_invariant_failed", mayHaveWritten: true },
    });

    await writeFile(path, JSON.stringify({ ...original, version: 999 }));
    await expect(store.read(keyHash)).rejects.toBeInstanceOf(CreateTaskOperationError);

    const withSensitiveField = structuredClone(original);
    withSensitiveField.record.nodes[0].name = "Private task name";
    withSensitiveField.checksum = treeRecordChecksum(withSensitiveField.record);
    await writeFile(path, JSON.stringify(withSensitiveField));
    await expect(store.read(keyHash)).rejects.toBeInstanceOf(CreateTaskOperationError);
  });

  it("aggregates replay evidence without task content or mutation callbacks", async () => {
    const { store, keyHash } = await reserve();
    await store.withGlobalLock(async () => {
      await store.transitionBatch(keyHash, "writing");
      await store.transitionNode(keyHash, 0, "mutation_dispatched");
      await store.transitionNode(keyHash, 0, "task_created", { taskId: "task-root" });
      await store.transitionNode(keyHash, 0, "verification_failed");
      await store.transitionNode(keyHash, 1, "not_attempted");
      await store.transitionBatch(keyHash, "partial_success");
    });
    expect(aggregateTreeLedgerEvidence((await store.read(keyHash))!)).toEqual({
      mayHaveWritten: true,
      hasOutcomeUnknown: false,
      allTaskIdsKnown: false,
      allNodesAtRequiredVerificationStage: false,
      verificationFailedOrdinals: [0],
      verificationMismatchOrdinals: [],
      notAttemptedOrdinals: [1],
    });
  });
});
