import { access, mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fingerprintCreateTaskTreePlan,
} from "./createTaskTreeCanonicalizer.js";
import { CreateTaskTreeLedger } from "./createTaskTreeLedger.js";
import type {
  TreeNodePrimitiveRequest,
  TreeNodePrimitiveResult,
} from "./createTaskTreeNodePrimitive.js";
import type {
  TreeTaskObservation,
  TreeTaskObservationReader,
} from "./createTaskTreeObservation.js";
import {
  CreateTaskTreeService,
  type CreateTaskTreeExecutionRequest,
  type TreeServiceCheckpoint,
} from "./createTaskTreeService.js";
import type { TreeExecutionPlan } from "./createTaskTreeTopology.js";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "create-task-tree-service-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function plan(): TreeExecutionPlan {
  return {
    version: 1,
    destination: { kind: "inbox" },
    nodes: [
      {
        nodeId: "root", parentNodeId: null, ordinal: 0, parentOrdinal: null,
        depth: 1, siblingOrdinal: 0, expectedChildOrdinals: [1],
        expectedKind: "action_group", name: "Private root", note: "Private note",
        plannedDate: null, dueDate: null, deferDate: null, flagged: false,
        estimatedMinutes: null, tagIds: ["private-tag"],
      },
      {
        nodeId: "child", parentNodeId: "root", ordinal: 1, parentOrdinal: 0,
        depth: 2, siblingOrdinal: 0, expectedChildOrdinals: [],
        expectedKind: "action", name: "Private child", note: "", plannedDate: null,
        dueDate: null, deferDate: null, flagged: true, estimatedMinutes: 15, tagIds: [],
      },
    ],
  };
}

function request(value = plan()): CreateTaskTreeExecutionRequest {
  return {
    keyHash: "a".repeat(64),
    payloadHash: fingerprintCreateTaskTreePlan(value),
    plan: value,
    expectedProjectId: null,
  };
}

function ledger() {
  return new CreateTaskTreeLedger({
    stateDirectory: directory,
    lockTimeoutMs: 100,
    pollIntervalMs: 5,
    staleLockMs: 50,
    now: () => new Date("2026-07-25T00:00:00.000Z"),
  });
}

class FakeTreeRuntime {
  readonly observations = new Map<string, TreeTaskObservation>();
  readonly primitive = vi.fn(async (
    input: TreeNodePrimitiveRequest,
  ): Promise<TreeNodePrimitiveResult> => {
    const taskId = this.observations.size === 0 ? "task-root" : "task-child";
    const placement = input.placement.kind === "externalInbox"
      ? { inInbox: true, projectId: null, parentId: null }
      : input.placement.kind === "externalProject"
        ? { inInbox: false, projectId: input.placement.projectId, parentId: input.placement.projectId }
        : {
            inInbox: false,
            projectId: input.placement.expectedProjectId,
            parentId: input.placement.parentTaskId,
          };
    this.observations.set(taskId, {
      taskId,
      kind: "action",
      placement,
      fields: {
        name: input.name,
        note: input.note,
        plannedDate: input.plannedDate,
        dueDate: input.dueDate,
        deferDate: input.deferDate,
        flagged: input.flagged,
        estimatedMinutes: input.estimatedMinutes,
      },
      tagIds: [...input.tagIds],
      directChildIds: [],
    });
    if (placement.parentId === "task-root") {
      const root = this.observations.get("task-root")!;
      this.observations.set("task-root", {
        ...root,
        kind: "action_group",
        directChildIds: [...root.directChildIds, taskId],
      });
    }
    return { success: true, taskId, placement, tagIds: [...input.tagIds] };
  });

  readonly unavailable = new Set<string>();

  readonly reader: TreeTaskObservationReader = {
    read: vi.fn(async (taskId: string) => {
      if (this.unavailable.has(taskId)) {
        return { success: false as const, reason: "query_failed" };
      }
      const observation = this.observations.get(taskId);
      return observation === undefined
        ? { success: false as const, reason: "not_found" }
        : { success: true as const, observation: structuredClone(observation) };
    }),
  };
}

function service(
  store: CreateTaskTreeLedger,
  runtime: FakeTreeRuntime,
  checkpoint?: (value: TreeServiceCheckpoint, ordinal?: number) => void | Promise<void>,
) {
  return new CreateTaskTreeService({
    ledger: store,
    primitive: runtime.primitive,
    observationReader: runtime.reader,
    preflight: async () => ({ success: true }),
    now: () => new Date("2026-07-25T00:00:00.000Z"),
    checkpoint,
  });
}

describe("create_task Tree V5 internal TreeService", () => {
  it("holds one shared lock across reservation, both nodes, verification and terminal fsync", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    const lock = vi.spyOn(store, "withGlobalLock");
    const checkpoints: string[] = [];
    const result = await service(store, runtime, async value => {
      await access(join(directory, "mutation.lock"));
      checkpoints.push(value);
    }).execute(request());
    expect(result).toMatchObject({ status: "verified", replayed: false, mayHaveWritten: true });
    expect(runtime.primitive).toHaveBeenCalledTimes(2);
    expect(lock).toHaveBeenCalledTimes(1);
    expect(checkpoints).toContain("after_verified");
    expect((await store.read(request().keyHash))?.state).toBe("verified");
    await expect(access(join(directory, "mutation.lock"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it.each([
    ["after_mutation_dispatched", 0],
    ["after_primitive_return", 0],
  ] as const)("normalizes crash at %s to outcome_unknown and never calls primitive on replay", async (boundary, ordinal) => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    await expect(service(store, runtime, (value, current) => {
      if (value === boundary && current === ordinal) throw new Error("simulated crash");
    }).execute(request())).rejects.toThrow("simulated crash");
    const calls = runtime.primitive.mock.calls.length;
    const replay = await service(store, runtime).execute(request());
    expect(replay).toMatchObject({ status: "outcome_unknown", replayed: true });
    expect(replay.notAttemptedOrdinals).toEqual([1]);
    expect(runtime.primitive).toHaveBeenCalledTimes(calls);
  });

  it("recovers crash after task_created fsync by readback only and becomes partial", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    await expect(service(store, runtime, (value, ordinal) => {
      if (value === "after_task_created" && ordinal === 0) throw new Error("simulated crash");
    }).execute(request())).rejects.toThrow();
    const calls = runtime.primitive.mock.calls.length;
    const replay = await service(store, runtime).execute(request());
    expect(replay).toMatchObject({ status: "partial_success", replayed: true });
    expect(replay.notAttemptedOrdinals).toEqual([1]);
    expect(replay.warnings).toContain("stranded_group_stub");
    expect(runtime.primitive).toHaveBeenCalledTimes(calls);
  });

  it("classifies crash between field_verified and the next node as partial without continuation", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    await expect(service(store, runtime, (value, ordinal) => {
      if (value === "after_field_verified" && ordinal === 0) throw new Error("simulated crash");
    }).execute(request())).rejects.toThrow();
    const calls = runtime.primitive.mock.calls.length;
    const replay = await service(store, runtime).execute(request());
    expect(replay.status).toBe("partial_success");
    expect(runtime.primitive).toHaveBeenCalledTimes(calls);
  });

  it("recovers all-created crash before final verification to verified by reads only", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    await expect(service(store, runtime, value => {
      if (value === "before_final_verification") throw new Error("simulated crash");
    }).execute(request())).rejects.toThrow();
    const calls = runtime.primitive.mock.calls.length;
    const replay = await service(store, runtime).execute(request());
    expect(replay).toMatchObject({ status: "verified", replayed: true });
    expect(runtime.primitive).toHaveBeenCalledTimes(calls);
  });

  it("replays verified after response loss without another mutation", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    await expect(service(store, runtime, value => {
      if (value === "after_verified") throw new Error("response lost");
    }).execute(request())).rejects.toThrow("response lost");
    const calls = runtime.primitive.mock.calls.length;
    const replay = await service(store, runtime).execute(request());
    expect(replay).toMatchObject({ status: "verified", replayed: true });
    expect(runtime.primitive).toHaveBeenCalledTimes(calls);
  });

  it("keeps mid-tree verification_failed with notAttempted and recovers only to partial", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    runtime.unavailable.add("task-root");
    const first = await service(store, runtime).execute(request());
    expect(first).toMatchObject({ status: "verification_failed", replayed: false });
    expect(first.notAttemptedOrdinals).toEqual([1]);
    const calls = runtime.primitive.mock.calls.length;
    runtime.unavailable.clear();
    const replay = await service(store, runtime).execute(request());
    expect(replay.status).toBe("partial_success");
    expect(runtime.primitive).toHaveBeenCalledTimes(calls);
  });

  it("aborts before first dispatch with zero-write semantics", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    const controller = new AbortController();
    controller.abort();
    const result = await service(store, runtime).execute({ ...request(), signal: controller.signal });
    expect(result).toMatchObject({
      status: "aborted_prewrite",
      mayHaveWritten: false,
      retrySafe: false,
    });
    expect(runtime.primitive).not.toHaveBeenCalled();
    expect((await store.read(request().keyHash))?.state).toBe("reserved");
  });

  it("normalizes abort after batch writing but before first dispatch as durable zero-write", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    const controller = new AbortController();
    const result = await service(store, runtime, value => {
      if (value === "after_batch_writing") controller.abort();
    }).execute({ ...request(), signal: controller.signal });
    expect(result).toMatchObject({ status: "aborted_prewrite", mayHaveWritten: false });
    expect(runtime.primitive).not.toHaveBeenCalled();
    expect((await store.read(request().keyHash))?.state).toBe("terminal_prewrite_error");
  });

  it("finishes current primitive and readback checkpoints after abort, then stops before next node", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    const controller = new AbortController();
    runtime.primitive.mockImplementationOnce(async input => {
      const result = await new FakeTreeRuntime().primitive(input);
      runtime.observations.set("task-root", {
        taskId: "task-root", kind: "action",
        placement: { inInbox: true, projectId: null, parentId: null },
        fields: {
          name: input.name, note: input.note, plannedDate: input.plannedDate,
          dueDate: input.dueDate, deferDate: input.deferDate, flagged: input.flagged,
          estimatedMinutes: input.estimatedMinutes,
        },
        tagIds: [...input.tagIds], directChildIds: [],
      });
      controller.abort();
      return result;
    });
    const result = await service(store, runtime).execute({ ...request(), signal: controller.signal });
    expect(result).toMatchObject({ status: "partial_success", mayHaveWritten: true });
    expect(result.notAttemptedOrdinals).toEqual([1]);
    expect(runtime.primitive).toHaveBeenCalledTimes(1);
    expect((await store.read(request().keyHash))?.nodes[0].state).toBe("field_verified");
  });

  it("reports a stranded group stub when the first child has deterministic prewrite failure", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    runtime.primitive.mockImplementationOnce(runtime.primitive.getMockImplementation()!);
    runtime.primitive.mockImplementationOnce(async () => ({
      success: false,
      phase: "prewrite",
      errorCategory: "destination_not_found",
      reason: "not_found",
    }));
    const result = await service(store, runtime).execute(request());
    expect(result).toMatchObject({ status: "partial_success", failedOrdinal: 1 });
    expect(result.warnings).toContain("stranded_group_stub");
  });

  it("re-enters mutation only for an allowlisted zero-write prewrite result", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    runtime.primitive.mockImplementationOnce(async () => ({
      success: false,
      phase: "prewrite",
      errorCategory: "destination_validation_failed",
      reason: "query_failed",
    }));
    const first = await service(store, runtime).execute(request());
    expect(first).toMatchObject({
      status: "retryable_validation_error",
      mayHaveWritten: false,
      retrySafe: true,
    });
    const second = await service(store, runtime).execute(request());
    expect(second.status).toBe("verified");
    expect(runtime.primitive).toHaveBeenCalledTimes(3);
  });

  it("keeps final verifier unavailability read-only and later recovers the complete plan", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    let childReads = 0;
    vi.mocked(runtime.reader.read).mockImplementation(async taskId => {
      if (taskId === "task-child" && ++childReads === 3) {
        return { success: false, reason: "query_failed" };
      }
      const observation = runtime.observations.get(taskId);
      return observation === undefined
        ? { success: false, reason: "not_found" }
        : { success: true, observation: structuredClone(observation) };
    });
    const first = await service(store, runtime).execute(request());
    expect(first.status).toBe("verification_failed");
    const calls = runtime.primitive.mock.calls.length;
    vi.mocked(runtime.reader.read).mockImplementation(async taskId => {
      const observation = runtime.observations.get(taskId);
      return observation === undefined
        ? { success: false, reason: "not_found" }
        : { success: true, observation: structuredClone(observation) };
    });
    const replay = await service(store, runtime).execute(request());
    expect(replay).toMatchObject({ status: "verified", replayed: true });
    expect(runtime.primitive).toHaveBeenCalledTimes(calls);
  });

  it("normalizes primitive throw to outcome_unknown and checkpoints the remainder", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    runtime.primitive.mockRejectedValueOnce(new Error("timeout"));
    const result = await service(store, runtime).execute(request());
    expect(result).toMatchObject({ status: "outcome_unknown", failedOrdinal: 0 });
    expect(result.notAttemptedOrdinals).toEqual([1]);
  });

  it("returns only ordinal/state/Task ID evidence and no private content or destination identity", async () => {
    const store = ledger();
    const runtime = new FakeTreeRuntime();
    const result = await service(store, runtime).execute(request());
    const serialized = JSON.stringify(result);
    for (const secret of ["Private root", "Private child", "Private note", "private-tag"]) {
      expect(serialized).not.toContain(secret);
    }
  });
});
