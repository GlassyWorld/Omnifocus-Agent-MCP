import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectView } from "../project/projectTypes.js";
import type { TaskView } from "../task/taskTypes.js";
import type { CreatedProjectVerificationReadResult } from "../../tools/primitives/readCreatedProjectForVerification.js";
import type { CreatedTaskVerificationReadResult } from "../../tools/primitives/readCreatedTaskForVerification.js";
import { hashProjectSkeletonIdempotencyKey } from "./createProjectSkeletonCanonicalizer.js";
import { ProjectSkeletonLedger } from "./createProjectSkeletonLedger.js";
import {
  ProjectSkeletonService,
  type ProjectSkeletonServiceDependencies,
  _testExports,
} from "./createProjectSkeletonService.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

const input = {
  name: "Project",
  destination: { kind: "folder" as const, folderId: "folder-1" },
  projectType: "parallel" as const,
  groups: [{ name: "Plan", starterAction: { name: "Start" } }],
  idempotencyKey: "11111111-1111-4111-8111-111111111111",
};

type Model = {
  projectName: string;
  projectType: "parallel" | "sequential";
  groupName: string;
  starterName: string;
  projectExists: boolean;
  groupExists: boolean;
  starterExists: boolean;
  extraAction: boolean;
};

async function harness(options: { starterFailsOnce?: boolean; starterThrows?: boolean } = {}) {
  const root = await mkdtemp(join(tmpdir(), "skeleton-service-test-"));
  roots.push(root);
  const ledger = new ProjectSkeletonLedger({ stateDirectory: root });
  const events: string[] = [];
  let insideLock = false;
  let starterAttempts = 0;
  const model: Model = {
    projectName: "Project", projectType: "parallel", groupName: "Plan", starterName: "Start",
    projectExists: false, groupExists: false, starterExists: false, extraAction: false,
  };

  const createProject = vi.fn(async (request: { projectType: "parallel" | "sequential" }) => {
    events.push("create_project");
    model.projectExists = true;
    model.projectType = request.projectType;
    return {
      success: true as const,
      project: { id: "project-1", name: "Project", folderId: "folder-1", projectType: model.projectType, status: "active" as const },
    };
  });
  const createGroup = vi.fn(async () => {
    events.push("create_group_candidate");
    model.groupExists = true;
    return { success: true as const, taskId: "group-1", projectId: "project-1" };
  });
  const createStarter = vi.fn(async () => {
    events.push("create_starter");
    starterAttempts += 1;
    if (options.starterThrows) throw new Error("executor_failure");
    if (options.starterFailsOnce && starterAttempts === 1) {
      return {
        success: false as const,
        phase: "prewrite" as const,
        errorCategory: "candidate_validation_failed" as const,
        reason: "transient_fake_failure",
      };
    }
    model.starterExists = true;
    return { success: true as const, taskId: "starter-1", candidateTaskId: "group-1", projectId: "project-1" };
  });

  const dependencies: ProjectSkeletonServiceDependencies = {
    ledger,
    mutationLock: {
      async withGlobalLock<T>(operation: () => Promise<T>): Promise<T> {
        events.push("lock_acquired");
        insideLock = true;
        try { return await operation(); }
        finally { insideLock = false; events.push("lock_released"); }
      },
    },
    resolveFolderFacts: vi.fn(async folderId => {
      events.push("folder_facts");
      expect(insideLock).toBe(true);
      return { success: true as const, facts: { id: folderId, name: "Folder", status: "Active" as const, active: true as const, ancestorDropped: false as const } };
    }),
    readProjectNameConflict: vi.fn(async () => {
      events.push("project_conflict");
      expect(insideLock).toBe(true);
      return { success: true as const, conflict: false, matchingCount: 0, canonicalName: "Project" };
    }),
    createProject,
    readProject: vi.fn(async () => model.projectExists
      ? projectRead(model)
      : { success: false as const, reason: "not_found" as const, projectExists: false }),
    createTaskInProject: createGroup,
    createStarterUnderCandidate: createStarter,
    readTask: vi.fn(async taskId => taskRead(model, taskId)),
  };
  return { service: new ProjectSkeletonService(dependencies), ledger, model, events, dependencies, createProject, createGroup, createStarter };
}

describe("S2 one-Group ProjectSkeletonService fake E2E", () => {
  it("creates and verifies Project -> candidate -> starter -> parallel Group in order", async () => {
    const h = await harness();
    const result = await h.service.execute(input);
    expect(result).toEqual({
      success: true,
      operation: { idempotencyKey: input.idempotencyKey, replayed: false },
      project: { id: "project-1", name: "Project", folderId: "folder-1", projectType: "parallel", verified: true },
      groups: [{ index: 0, id: "group-1", name: "Plan", verified: true,
        starterAction: { id: "starter-1", name: "Start", verified: true } }],
      partial: false,
    });
    expect(h.events).toEqual([
      "lock_acquired", "folder_facts", "project_conflict", "create_project",
      "create_group_candidate", "create_starter", "lock_released",
    ]);
    const record = await h.ledger.read(hashProjectSkeletonIdempotencyKey(input.idempotencyKey));
    expect(record).toMatchObject({
      state: "verified",
      project: { state: "verified", projectId: "project-1" },
      groups: [{ state: "verified_as_group", candidateVerified: true, candidateTaskId: "group-1",
        starter: { state: "verified", taskId: "starter-1" } }],
    });
  });

  it("verified replay uses canonical IDs and ancestry while allowing later Actions and renames", async () => {
    const h = await harness();
    expect((await h.service.execute(input)).success).toBe(true);
    h.model.projectName = "Renamed Project";
    h.model.groupName = "Renamed Group";
    h.model.starterName = "Renamed Starter";
    h.model.extraAction = true;
    const replay = await h.service.execute(input);
    expect(replay).toMatchObject({
      success: true,
      operation: { replayed: true },
      project: { id: "project-1", name: "Renamed Project" },
      groups: [{ id: "group-1", name: "Renamed Group", starterAction: { id: "starter-1", name: "Renamed Starter" } }],
    });
    expect(h.createProject).toHaveBeenCalledTimes(1);
    expect(h.createGroup).toHaveBeenCalledTimes(1);
    expect(h.createStarter).toHaveBeenCalledTimes(1);
  });

  it("supports a sequential Project while the created Action Group remains parallel", async () => {
    const h = await harness();
    const result = await h.service.execute({ ...input, projectType: "sequential" });
    expect(result).toMatchObject({
      success: true,
      project: { projectType: "sequential" },
      groups: [{ verified: true }],
    });
    const group = await h.dependencies.readTask("group-1");
    expect(group.success && group.value.task.hierarchy.sequential).toBe(false);
  });

  it("recovers a candidate_written slot after a deterministic starter prewrite failure", async () => {
    const h = await harness({ starterFailsOnce: true });
    const partial = await h.service.execute(input);
    expect(partial).toMatchObject({ success: false, code: "partial_success", mayHaveWritten: true, retrySafe: false });
    let record = await h.ledger.read(hashProjectSkeletonIdempotencyKey(input.idempotencyKey));
    expect(record).toMatchObject({
      state: "partial",
      groups: [{ state: "candidate_written", candidateVerified: true,
        starter: { state: "failed", dispatchStarted: false } }],
    });

    const recovered = await h.service.execute(input);
    expect(recovered).toMatchObject({ success: true, operation: { replayed: false } });
    expect(h.createProject).toHaveBeenCalledTimes(1);
    expect(h.createGroup).toHaveBeenCalledTimes(1);
    expect(h.createStarter).toHaveBeenCalledTimes(2);
    record = await h.ledger.read(hashProjectSkeletonIdempotencyKey(input.idempotencyKey));
    expect(record?.groups[0]?.state).toBe("verified_as_group");
  });

  it("records an uncertain starter dispatch and never blindly retries it", async () => {
    const h = await harness({ starterThrows: true });
    const first = await h.service.execute(input);
    expect(first).toMatchObject({ success: false, code: "outcome_uncertain", mayHaveWritten: true, retrySafe: false });
    const second = await h.service.execute(input);
    expect(second).toMatchObject({ success: false, code: "outcome_uncertain", mayHaveWritten: true, retrySafe: false });
    expect(h.createStarter).toHaveBeenCalledTimes(1);
    const record = await h.ledger.read(hashProjectSkeletonIdempotencyKey(input.idempotencyKey));
    expect(record).toMatchObject({ state: "uncertain", groups: [{ starter: { state: "uncertain", dispatchStarted: true } }] });
  });

  it("checks Ledger identity before new-operation Project conflict preflight", async () => {
    const h = await harness();
    expect((await h.service.execute(input)).success).toBe(true);
    vi.mocked(h.dependencies.readProjectNameConflict).mockResolvedValue({
      success: true, conflict: true, matchingCount: 1, canonicalName: "Project",
    });
    const replay = await h.service.execute(input);
    expect(replay).toMatchObject({ success: true, operation: { replayed: true } });
    expect(h.dependencies.readProjectNameConflict).toHaveBeenCalledTimes(1);
  });

  it("fails an exact-name new-operation conflict inside the lock before reserve or write", async () => {
    const h = await harness();
    vi.mocked(h.dependencies.readProjectNameConflict).mockResolvedValueOnce({
      success: true, conflict: true, matchingCount: 1, canonicalName: "Project",
    });
    const result = await h.service.execute(input);
    expect(result).toMatchObject({
      success: false, code: "project_name_conflict", mayHaveWritten: false, retrySafe: true,
    });
    expect(h.createProject).not.toHaveBeenCalled();
    expect(await h.ledger.read(hashProjectSkeletonIdempotencyKey(input.idempotencyKey))).toBeNull();
    expect(h.events).toEqual(["lock_acquired", "folder_facts", "lock_released"]);
  });

  it("rejects same key with different payload before any second preflight or write", async () => {
    const h = await harness();
    expect((await h.service.execute(input)).success).toBe(true);
    const conflict = await h.service.execute({ ...input, name: "Different" });
    expect(conflict).toMatchObject({ success: false, code: "idempotency_conflict", mayHaveWritten: true, retrySafe: false });
    expect(h.createProject).toHaveBeenCalledTimes(1);
    expect(h.dependencies.resolveFolderFacts).toHaveBeenCalledTimes(1);
  });

  it("keeps S2 execution to exactly one Group while retaining the frozen future schema", async () => {
    const h = await harness();
    const result = await h.service.execute({
      ...input,
      groups: [
        input.groups[0],
        { name: "Build", starterAction: { name: "Open editor" } },
      ],
    });
    expect(result).toMatchObject({ success: false, code: "s2_scope_requires_one_group", mayHaveWritten: false });
    expect(h.events).toEqual([]);
  });

  it("builds candidate payloads with no public metadata capability", () => {
    expect(_testExports.taskPayload("Plan", "project-1")).toEqual({
      name: "Plan", note: "", plannedDate: null, dueDate: null, deferDate: null,
      flagged: false, estimatedMinutes: null,
      destination: { kind: "project", projectId: "project-1" },
    });
  });
});

function projectRead(model: Model): CreatedProjectVerificationReadResult {
  const directIds = model.groupExists ? ["group-1"] : [];
  const allIds = model.groupExists
    ? ["group-1", ...(model.starterExists ? ["starter-1"] : []), ...(model.extraAction ? ["later-action"] : [])]
    : [];
  const value: ProjectView = {
    id: "project-1", name: model.projectName, note: "", kind: "standard",
    status: { raw: "Active", active: true, onHold: false, completed: false, dropped: false },
    sequential: model.projectType === "sequential", flagged: false, completedByChildren: false,
    folder: { id: "folder-1", name: "Folder" },
    dates: { due: { direct: null, effective: null, source: "none" }, defer: { direct: null, effective: null, source: "none" } },
    tasks: { directIds, allIds, total: allIds.length,
      byStatus: { available: allIds.length, next: 0, blocked: 0, dueSoon: 0, overdue: 0, completed: 0, dropped: 0 } },
    timestamps: { created: null, modified: null },
  };
  return { success: true, value: { objectType: "project", project: value } };
}

function taskRead(model: Model, taskId: string): CreatedTaskVerificationReadResult {
  if (taskId === "group-1" && model.groupExists) {
    return { success: true, value: { task: task({
      id: "group-1", name: model.groupName,
      kind: model.starterExists ? "action_group" : "action",
      parentId: "project-1",
      childIds: model.starterExists ? ["starter-1", ...(model.extraAction ? ["later-action"] : [])] : [],
    }), tagIds: [] } };
  }
  if (taskId === "starter-1" && model.starterExists) {
    return { success: true, value: { task: task({
      id: "starter-1", name: model.starterName, kind: "action", parentId: "group-1", childIds: [],
    }), tagIds: [] } };
  }
  return { success: false, reason: "not_exact", taskExists: false };
}

function task(input: { id: string; name: string; kind: "action" | "action_group"; parentId: string; childIds: string[] }): TaskView {
  return {
    id: input.id, name: input.name, note: "", kind: input.kind,
    status: {
      taskStatus: "Available",
      completion: { direct: false, directDate: null, effectiveDate: null, source: "none" },
      drop: { direct: false, directDate: null, effectiveDate: null, source: "none" },
      flagged: { direct: false, effective: false, source: "none" },
    },
    dates: {
      due: { direct: null, effective: null, source: "none" },
      planned: { direct: null, effective: null, source: "none" },
      defer: { direct: null, effective: null, source: "none" },
    },
    project: { id: "project-1", name: "Project" }, location: { inInbox: false },
    hierarchy: { parentId: input.parentId, childIds: input.childIds, hasChildren: input.childIds.length > 0,
      sequential: false, completedByChildren: false },
    tags: [], repeat: { isRepeating: false, rule: null }, estimate: { minutes: null },
    timestamps: { created: null, modified: null },
  };
}
