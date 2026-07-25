import { describe, expect, it } from "vitest";
import {
  collectNodewiseReplay,
  DeterministicFakePrimitive,
  DeterministicFakeVerifier,
  phase0Fingerprint,
  phase0KeyHash,
  Phase0SharedLedger,
  Phase0TreeEngine,
  prevalidateUniqueTreeTags,
  type Phase0Plan,
  type Phase0Record,
  validatePerNodeTagSet,
  verifyDirectChildren,
  verifyExactNodeTagSet,
} from "./phase0Harness.js";

const key = "123e4567-e89b-42d3-a456-426614174000";

function makePlan(nodeCount: number): Phase0Plan {
  const childIds = Array.from({ length: nodeCount - 1 }, (_, index) => `n${index + 1}`);
  return {
    nodes: [
      { nodeId: "n0", expectedChildren: childIds },
      ...childIds.map(nodeId => ({
        nodeId,
        parentNodeId: "n0",
        expectedChildren: [],
      })),
    ],
  };
}

function seededRecord(
  branch: "v4" | "v5",
  fingerprint: string,
  state: Phase0Record["batchState"] = "reserved",
): Phase0Record {
  return {
    branch,
    keyHash: phase0KeyHash(key),
    fingerprint,
    batchState: state,
    nodes: [{ nodeId: "n0", state: "planned" }],
  };
}

describe("create_task Tree V5 Phase 0 deterministic harness", () => {
  it.each([2, 5, 10, 20])(
    "executes and replays %i nodes without a second primitive dispatch",
    async nodeCount => {
      const primitive = new DeterministicFakePrimitive();
      const verifier = new DeterministicFakeVerifier();
      const engine = new Phase0TreeEngine(new Phase0SharedLedger(), primitive, verifier);
      const plan = makePlan(nodeCount);

      const first = await engine.execute(key, plan);
      expect(first).toMatchObject({ code: "verified", replayed: false });
      expect(first.nodes).toHaveLength(nodeCount);
      expect(primitive.calls).toHaveLength(nodeCount);

      const replay = await engine.execute(key, plan);
      expect(replay).toMatchObject({ code: "verified", replayed: true });
      expect(replay.nodes).toHaveLength(nodeCount);
      expect(primitive.calls).toHaveLength(nodeCount);
      expect(verifier.calls).toHaveLength(1);
    },
  );

  it("serializes V4/V5 reservation and rejects a cross-namespace key collision", async () => {
    const ledger = new Phase0SharedLedger();
    const plan = makePlan(2);
    const fingerprint = phase0Fingerprint(plan);
    const makeV4 = (keyHash: string): Phase0Record => ({
      ...seededRecord("v4", "v4-fingerprint"),
      keyHash,
    });
    const [v4, v5] = await Promise.all([
      ledger.reserve("v4", key, "v4-fingerprint", makeV4),
      ledger.reserve("v5", key, fingerprint, keyHash => ({
        ...seededRecord("v5", fingerprint),
        keyHash,
      })),
    ]);

    expect([v4.kind, v5.kind].sort()).toEqual(["conflict", "reserved"]);
    expect(ledger.records.size + ledger.treeRecords.size).toBe(1);
  });

  it("fails closed if the same key already exists in both namespaces", async () => {
    const ledger = new Phase0SharedLedger();
    ledger.seed("v4", key, seededRecord("v4", "v4"));
    ledger.seed("v5", key, seededRecord("v5", phase0Fingerprint(makePlan(2))));
    const engine = new Phase0TreeEngine(
      ledger,
      new DeterministicFakePrimitive(),
      new DeterministicFakeVerifier(),
    );

    await expect(engine.execute(key, makePlan(2))).resolves.toEqual({
      code: "ledger_invariant_failed",
      reason: "namespace_collision",
      mayHaveWritten: true,
      retrySafe: false,
    });
  });

  it("allows only an allowlisted zero-write prewrite failure to retry with the same fingerprint", async () => {
    const primitive = new DeterministicFakePrimitive();
    primitive.queue(
      "n0",
      { kind: "prewrite_failed", reason: "query_failed" },
      { kind: "created" },
    );
    const ledger = new Phase0SharedLedger();
    const engine = new Phase0TreeEngine(ledger, primitive, new DeterministicFakeVerifier());

    await expect(engine.execute(key, makePlan(2))).resolves.toMatchObject({
      code: "retryable_validation_error",
      reason: "query_failed",
    });
    await expect(engine.execute(key, makePlan(2))).resolves.toMatchObject({
      code: "verified",
      replayed: true,
    });
    expect(primitive.calls).toEqual(["n0", "n0", "n1"]);

    await expect(engine.execute(key, makePlan(5))).resolves.toMatchObject({
      code: "idempotency_conflict",
      mayHaveWritten: true,
    });
  });

  it("does not retry a non-allowlisted prewrite failure", async () => {
    const primitive = new DeterministicFakePrimitive();
    primitive.queue("n0", { kind: "prewrite_failed", reason: "tag_inactive" });
    const engine = new Phase0TreeEngine(
      new Phase0SharedLedger(),
      primitive,
      new DeterministicFakeVerifier(),
    );

    await expect(engine.execute(key, makePlan(2))).resolves.toMatchObject({
      code: "terminal_prewrite_error",
      reason: "tag_inactive",
    });
    await expect(engine.execute(key, makePlan(2))).resolves.toMatchObject({
      code: "terminal_prewrite_error",
      replayed: true,
    });
    expect(primitive.calls).toEqual(["n0"]);
  });

  it("recovers verification_failed to verified by read-only replay", async () => {
    const primitive = new DeterministicFakePrimitive();
    const verifier = new DeterministicFakeVerifier();
    verifier.queue(
      { kind: "transient", reason: "readback_unavailable", failureScope: "tree" },
      { kind: "verified" },
    );
    const engine = new Phase0TreeEngine(new Phase0SharedLedger(), primitive, verifier);

    await expect(engine.execute(key, makePlan(5))).resolves.toMatchObject({
      code: "verification_failed",
      failureScope: "tree",
      replayed: false,
    });
    await expect(engine.execute(key, makePlan(5))).resolves.toMatchObject({
      code: "verified",
      replayed: true,
    });
    expect(primitive.calls).toHaveLength(5);
    expect(verifier.calls).toEqual([
      { replay: false, nodeCount: 5 },
      { replay: true, nodeCount: 5 },
    ]);
  });

  it("recovers verification_failed to parent_structure partial without another write", async () => {
    const primitive = new DeterministicFakePrimitive();
    const verifier = new DeterministicFakeVerifier();
    verifier.queue(
      {
        kind: "transient",
        reason: "final_verifier_unavailable",
        failureScope: "parent_structure",
        failedNodeId: "n0",
      },
      { kind: "partial", failureScope: "parent_structure", failedNodeId: "n0" },
    );
    const engine = new Phase0TreeEngine(new Phase0SharedLedger(), primitive, verifier);

    await engine.execute(key, makePlan(5));
    await expect(engine.execute(key, makePlan(5))).resolves.toMatchObject({
      code: "partial_success",
      failureScope: "parent_structure",
      failedNodeId: "n0",
      replayed: true,
      notAttemptedNodeIds: [],
    });
    expect(primitive.calls).toHaveLength(5);
  });

  it("stops after deterministic partial or outcome_unknown and replays without continuing", async () => {
    const partialPrimitive = new DeterministicFakePrimitive();
    partialPrimitive.queue("n1", { kind: "prewrite_failed", reason: "tag_inactive" });
    const partialEngine = new Phase0TreeEngine(
      new Phase0SharedLedger(),
      partialPrimitive,
      new DeterministicFakeVerifier(),
    );
    await expect(partialEngine.execute(key, makePlan(5))).resolves.toMatchObject({
      code: "partial_success",
      failureScope: "node",
      failedNodeId: "n1",
      notAttemptedNodeIds: ["n2", "n3", "n4"],
    });
    await partialEngine.execute(key, makePlan(5));
    expect(partialPrimitive.calls).toEqual(["n0", "n1"]);

    const unknownPrimitive = new DeterministicFakePrimitive();
    unknownPrimitive.queue("n1", { kind: "outcome_unknown" });
    const unknownEngine = new Phase0TreeEngine(
      new Phase0SharedLedger(),
      unknownPrimitive,
      new DeterministicFakeVerifier(),
    );
    await expect(unknownEngine.execute(key, makePlan(5))).resolves.toMatchObject({
      code: "outcome_unknown",
      uncertainNodeId: "n1",
      notAttemptedNodeIds: ["n2", "n3", "n4"],
    });
    await unknownEngine.execute(key, makePlan(5));
    expect(unknownPrimitive.calls).toEqual(["n0", "n1"]);
  });

  it.each([
    {
      boundary: "mutation_dispatched",
      nodes: [
        { nodeId: "n0", state: "mutation_dispatched" as const },
        { nodeId: "n1", state: "planned" as const },
      ],
      expected: { code: "outcome_unknown", uncertainNodeId: "n0" },
    },
    {
      boundary: "task_id_persisted",
      nodes: [
        { nodeId: "n0", state: "task_id_persisted" as const, taskId: "fake-task-n0" },
        { nodeId: "n1", state: "planned" as const },
      ],
      expected: { code: "partial_success", notAttemptedNodeIds: ["n1"] },
    },
    {
      boundary: "field_verified",
      nodes: [
        { nodeId: "n0", state: "field_verified" as const, taskId: "fake-task-n0" },
        { nodeId: "n1", state: "planned" as const },
      ],
      expected: { code: "partial_success", notAttemptedNodeIds: ["n1"] },
    },
  ])("replays an interrupted $boundary boundary without further dispatch", async scenario => {
    const plan = makePlan(2);
    const ledger = new Phase0SharedLedger();
    ledger.seed("v5", key, {
      branch: "v5",
      keyHash: phase0KeyHash(key),
      fingerprint: phase0Fingerprint(plan),
      batchState: "writing",
      nodes: scenario.nodes,
    });
    const primitive = new DeterministicFakePrimitive();
    const engine = new Phase0TreeEngine(ledger, primitive, new DeterministicFakeVerifier());

    await expect(engine.execute(key, plan)).resolves.toMatchObject({
      ...scenario.expected,
      replayed: true,
    });
    expect(primitive.calls).toEqual([]);
  });

  it("recovers an interruption after all task IDs were persisted through verifier only", async () => {
    const plan = makePlan(2);
    const ledger = new Phase0SharedLedger();
    ledger.seed("v5", key, {
      branch: "v5",
      keyHash: phase0KeyHash(key),
      fingerprint: phase0Fingerprint(plan),
      batchState: "writing",
      nodes: [
        { nodeId: "n0", state: "group_formed", taskId: "fake-task-n0" },
        { nodeId: "n1", state: "field_verified", taskId: "fake-task-n1" },
      ],
    });
    const primitive = new DeterministicFakePrimitive();
    const verifier = new DeterministicFakeVerifier();
    const engine = new Phase0TreeEngine(ledger, primitive, verifier);

    await expect(engine.execute(key, plan)).resolves.toMatchObject({
      code: "verified",
      replayed: true,
    });
    expect(primitive.calls).toEqual([]);
    expect(verifier.calls).toEqual([{ replay: true, nodeCount: 2 }]);
  });

  it("preserves every node in a node-wise replay when one readback is unavailable", async () => {
    const nodes = [
      { nodeId: "n0", state: "group_formed" as const, taskId: "task-0" },
      { nodeId: "n1", state: "field_verified" as const, taskId: "task-1" },
      { nodeId: "n2", state: "planned" as const },
    ];
    const report = await collectNodewiseReplay(nodes, async taskId => {
      if (taskId === "task-1") throw new Error("deterministic unavailable");
      return { id: taskId };
    });
    expect(report).toEqual([
      { nodeId: "n0", taskId: "task-0", current: { id: "task-0" } },
      { nodeId: "n1", taskId: "task-1", unavailable: true },
      { nodeId: "n2" },
    ]);
  });

  it("separates global unique Tag facts from per-node mutual exclusion and exact sets", () => {
    const facts = [
      { requestedId: "parent", canonicalId: "parent", active: true, ancestorIds: [] },
      { requestedId: "child", canonicalId: "child", active: true, ancestorIds: ["parent"] },
    ];
    expect(() => prevalidateUniqueTreeTags(facts)).not.toThrow();
    expect(() => validatePerNodeTagSet(["parent"], facts)).not.toThrow();
    expect(() => validatePerNodeTagSet(["child"], facts)).not.toThrow();
    expect(() => validatePerNodeTagSet(["parent", "child"], facts)).toThrow(/mutually exclusive/);
    expect(() => verifyExactNodeTagSet(["child"], ["parent"])).toThrow(/exact/);
  });

  it("requires exact direct-child IDs initially and only warns about extras after success", () => {
    expect(() => verifyDirectChildren(["n1", "n2"], ["n1", "n2"], "initial")).not.toThrow();
    expect(() => verifyDirectChildren(["n1", "n2"], ["n1", "n2", "external"], "initial"))
      .toThrow(/parent_structure/);
    expect(verifyDirectChildren(
      ["n1", "n2"],
      ["n1", "n2", "external"],
      "successful_replay",
    )).toEqual({ warnings: ["replayed_current_state_changed"] });
    expect(() => verifyDirectChildren(["n1", "n2"], ["n2", "n1"], "successful_replay"))
      .toThrow(/parent_structure/);
  });
});
