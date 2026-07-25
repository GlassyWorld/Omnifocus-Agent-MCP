import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, statSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { CreateTaskOperationError } from "../../domain/taskCreation/createTaskErrors.js";
import {
  type CreateTaskCanaryAuditRecord,
  type CreateTaskHandlerService,
  type CreateTaskTreeHandlerService,
  handler,
  inputSchema,
  schema,
  _testExports,
} from "./createTask.js";

const key = "123e4567-e89b-42d3-a456-426614174000";
const inboxInput = { name: "Task", destination: { kind: "inbox" as const }, idempotencyKey: key };
const enabledEnv = { OMNIFOCUS_CREATE_TASK_ENABLED: "true" };
const projectEnabledEnv = {
  ...enabledEnv,
  OMNIFOCUS_CREATE_TASK_PROJECT_ENABLED: "true",
};
const taggedEnabledEnv = {
  ...enabledEnv,
  OMNIFOCUS_CREATE_TASK_TAGS_ENABLED: "true",
};
const taggedProjectEnabledEnv = {
  ...projectEnabledEnv,
  OMNIFOCUS_CREATE_TASK_TAGS_ENABLED: "true",
};
const parentEnabledEnv = {
  ...enabledEnv,
  OMNIFOCUS_CREATE_TASK_PARENT_ENABLED: "true",
};
const taggedParentEnabledEnv = {
  ...parentEnabledEnv,
  OMNIFOCUS_CREATE_TASK_TAGS_ENABLED: "true",
};
const parentInput = {
  name: "Task",
  destination: { kind: "parentTask" as const, parentTaskId: "parent-1" },
  idempotencyKey: key,
};
const success = {
  success: true as const,
  created: {
    id: "task-1",
    name: "Task",
    note: "",
    location: { kind: "inbox" as const },
    plannedDate: null,
    dueDate: null,
    deferDate: null,
    flagged: false,
    estimatedMinutes: null,
  },
  idempotency: { key, replayed: false, replayUntil: "2026-07-14T00:00:00.000Z" },
  warnings: [],
};
const taggedSuccess = {
  ...success,
  created: { ...success.created, tagIds: ["tag-a"] },
};
const parentSuccess = {
  ...success,
  created: {
    ...success.created,
    location: {
      kind: "parentTask" as const,
      parentTaskId: "parent-1",
      parentTaskName: "Parent",
      projectId: "project-1",
      projectName: "Project",
    },
  },
};
const taggedParentSuccess = {
  ...parentSuccess,
  created: { ...parentSuccess.created, tagIds: ["tag-a"] },
};

const treeInput = {
  ...inboxInput,
  name: "Tree root",
  tree: {
    rootNodeId: "root",
    nodes: [
      { nodeId: "child-a", parentNodeId: "root", name: "Child A" },
      { nodeId: "child-b", parentNodeId: "root", name: "Child B" },
    ],
  },
};
const treeEnabledEnv = {
  OMNIFOCUS_CREATE_TASK_ENABLED: "true",
  OMNIFOCUS_CREATE_TASK_TREE_ENABLED: "true",
};

function createdTreeTask(id: string, name: string, kind: "action" | "action_group") {
  return {
    id,
    name,
    note: "",
    location: { kind: "inbox" as const },
    plannedDate: null,
    dueDate: null,
    deferDate: null,
    flagged: false,
    estimatedMinutes: null,
    kind,
  };
}

function verifiedTreeService(replayed = false): CreateTaskTreeHandlerService {
  return {
    execute: vi.fn(async request => ({
      status: "verified" as const,
      payloadHash: request.payloadHash,
      replayed,
      reportComplete: true,
      mayHaveWritten: true,
      retrySafe: false as const,
      replayUntil: "2026-07-26T00:00:00.000Z",
      nodes: request.plan.nodes.map(node => ({
        ordinal: node.ordinal,
        state: node.expectedKind === "action" ? "field_verified" as const : "structure_verified" as const,
        taskId: `task-${node.ordinal}`,
      })),
      notAttemptedOrdinals: [],
      tasks: request.plan.nodes.map(node => ({
        ordinal: node.ordinal,
        task: createdTreeTask(`task-${node.ordinal}`, node.name, node.expectedKind),
      })),
      warnings: [],
    })),
  };
}

function extra(requestId: string | number = 1) {
  return { requestId } as Parameters<typeof handler>[1];
}

describe("create_task handler", () => {
  it("publishes the strict V4 root plus an optional strict bounded Tree", () => {
    expect(Object.keys(schema.shape).sort()).toEqual([
      "deferDate",
      "destination",
      "dueDate",
      "estimatedMinutes",
      "flagged",
      "idempotencyKey",
      "name",
      "note",
      "plannedDate",
      "tagIds",
      "tree",
    ]);
    expect(schema.safeParse(inboxInput).success).toBe(true);
    expect(schema.safeParse({ name: "Task", idempotencyKey: key }).success).toBe(false);
    expect(schema.safeParse({
      name: "Task",
      destination: { kind: "project", projectId: "project-1" },
      idempotencyKey: key,
    }).success).toBe(true);
    expect(schema.safeParse({ ...inboxInput, tagIds: ["tag-a"] }).success).toBe(true);
    expect(schema.safeParse({ ...inboxInput, tagIds: [] }).success).toBe(false);
    expect(schema.safeParse({
      ...inboxInput,
      tagIds: ["1", "2", "3", "4", "5", "6"],
    }).success).toBe(false);
    expect(inputSchema.safeParse({ name: "Task", destination: { kind: "inbox" } }).success).toBe(false);
    expect(schema.safeParse({
      ...parentInput,
      destination: { ...parentInput.destination, projectId: "project-1" },
    }).success).toBe(false);
    expect(schema.safeParse(parentInput).success).toBe(true);
    expect(schema.safeParse(treeInput).success).toBe(true);
    expect(schema.safeParse({
      ...treeInput,
      tree: { ...treeInput.tree, extra: true },
    }).success).toBe(false);
    expect(schema.safeParse({
      ...treeInput,
      tree: {
        ...treeInput.tree,
        nodes: treeInput.tree.nodes.map(node => ({ ...node, destination: { kind: "inbox" } })),
      },
    }).success).toBe(false);
    expect(schema.safeParse({
      ...treeInput,
      tree: {
        rootNodeId: "root",
        nodes: Array.from({ length: 5 }, (_, index) => ({
          nodeId: `child-${index}`,
          parentNodeId: "root",
          name: `Child ${index}`,
        })),
      },
    }).success).toBe(false);
  });

  it("fails closed at the Tree gate before any Tree dependency", async () => {
    const lock = vi.fn();
    const ledger = vi.fn();
    const facts = vi.fn();
    const observation = vi.fn();
    const jxa = vi.fn();
    const treeService: CreateTaskTreeHandlerService = {
      execute: vi.fn(async () => {
        lock(); ledger(); facts(); observation(); jxa();
        throw new Error("unreachable");
      }),
    };
    const records: CreateTaskCanaryAuditRecord[] = [];
    const result = await handler(
      treeInput,
      extra("private-tree-request"),
      undefined,
      enabledEnv,
      record => records.push(record),
      treeService,
    );
    expect(JSON.parse(result.content[0].text).error).toEqual(expect.objectContaining({
      code: "write_disabled",
      reason: "tree_creation_disabled",
      mayHaveWritten: false,
      retrySafe: false,
    }));
    expect(treeService.execute).not.toHaveBeenCalled();
    for (const dependency of [lock, ledger, facts, observation, jxa]) {
      expect(dependency).not.toHaveBeenCalled();
    }
    expect(records[0]).toMatchObject({
      branch: "tree",
      resultCode: "write_disabled.tree_creation_disabled",
    });
    expect(JSON.stringify(records)).not.toContain("root");
    expect(JSON.stringify(records)).not.toContain("child-a");
  });

  it("routes a Tree success and maps frozen ordinals to public nodeId order", async () => {
    for (const replayed of [false, true]) {
      const treeService = verifiedTreeService(replayed);
      const result = await handler(
        treeInput,
        extra(),
        undefined,
        treeEnabledEnv,
        vi.fn(),
        treeService,
      );
      expect(result).not.toHaveProperty("isError");
      expect(result.structuredContent.createdTree.nodes.map((node: any) => node.nodeId))
        .toEqual(["root", "child-a", "child-b"]);
      expect(result.structuredContent.createdTree.nodes.map((node: any) => node.task.kind))
        .toEqual(["action_group", "action", "action"]);
      expect(result.structuredContent.idempotency.replayed).toBe(replayed);
      expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
      expect(treeService.execute).toHaveBeenCalledTimes(1);
    }
  });

  it.each([
    ["partial_success", "partial_success", true],
    ["verification_failed", "verification_failed", false],
    ["outcome_unknown", "outcome_unknown", false],
  ] as const)("maps %s with fingerprint-proven public node IDs", async (status, code, reportComplete) => {
    const treeService: CreateTaskTreeHandlerService = {
      execute: vi.fn(async request => ({
        status,
        payloadHash: request.payloadHash,
        replayed: false,
        reportComplete,
        mayHaveWritten: true,
        retrySafe: false as const,
        reason: status === "verification_failed" ? "readback_unavailable" : undefined,
        failureScope: status === "partial_success" ? "parent_structure" as const : "node" as const,
        failedOrdinal: 1,
        nodes: [{ ordinal: 0, state: "structure_verified" as const, taskId: "task-0" }],
        notAttemptedOrdinals: [2],
      })),
    };
    const result = await handler(treeInput, extra(), undefined, treeEnabledEnv, vi.fn(), treeService);
    const error = JSON.parse(result.content[0].text).error;
    expect(result.isError).toBe(true);
    expect(error).toMatchObject({
      code,
      failedNodeId: "child-a",
      knownNodes: [{ nodeId: "root", taskId: "task-0" }],
      notAttemptedNodeIds: ["child-b"],
      mayHaveWritten: true,
      retrySafe: false,
    });
  });

  it("does not expose current request nodeId when the service evidence fingerprint differs", async () => {
    const treeService: CreateTaskTreeHandlerService = {
      execute: vi.fn(async () => ({
        status: "partial_success",
        payloadHash: "different-fingerprint",
        replayed: true,
        reportComplete: true,
        mayHaveWritten: true,
        retrySafe: false,
        nodes: [{ ordinal: 0, state: "task_created", taskId: "task-private" }],
        notAttemptedOrdinals: [1, 2],
      })),
    };
    const result = await handler(treeInput, extra(), undefined, treeEnabledEnv, vi.fn(), treeService);
    const serialized = result.content[0].text;
    expect(JSON.parse(serialized).error.code).toBe("internal_error");
    expect(serialized).not.toContain("root");
    expect(serialized).not.toContain("child-a");
    expect(serialized).not.toContain("task-private");
  });

  it.each([
    ["ledger_invariant_failed", "namespace_collision", true],
    ["idempotency_conflict", undefined, true],
  ] as const)("keeps Tree %s errors identity-free", async (code, reason, mayHaveWritten) => {
    const treeService: CreateTaskTreeHandlerService = {
      execute: vi.fn(async () => {
        throw new CreateTaskOperationError({
          code,
          reason,
          message: "root child-a private-task private-tag private-destination private-key",
          mayHaveWritten,
          retrySafe: false,
          taskId: "private-task-id",
          idempotencyKey: "private-key",
        });
      }),
    };
    const records: CreateTaskCanaryAuditRecord[] = [];
    const result = await handler(
      treeInput, extra(), undefined, treeEnabledEnv,
      record => records.push(record), treeService,
    );
    const serialized = result.content[0].text;
    expect(JSON.parse(serialized).error).toMatchObject({ code, mayHaveWritten, retrySafe: false });
    for (const privateValue of [
      "root", "child-a", "private-task", "private-tag", "private-destination", "private-key",
    ]) {
      expect(serialized).not.toContain(privateValue);
      expect(JSON.stringify(records)).not.toContain(privateValue);
    }
    expect(records[0]).toMatchObject({
      branch: "tree",
      resultCode: reason === undefined ? code : `${code}.${reason}`,
    });
  });

  it("does not invent failedNodeId for aggregate partial failure", async () => {
    const treeService: CreateTaskTreeHandlerService = {
      execute: vi.fn(async request => ({
        status: "partial_success",
        payloadHash: request.payloadHash,
        replayed: false,
        reportComplete: true,
        mayHaveWritten: true,
        retrySafe: false,
        failureScope: "tree",
        nodes: [{ ordinal: 0, state: "structure_verified", taskId: "task-0" }],
        notAttemptedOrdinals: [1, 2],
      })),
    };
    const result = await handler(treeInput, extra(), undefined, treeEnabledEnv, vi.fn(), treeService);
    const error = JSON.parse(result.content[0].text).error;
    expect(error.failureScope).toBe("tree");
    expect(error).not.toHaveProperty("failedNodeId");
  });

  it("returns only ordinal/status evidence after the replay window expires", async () => {
    const treeService: CreateTaskTreeHandlerService = {
      execute: vi.fn(async request => ({
        status: "replay_window_expired",
        payloadHash: request.payloadHash,
        replayed: true,
        reportComplete: false,
        mayHaveWritten: true,
        retrySafe: false,
        nodes: [{ ordinal: 0, state: "structure_verified" }],
        notAttemptedOrdinals: [1, 2],
      })),
    };
    const result = await handler(treeInput, extra(), undefined, treeEnabledEnv, vi.fn(), treeService);
    const serialized = result.content[0].text;
    expect(JSON.parse(serialized).error).toMatchObject({
      code: "duplicate_request",
      reason: "replay_window_expired",
      knownOrdinals: [{ ordinal: 0, state: "structure_verified" }],
      notAttemptedOrdinals: [1, 2],
    });
    expect(serialized).not.toContain("child-a");
    expect(serialized).not.toContain("root");
  });

  it("applies destination and any-node Tag gates before Tree service", async () => {
    const treeService = verifiedTreeService();
    const projectResult = await handler(
      { ...treeInput, destination: { kind: "project", projectId: "project-private" } },
      extra(), undefined, treeEnabledEnv, vi.fn(), treeService,
    );
    expect(JSON.parse(projectResult.content[0].text).error.reason).toBe("project_placement_disabled");
    const tagResult = await handler(
      {
        ...treeInput,
        tree: {
          ...treeInput.tree,
          nodes: [{ ...treeInput.tree.nodes[0], tagIds: ["tag-private"] }],
        },
      },
      extra(), undefined, treeEnabledEnv, vi.fn(), treeService,
    );
    expect(JSON.parse(tagResult.content[0].text).error.reason).toBe("tag_assignment_disabled");
    expect(treeService.execute).not.toHaveBeenCalled();
  });

  it("publishes Parent fail-closed before service with a reason-qualified audit", async () => {
    const factsReader = vi.fn();
    const ledger = vi.fn();
    const lock = vi.fn();
    const executor = vi.fn();
    const readback = vi.fn();
    const service: CreateTaskHandlerService = {
      execute: vi.fn(async () => {
        factsReader();
        ledger();
        lock();
        executor();
        readback();
        return parentSuccess;
      }),
    };
    const records: CreateTaskCanaryAuditRecord[] = [];
    const result = await handler(
      parentInput,
      extra("private-request"),
      service,
      enabledEnv,
      record => records.push(record),
    );
    expect(JSON.parse(result.content[0].text).error).toMatchObject({
      code: "write_disabled",
      reason: "parent_placement_disabled",
      mayHaveWritten: false,
      retrySafe: false,
    });
    expect(service.execute).not.toHaveBeenCalled();
    expect(factsReader).not.toHaveBeenCalled();
    expect(ledger).not.toHaveBeenCalled();
    expect(lock).not.toHaveBeenCalled();
    expect(executor).not.toHaveBeenCalled();
    expect(readback).not.toHaveBeenCalled();
    expect(records[0].resultCode).toBe("write_disabled.parent_placement_disabled");
    expect(JSON.stringify(records)).not.toContain("parent-1");
    expect(JSON.stringify(records)).not.toContain("private-request");
  });

  it("runs the strict object parser and rejects extra fields before service", async () => {
    const service = { execute: vi.fn() };
    const result = await handler({ ...inboxInput, tags: [] } as any, extra(), service);
    expect(JSON.parse(result.content[0].text).error.code).toBe("invalid_arguments");
    expect(service.execute).not.toHaveBeenCalled();
  });

  it("returns identical structured and JSON success for Inbox V2", async () => {
    const service: CreateTaskHandlerService = { execute: vi.fn().mockResolvedValue(success) };
    const result = await handler(inboxInput, extra(), service, enabledEnv, vi.fn());
    expect(result).not.toHaveProperty("isError");
    expect(result.structuredContent).not.toHaveProperty("createdTree");
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
    expect(service.execute).toHaveBeenCalledWith(inboxInput, key);
  });

  it("audits namespace collision with only the stable privacy-safe invariant result code", async () => {
    const privateInput = {
      ...inboxInput,
      name: "Private collision payload",
      idempotencyKey: "223e4567-e89b-42d3-a456-426614174999",
    };
    const service: CreateTaskHandlerService = {
      execute: vi.fn().mockRejectedValue(new CreateTaskOperationError({
        code: "ledger_invariant_failed",
        message: "private-root private-child private-key destination-private",
        reason: "namespace_collision",
        mayHaveWritten: true,
        retrySafe: false,
      })),
    };
    const records: CreateTaskCanaryAuditRecord[] = [];
    const result = await handler(
      privateInput,
      extra("private-request-id"),
      service,
      enabledEnv,
      record => records.push(record),
    );
    expect(JSON.parse(result.content[0].text).error).toEqual({
      code: "ledger_invariant_failed",
      message: "The create_task Ledger invariant could not be proven safely.",
      reason: "namespace_collision",
      mayHaveWritten: true,
      retrySafe: false,
    });
    expect(records).toHaveLength(1);
    expect(records[0].resultCode).toBe("ledger_invariant_failed.namespace_collision");
    expect(JSON.stringify(records)).not.toContain("Private collision payload");
    expect(JSON.stringify(records)).not.toContain(privateInput.idempotencyKey);
    expect(JSON.stringify(records)).not.toContain("private-request-id");
    expect(result.content[0].text).not.toContain("private-root");
    expect(result.content[0].text).not.toContain("private-child");
    expect(result.content[0].text).not.toContain("destination-private");
  });

  it("rejects duplicate tagged intent before gates or service", async () => {
    const service = { execute: vi.fn() };
    const result = await handler(
      { ...inboxInput, tagIds: ["tag-a", "tag-a"] },
      extra(),
      service,
      taggedEnabledEnv,
      vi.fn(),
    );
    expect(JSON.parse(result.content[0].text).error.code).toBe("invalid_arguments");
    expect(service.execute).not.toHaveBeenCalled();
  });

  it("keeps every tagged dependency unreachable when the Tag flag is false", async () => {
    const resolver = vi.fn();
    const ledger = vi.fn();
    const lock = vi.fn();
    const executor = vi.fn();
    const readback = vi.fn();
    const service: CreateTaskHandlerService = {
      execute: vi.fn(async () => {
        resolver();
        ledger();
        lock();
        executor();
        readback();
        return taggedSuccess;
      }),
    };
    const records: CreateTaskCanaryAuditRecord[] = [];
    const result = await handler(
      { ...inboxInput, tagIds: ["private-tag-id"] },
      extra("private-request"),
      service,
      enabledEnv,
      record => records.push(record),
    );

    expect(JSON.parse(result.content[0].text).error).toMatchObject({
      code: "write_disabled",
      reason: "tag_assignment_disabled",
      mayHaveWritten: false,
      retrySafe: false,
    });
    expect(service.execute).not.toHaveBeenCalled();
    expect(resolver).not.toHaveBeenCalled();
    expect(ledger).not.toHaveBeenCalled();
    expect(lock).not.toHaveBeenCalled();
    expect(executor).not.toHaveBeenCalled();
    expect(readback).not.toHaveBeenCalled();
    expect(records[0].resultCode).toBe("write_disabled.tag_assignment_disabled");
    expect(JSON.stringify(records)).not.toContain("private-tag-id");
    expect(JSON.stringify(records)).not.toContain("private-request");
  });

  it("preserves global then Project then Tag gate order", async () => {
    const taggedProjectInput = {
      name: "Task",
      destination: { kind: "project" as const, projectId: "project-1" },
      idempotencyKey: key,
      tagIds: ["tag-a"],
    };
    const service = { execute: vi.fn() };

    const global = await handler(taggedProjectInput, extra(), service, {}, vi.fn());
    expect(JSON.parse(global.content[0].text).error).not.toHaveProperty("reason");

    const project = await handler(taggedProjectInput, extra(), service, enabledEnv, vi.fn());
    expect(JSON.parse(project.content[0].text).error.reason).toBe("project_placement_disabled");

    const tag = await handler(taggedProjectInput, extra(), service, projectEnabledEnv, vi.fn());
    expect(JSON.parse(tag.content[0].text).error.reason).toBe("tag_assignment_disabled");
    expect(service.execute).not.toHaveBeenCalled();
  });

  it("preserves global then Parent then Tag gate order", async () => {
    const taggedParentInput = { ...parentInput, tagIds: ["tag-a"] };
    const service = { execute: vi.fn() };

    const global = await handler(taggedParentInput, extra(), service, {}, vi.fn());
    expect(JSON.parse(global.content[0].text).error).not.toHaveProperty("reason");

    const parent = await handler(taggedParentInput, extra(), service, enabledEnv, vi.fn());
    expect(JSON.parse(parent.content[0].text).error.reason).toBe("parent_placement_disabled");

    const tag = await handler(taggedParentInput, extra(), service, parentEnabledEnv, vi.fn());
    expect(JSON.parse(tag.content[0].text).error.reason).toBe("tag_assignment_disabled");
    expect(service.execute).not.toHaveBeenCalled();
  });

  it("dispatches Parent without requiring the Project flag", async () => {
    const service: CreateTaskHandlerService = {
      execute: vi.fn().mockResolvedValue(parentSuccess),
    };
    const result = await handler(parentInput, extra(), service, parentEnabledEnv, vi.fn());
    expect(result.structuredContent?.created.location).toMatchObject({
      kind: "parentTask",
      parentTaskId: "parent-1",
    });
    expect(service.execute).toHaveBeenCalledWith(parentInput, key);
  });

  it("dispatches tagged Parent only when Parent and Tag flags are true", async () => {
    const taggedInput = { ...parentInput, tagIds: ["tag-a"] };
    const service: CreateTaskHandlerService = {
      execute: vi.fn().mockResolvedValue(taggedParentSuccess),
    };
    const result = await handler(
      taggedInput,
      extra(),
      service,
      taggedParentEnabledEnv,
      vi.fn(),
    );
    expect(result.structuredContent?.created.tagIds).toEqual(["tag-a"]);
    expect(service.execute).toHaveBeenCalledWith(taggedInput, key);
  });

  it("dispatches tagged Inbox/Project only when all applicable flags are exactly true", async () => {
    const service: CreateTaskHandlerService = {
      execute: vi.fn().mockResolvedValue(taggedSuccess),
    };
    const inboxResult = await handler(
      { ...inboxInput, tagIds: ["tag-a"] },
      extra(),
      service,
      taggedEnabledEnv,
      vi.fn(),
    );
    expect(JSON.parse(inboxResult.content[0].text)).toEqual(inboxResult.structuredContent);
    expect(inboxResult.structuredContent?.created.tagIds).toEqual(["tag-a"]);

    const projectSuccess = {
      ...taggedSuccess,
      created: {
        ...taggedSuccess.created,
        location: {
          kind: "project" as const,
          projectId: "project-1",
          projectName: "Project",
        },
      },
    };
    service.execute = vi.fn().mockResolvedValue(projectSuccess);
    const projectResult = await handler({
      name: "Task",
      destination: { kind: "project", projectId: "project-1" },
      idempotencyKey: key,
      tagIds: ["tag-a"],
    }, extra(), service, taggedProjectEnabledEnv, vi.fn());
    expect(projectResult.structuredContent?.created.tagIds).toEqual(["tag-a"]);
  });

  it("uses branch-specific success parsers", async () => {
    const noTagWithIds = {
      ...success,
      created: { ...success.created, tagIds: ["unexpected"] },
    };
    const noTagResult = await handler(
      inboxInput,
      extra(),
      { execute: vi.fn().mockResolvedValue(noTagWithIds) },
      enabledEnv,
      vi.fn(),
    );
    expect(JSON.parse(noTagResult.content[0].text).error.code).toBe("internal_error");

    const taggedWithoutIds = await handler(
      { ...inboxInput, tagIds: ["tag-a"] },
      extra(),
      { execute: vi.fn().mockResolvedValue(success) },
      taggedEnabledEnv,
      vi.fn(),
    );
    expect(JSON.parse(taggedWithoutIds.content[0].text).error.code).toBe("internal_error");

    const parentNoTagWithIds = await handler(
      parentInput,
      extra(),
      { execute: vi.fn().mockResolvedValue(taggedParentSuccess) },
      parentEnabledEnv,
      vi.fn(),
    );
    expect(JSON.parse(parentNoTagWithIds.content[0].text).error.code).toBe("internal_error");

    const taggedParentWithoutIds = await handler(
      { ...parentInput, tagIds: ["tag-a"] },
      extra(),
      { execute: vi.fn().mockResolvedValue(parentSuccess) },
      taggedParentEnabledEnv,
      vi.fn(),
    );
    expect(JSON.parse(taggedParentWithoutIds.content[0].text).error.code).toBe("internal_error");
  });

  it("keeps Project resolver, Ledger, lock, and executor unreachable when its flag is false", async () => {
    const resolver = vi.fn();
    const ledger = vi.fn();
    const lock = vi.fn();
    const executor = vi.fn();
    const service: CreateTaskHandlerService = {
      execute: vi.fn(async () => {
        resolver();
        ledger();
        lock();
        executor();
        return success;
      }),
    };
    const records: CreateTaskCanaryAuditRecord[] = [];
    const result = await handler({
      name: "Task",
      destination: { kind: "project", projectId: "project-1" },
      idempotencyKey: key,
    }, extra(), service, enabledEnv, record => records.push(record));

    expect(JSON.parse(result.content[0].text).error).toMatchObject({
      code: "write_disabled",
      reason: "project_placement_disabled",
      mayHaveWritten: false,
    });
    expect(service.execute).not.toHaveBeenCalled();
    expect(resolver).not.toHaveBeenCalled();
    expect(ledger).not.toHaveBeenCalled();
    expect(lock).not.toHaveBeenCalled();
    expect(executor).not.toHaveBeenCalled();
    expect(records[0].resultCode).toBe("write_disabled");
  });

  it("allows Inbox V2 while the Project-specific flag remains false", async () => {
    const service: CreateTaskHandlerService = { execute: vi.fn().mockResolvedValue(success) };
    const result = await handler(inboxInput, extra(), service, enabledEnv, vi.fn());
    expect(result).not.toHaveProperty("isError");
    expect(service.execute).toHaveBeenCalledTimes(1);
  });

  it("allows Project dispatch only when both flags are exactly true", async () => {
    const service: CreateTaskHandlerService = { execute: vi.fn().mockResolvedValue(success) };
    await handler({
      name: "Task",
      destination: { kind: "project", projectId: "project-1" },
      idempotencyKey: key,
    }, extra(), service, projectEnabledEnv, vi.fn());
    expect(service.execute).toHaveBeenCalledTimes(1);
  });

  it("returns stable errors and emits a reason-qualified privacy-safe result code", async () => {
    const records: CreateTaskCanaryAuditRecord[] = [];
    const service: CreateTaskHandlerService = {
      execute: vi.fn().mockRejectedValue(new CreateTaskOperationError({
        code: "project_validation_failed",
        message: "Temporary read failure.",
        mayHaveWritten: false,
        retrySafe: true,
        reason: "query_failed",
      })),
    };
    const result = await handler({
      name: "Task",
      destination: { kind: "project", projectId: "project-1" },
      idempotencyKey: key,
    }, extra(), service, projectEnabledEnv, record => records.push(record));
    expect(JSON.parse(result.content[0].text).error).toMatchObject({
      code: "project_validation_failed",
      reason: "query_failed",
      retrySafe: true,
    });
    expect(records[0].resultCode).toBe("project_validation_failed.query_failed");
  });

  it("uses request metadata only behind the explicit stability gate", () => {
    expect(_testExports.resolveEffectiveKey(undefined, extra("request-1"), {})).toBeNull();
    expect(_testExports.resolveEffectiveKey(undefined, extra("request-1"), {
      OMNIFOCUS_MCP_STABLE_REQUEST_ID: "true",
    })).toBe("mcp:request-1");
    expect(_testExports.resolveEffectiveKey(key, extra("request-1"), {})).toBe(key);
  });

  it("logs only the six privacy-safe Canary audit fields", async () => {
    const records: CreateTaskCanaryAuditRecord[] = [];
    const service: CreateTaskHandlerService = { execute: vi.fn().mockResolvedValue(success) };
    await handler(
      { ...inboxInput, name: "private task", note: "private note" },
      extra("request-private"),
      service,
      enabledEnv,
      record => records.push(record),
    );
    expect(Object.keys(records[0]).sort()).toEqual([
      "argsIdempotencyKeyHash",
      "correlationId",
      "effectiveKeyHash",
      "elapsedMs",
      "requestMetadataHash",
      "resultCode",
    ]);
    const serialized = JSON.stringify(records);
    expect(serialized).not.toContain("private task");
    expect(serialized).not.toContain("private note");
    expect(serialized).not.toContain("request-private");
    expect(serialized).not.toContain(key);
  });

  it("persists only the audit allowlist in a mode-0600 JSONL file", () => {
    const directory = mkdtempSync(join(tmpdir(), "create-task-canary-audit-"));
    const filePath = join(directory, "nested", "audit.jsonl");
    const sink = _testExports.createFileCanaryAuditSink(filePath);
    const record: CreateTaskCanaryAuditRecord = {
      correlationId: "ct-0123456789ab",
      requestMetadataHash: "1".repeat(64),
      argsIdempotencyKeyHash: "2".repeat(64),
      effectiveKeyHash: "3".repeat(64),
      resultCode: "write_disabled",
      elapsedMs: 1,
    };
    sink(record);
    expect(JSON.parse(readFileSync(filePath, "utf8").trim())).toEqual(record);
    expect(statSync(filePath).mode & 0o777).toBe(0o600);
    expect(statSync(join(directory, "nested")).mode & 0o777).toBe(0o700);
  });

  it.each([undefined, "", "false", "TRUE", "1"])(
    "returns global write_disabled before service for %s",
    async value => {
      const service = { execute: vi.fn() };
      const records: CreateTaskCanaryAuditRecord[] = [];
      const result = await handler(
        { ...inboxInput, name: "private task", note: "private note" },
        extra("request-private"),
        service,
        { OMNIFOCUS_CREATE_TASK_ENABLED: value },
        record => records.push(record),
      );
      expect(service.execute).not.toHaveBeenCalled();
      expect(records[0].resultCode).toBe("write_disabled");
      expect(JSON.parse(result.content[0].text).error).toMatchObject({
        code: "write_disabled",
        mayHaveWritten: false,
      });
    },
  );
});
