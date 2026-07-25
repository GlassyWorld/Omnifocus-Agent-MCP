import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CreateTaskOperationError } from "./createTaskErrors.js";
import { CreateTaskLedger, hashIdempotencyKey } from "./createTaskLedger.js";
import {
  CreateTaskTreeLedger,
  type NewTreeLedgerNodeEvidence,
} from "./createTaskTreeLedger.js";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "create-task-namespace-claim-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function options(stateDirectory = directory) {
  return {
    stateDirectory,
    lockTimeoutMs: 300,
    pollIntervalMs: 5,
    staleLockMs: 50,
  };
}

function nodes(): NewTreeLedgerNodeEvidence[] {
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

describe("create_task V4/V5 cross-namespace key claim", () => {
  it("rejects V4 and V5 reservation outside the shared mutation lock", async () => {
    const keyHash = hashIdempotencyKey("lock-required");
    await expect(new CreateTaskLedger(options()).reserve(keyHash, "1".repeat(64)))
      .rejects.toMatchObject<CreateTaskOperationError>({
        detail: { code: "ledger_invariant_failed", reason: "mutation_lock_not_held" },
      });
    await expect(new CreateTaskTreeLedger(options()).reserve(
      keyHash,
      "2".repeat(64),
      nodes(),
    )).rejects.toMatchObject<CreateTaskOperationError>({
      detail: { code: "ledger_invariant_failed", reason: "mutation_lock_not_held" },
    });
  });

  it("keeps V4 version 1 format and normal behavior when no Tree record exists", async () => {
    const keyHash = hashIdempotencyKey("v4-only");
    const store = new CreateTaskLedger(options());
    const record = await store.withGlobalLock(() => store.reserve(keyHash, "1".repeat(64)));
    expect(record).toMatchObject({ state: "reserved", payloadHash: "1".repeat(64) });
    const persisted = JSON.parse(await readFile(
      join(directory, "records", `${keyHash}.json`),
      "utf8",
    ));
    expect(persisted.version).toBe(1);
    expect(Object.keys(persisted).sort()).toEqual(["checksum", "record", "version"]);
  });

  it("returns same-branch records and keeps different fingerprints bound", async () => {
    const keyHash = hashIdempotencyKey("same-branch");
    const v4 = new CreateTaskLedger(options());
    await v4.withGlobalLock(() => v4.reserve(keyHash, "1".repeat(64)));
    await expect(v4.withGlobalLock(() => v4.reserve(keyHash, "2".repeat(64))))
      .resolves.toMatchObject({ payloadHash: "1".repeat(64) });

    const treeHash = hashIdempotencyKey("tree-same-branch");
    const v5 = new CreateTaskTreeLedger(options());
    await v5.withGlobalLock(() => v5.reserve(treeHash, "3".repeat(64), nodes()));
    await expect(v5.withGlobalLock(() => v5.reserve(treeHash, "3".repeat(64), nodes())))
      .resolves.toMatchObject({ payloadHash: "3".repeat(64) });
    await expect(v5.withGlobalLock(() => v5.reserve(treeHash, "4".repeat(64), nodes())))
      .rejects.toMatchObject<CreateTaskOperationError>({
        detail: { code: "idempotency_conflict", mayHaveWritten: false },
      });
  });

  it("classifies a pure-prewrite record in the other namespace as mayHaveWritten=false", async () => {
    const keyHash = hashIdempotencyKey("prewrite-other");
    const v4 = new CreateTaskLedger(options());
    await v4.withGlobalLock(() => v4.reserve(keyHash, "1".repeat(64)));
    const v5 = new CreateTaskTreeLedger(options());
    await expect(v5.withGlobalLock(() => v5.reserve(keyHash, "2".repeat(64), nodes())))
      .rejects.toMatchObject<CreateTaskOperationError>({
        detail: { code: "idempotency_conflict", mayHaveWritten: false, retrySafe: false },
      });
  });

  it("classifies a possibly-written record in the other namespace as mayHaveWritten=true", async () => {
    const keyHash = hashIdempotencyKey("written-other");
    const v4 = new CreateTaskLedger(options());
    await v4.withGlobalLock(async () => {
      await v4.reserve(keyHash, "1".repeat(64));
      await v4.transition(keyHash, "write_started");
    });
    const v5 = new CreateTaskTreeLedger(options());
    await expect(v5.withGlobalLock(() => v5.reserve(keyHash, "2".repeat(64), nodes())))
      .rejects.toMatchObject<CreateTaskOperationError>({
        detail: { code: "idempotency_conflict", mayHaveWritten: true, retrySafe: false },
      });
  });

  it("applies the same pure-prewrite and possibly-written classification from V5 to V4", async () => {
    const pureKeyHash = hashIdempotencyKey("tree-prewrite-other");
    const v5 = new CreateTaskTreeLedger(options());
    await v5.withGlobalLock(() => v5.reserve(pureKeyHash, "2".repeat(64), nodes()));
    const v4 = new CreateTaskLedger(options());
    await expect(v4.withGlobalLock(() => v4.reserve(pureKeyHash, "1".repeat(64))))
      .rejects.toMatchObject<CreateTaskOperationError>({
        detail: { code: "idempotency_conflict", mayHaveWritten: false },
      });

    const writingKeyHash = hashIdempotencyKey("tree-writing-other");
    await v5.withGlobalLock(async () => {
      await v5.reserve(writingKeyHash, "3".repeat(64), nodes());
      await v5.transitionBatch(writingKeyHash, "writing");
    });
    await expect(v4.withGlobalLock(() => v4.reserve(writingKeyHash, "4".repeat(64))))
      .rejects.toMatchObject<CreateTaskOperationError>({
        detail: { code: "idempotency_conflict", mayHaveWritten: true },
      });
  });

  it("fails with an independent privacy-safe invariant error when both namespaces contain the key", async () => {
    const key = "both-namespaces";
    const keyHash = hashIdempotencyKey(key);
    const v4 = new CreateTaskLedger(options());
    await v4.withGlobalLock(() => v4.reserve(keyHash, "1".repeat(64)));

    const donor = await mkdtemp(join(tmpdir(), "create-task-tree-donor-"));
    try {
      const donorTree = new CreateTaskTreeLedger(options(donor));
      await donorTree.withGlobalLock(() => donorTree.reserve(keyHash, "2".repeat(64), nodes()));
      await mkdir(join(directory, "tree-records"), { recursive: true, mode: 0o700 });
      await cp(
        join(donor, "tree-records", `${keyHash}.json`),
        join(directory, "tree-records", `${keyHash}.json`),
      );
    } finally {
      await rm(donor, { recursive: true, force: true });
    }

    let error: CreateTaskOperationError | undefined;
    try {
      await v4.withGlobalLock(() => v4.reserve(keyHash, "1".repeat(64)));
    } catch (caught) {
      error = caught as CreateTaskOperationError;
    }
    expect(error?.detail).toEqual({
      code: "ledger_invariant_failed",
      message: "The create_task idempotency key exists in both V4 and V5 Ledger namespaces.",
      mayHaveWritten: true,
      retrySafe: false,
      reason: "namespace_collision",
    });
    expect(JSON.stringify(error?.detail)).not.toContain(key);
    expect(JSON.stringify(error?.detail)).not.toContain(keyHash);
    expect(await readFile(join(directory, "records", `${keyHash}.json`), "utf8")).toBeTruthy();
    expect(await readFile(join(directory, "tree-records", `${keyHash}.json`), "utf8")).toBeTruthy();
  });

  it.each([
    { namespace: "records", version: 999 },
    { namespace: "tree-records", version: 999 },
  ])("fails closed on an unknown $namespace record version", async ({ namespace, version }) => {
    const keyHash = hashIdempotencyKey(`bad-${namespace}`);
    await mkdir(join(directory, namespace), { recursive: true, mode: 0o700 });
    await writeFile(
      join(directory, namespace, `${keyHash}.json`),
      JSON.stringify({ version, record: {}, checksum: "bad" }),
      { mode: 0o600 },
    );
    const branch = namespace === "records"
      ? new CreateTaskTreeLedger(options())
      : new CreateTaskLedger(options());
    const operation = branch instanceof CreateTaskLedger
      ? () => branch.reserve(keyHash, "1".repeat(64))
      : () => branch.reserve(keyHash, "1".repeat(64), nodes());
    await expect(branch.withGlobalLock(operation as () => Promise<any>))
      .rejects.toBeInstanceOf(CreateTaskOperationError);
  });

  it("serializes concurrent V4/V5 reservation without a check/reserve gap", async () => {
    const keyHash = hashIdempotencyKey("concurrent-cross-branch");
    const v4 = new CreateTaskLedger(options());
    const v5 = new CreateTaskTreeLedger(options());
    const results = await Promise.allSettled([
      v4.withGlobalLock(() => v4.reserve(keyHash, "1".repeat(64))),
      v5.withGlobalLock(() => v5.reserve(keyHash, "2".repeat(64), nodes())),
    ]);
    expect(results.map(result => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    const rejected = results.find(result => result.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject<CreateTaskOperationError>({
      detail: { code: "idempotency_conflict" },
    });
    const present = await Promise.all([
      readFile(join(directory, "records", `${keyHash}.json`), "utf8").then(() => true, () => false),
      readFile(join(directory, "tree-records", `${keyHash}.json`), "utf8").then(() => true, () => false),
    ]);
    expect(present.filter(Boolean)).toHaveLength(1);
  });
});
