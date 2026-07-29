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

const groups = [
  { name: "Plan", starterAction: { name: "Start" } },
  { name: "Build", starterAction: { name: "Open editor" } },
];

const oneGroupInput = {
  name: "Project",
  destination: { kind: "folder" as const, folderId: "folder-1" },
  projectType: "parallel" as const,
  groups: [groups[0]!],
  idempotencyKey: "11111111-1111-4111-8111-111111111111",
};

const twoGroupInput = { ...oneGroupInput, groups };

type GroupModel = {
  name: string;
  starterName: string;
  exists: boolean;
  starterExists: boolean;
  extraAction: boolean;
  sequential: boolean;
};

type Model = {
  projectName: string;
  projectType: "parallel" | "sequential";
  projectExists: boolean;
  groups: GroupModel[];
  extraSibling: boolean;
  reverseGroupOrder: boolean;
};

type HarnessOptions = {
  groupFailsOnceAt?: number;
  groupThrowsAt?: number;
  starterFailsOnceAt?: number;
  starterThrowsAt?: number;
};

async function harness(options: HarnessOptions = {}) {
  const root = await mkdtemp(join(tmpdir(), "skeleton-service-test-"));
  roots.push(root);
  const ledger = new ProjectSkeletonLedger({ stateDirectory: root });
  const events: string[] = [];
  let insideLock = false;
  const groupAttempts = [0, 0];
  const starterAttempts = [0, 0];
  const model: Model = {
    projectName: "Project",
    projectType: "parallel",
    projectExists: false,
    groups: groups.map(group => ({
      name: group.name,
      starterName: group.starterAction.name,
      exists: false,
      starterExists: false,
      extraAction: false,
      sequential: false,
    })),
    extraSibling: false,
    reverseGroupOrder: false,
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
  const createGroup = vi.fn(async (payload: { name: string }) => {
    const index = groups.findIndex(group => group.name === payload.name);
    if (index < 0) throw new Error("unknown_group");
    events.push(`create_group_${index}`);
    groupAttempts[index]! += 1;
    if (options.groupThrowsAt === index) throw new Error("executor_failure");
    if (options.groupFailsOnceAt === index && groupAttempts[index] === 1) {
      return { success: false as const, phase: "prewrite" as const, errorCategory: "executor_failure" as const };
    }
    model.groups[index]!.exists = true;
    return { success: true as const, taskId: `group-${index + 1}`, projectId: "project-1" };
  });
  const createStarter = vi.fn(async (request: { candidateTaskId: string }) => {
    const index = Number(request.candidateTaskId.slice("group-".length)) - 1;
    events.push(`create_starter_${index}`);
    starterAttempts[index]! += 1;
    if (options.starterThrowsAt === index) throw new Error("executor_failure");
    if (options.starterFailsOnceAt === index && starterAttempts[index] === 1) {
      return {
        success: false as const,
        phase: "prewrite" as const,
        errorCategory: "candidate_validation_failed" as const,
        reason: "transient_fake_failure",
      };
    }
    model.groups[index]!.starterExists = true;
    return { success: true as const, taskId: `starter-${index + 1}`, candidateTaskId: request.candidateTaskId, projectId: "project-1" };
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
  return {
    service: new ProjectSkeletonService(dependencies), ledger, model, events, dependencies,
    createProject, createGroup, createStarter, groupAttempts, starterAttempts,
  };
}

describe("S3 one-or-two-Group ProjectSkeletonService fake E2E", () => {
  it("preserves the S2 one-Group success path", async () => {
    const h = await harness();
    const result = await h.service.execute(oneGroupInput);
    expect(result).toMatchObject({
      success: true,
      operation: { replayed: false },
      project: { id: "project-1", verified: true },
      groups: [{ index: 0, id: "group-1", verified: true, starterAction: { id: "starter-1", verified: true } }],
    });
    expect(h.events).toEqual([
      "lock_acquired", "folder_facts", "project_conflict", "create_project",
      "create_group_0", "create_starter_0", "lock_released",
    ]);
  });

  it("creates two fixed Groups serially in request order and verifies independent slots", async () => {
    const h = await harness();
    const result = await h.service.execute(twoGroupInput);
    expect(result).toEqual({
      success: true,
      operation: { idempotencyKey: twoGroupInput.idempotencyKey, replayed: false },
      project: { id: "project-1", name: "Project", folderId: "folder-1", projectType: "parallel", verified: true },
      groups: [
        { index: 0, id: "group-1", name: "Plan", verified: true, starterAction: { id: "starter-1", name: "Start", verified: true } },
        { index: 1, id: "group-2", name: "Build", verified: true, starterAction: { id: "starter-2", name: "Open editor", verified: true } },
      ],
      partial: false,
    });
    expect(h.events).toEqual([
      "lock_acquired", "folder_facts", "project_conflict", "create_project",
      "create_group_0", "create_starter_0", "create_group_1", "create_starter_1", "lock_released",
    ]);
    expect(h.createProject).toHaveBeenCalledTimes(1);
    expect(h.createGroup).toHaveBeenCalledTimes(2);
    expect(h.createStarter).toHaveBeenCalledTimes(2);
    const record = await h.ledger.read(hashProjectSkeletonIdempotencyKey(twoGroupInput.idempotencyKey));
    expect(record).toMatchObject({
      state: "verified",
      groups: [
        { index: 0, state: "verified_as_group", candidateTaskId: "group-1", starter: { state: "verified", taskId: "starter-1" } },
        { index: 1, state: "verified_as_group", candidateTaskId: "group-2", starter: { state: "verified", taskId: "starter-2" } },
      ],
    });
  });

  it("supports a sequential Project while both Action Groups remain parallel", async () => {
    const h = await harness();
    const result = await h.service.execute({ ...twoGroupInput, projectType: "sequential" });
    expect(result).toMatchObject({ success: true, project: { projectType: "sequential" }, groups: [{ verified: true }, { verified: true }] });
    for (const id of ["group-1", "group-2"]) {
      const readback = await h.dependencies.readTask(id);
      expect(readback.success && readback.value.task.hierarchy.sequential).toBe(false);
    }
  });

  it("rejects 3-5 Groups without writes while strict schema still rejects 0 and 6", async () => {
    const h = await harness();
    for (const count of [3, 4, 5]) {
      const result = await h.service.execute({
        ...twoGroupInput,
        groups: Array.from({ length: count }, (_, index) => ({ name: `Group ${index}`, starterAction: { name: `Start ${index}` } })),
        idempotencyKey: `11111111-1111-4111-8111-11111111111${count}`,
      });
      expect(result).toMatchObject({ success: false, code: "s3_scope_supports_at_most_two_groups", mayHaveWritten: false, retrySafe: true });
    }
    expect(await h.service.execute({ ...twoGroupInput, groups: [] })).toMatchObject({ success: false, code: "invalid_arguments" });
    expect(await h.service.execute({
      ...twoGroupInput,
      groups: Array.from({ length: 6 }, (_, index) => ({ name: `Group ${index}`, starterAction: { name: `Start ${index}` } })),
    })).toMatchObject({ success: false, code: "invalid_arguments" });
    expect(h.events).toEqual([]);
  });

  it("retains verified Group 0 when Group 1 candidate fails, then resumes without rebuilding", async () => {
    const h = await harness({ groupFailsOnceAt: 1 });
    const partial = await h.service.execute(twoGroupInput);
    expect(partial).toMatchObject({
      success: false, code: "partial_success", mayHaveWritten: true, retrySafe: false,
      progress: { project: { id: "project-1" }, groups: [{ index: 0, id: "group-1", starterAction: { id: "starter-1" } }] },
    });
    const recovered = await h.service.execute(twoGroupInput);
    expect(recovered).toMatchObject({ success: true, operation: { replayed: false } });
    expect(h.createProject).toHaveBeenCalledTimes(1);
    expect(h.groupAttempts).toEqual([1, 2]);
    expect(h.starterAttempts).toEqual([1, 1]);
  });

  it("marks an uncertain Group 1 candidate and never blindly redispatches it", async () => {
    const h = await harness({ groupThrowsAt: 1 });
    const first = await h.service.execute(twoGroupInput);
    expect(first).toMatchObject({
      success: false, code: "outcome_uncertain", mayHaveWritten: true, retrySafe: false,
      progress: { groups: [{ index: 0, id: "group-1" }] },
    });
    expect(await h.service.execute(twoGroupInput)).toMatchObject({ success: false, code: "outcome_uncertain" });
    expect(h.groupAttempts).toEqual([1, 1]);
    expect(h.starterAttempts).toEqual([1, 0]);
  });

  it("retains Group 1 candidate after starter prewrite failure and resumes only that starter", async () => {
    const h = await harness({ starterFailsOnceAt: 1 });
    const partial = await h.service.execute(twoGroupInput);
    expect(partial).toMatchObject({ success: false, code: "partial_success", progress: { groups: [{ index: 0 }] } });
    let record = await h.ledger.read(hashProjectSkeletonIdempotencyKey(twoGroupInput.idempotencyKey));
    expect(record?.groups[1]).toMatchObject({
      state: "candidate_written", candidateVerified: true, candidateTaskId: "group-2",
      starter: { state: "failed", dispatchStarted: false },
    });
    expect((await h.service.execute(twoGroupInput)).success).toBe(true);
    expect(h.groupAttempts).toEqual([1, 1]);
    expect(h.starterAttempts).toEqual([1, 2]);
    record = await h.ledger.read(hashProjectSkeletonIdempotencyKey(twoGroupInput.idempotencyKey));
    expect(record?.groups[1]?.state).toBe("verified_as_group");
  });

  it("marks an uncertain Group 1 starter and never blindly redispatches it", async () => {
    const h = await harness({ starterThrowsAt: 1 });
    expect(await h.service.execute(twoGroupInput)).toMatchObject({
      success: false, code: "outcome_uncertain", progress: { groups: [{ index: 0 }] },
    });
    expect(await h.service.execute(twoGroupInput)).toMatchObject({ success: false, code: "outcome_uncertain" });
    expect(h.groupAttempts).toEqual([1, 1]);
    expect(h.starterAttempts).toEqual([1, 1]);
    const record = await h.ledger.read(hashProjectSkeletonIdempotencyKey(twoGroupInput.idempotencyKey));
    expect(record?.groups[1]).toMatchObject({ state: "candidate_written", starter: { state: "uncertain", dispatchStarted: true } });
  });

  it("keeps all verified evidence but never reports success when sibling order mismatches", async () => {
    const h = await harness();
    h.model.reverseGroupOrder = true;
    const result = await h.service.execute(twoGroupInput);
    expect(result).toMatchObject({ success: false, code: "verification_failed", mayHaveWritten: true, retrySafe: false });
    expect(result.success || result.progress?.groups).toHaveLength(2);
    expect(await h.service.execute(twoGroupInput)).toMatchObject({ success: false, code: "verification_failed" });
    expect(h.groupAttempts).toEqual([1, 1]);
    expect(h.starterAttempts).toEqual([1, 1]);
  });

  it("verified replay uses canonical IDs, permits later content and renames, and produces no writes", async () => {
    const h = await harness();
    expect((await h.service.execute(twoGroupInput)).success).toBe(true);
    h.model.projectName = "Renamed Project";
    h.model.groups[0]!.name = "Renamed Plan";
    h.model.groups[0]!.starterName = "Renamed Start";
    h.model.groups[0]!.extraAction = true;
    h.model.extraSibling = true;
    const replay = await h.service.execute(twoGroupInput);
    expect(replay).toMatchObject({
      success: true,
      operation: { replayed: true },
      project: { id: "project-1", name: "Renamed Project" },
      groups: [
        { id: "group-1", name: "Renamed Plan", starterAction: { id: "starter-1", name: "Renamed Start" } },
        { id: "group-2", name: "Build", starterAction: { id: "starter-2" } },
      ],
    });
    expect(h.createProject).toHaveBeenCalledTimes(1);
    expect(h.groupAttempts).toEqual([1, 1]);
    expect(h.starterAttempts).toEqual([1, 1]);
  });

  it("verified replay fails closed for changed order or missing canonical identities", async () => {
    const h = await harness();
    expect((await h.service.execute(twoGroupInput)).success).toBe(true);
    h.model.reverseGroupOrder = true;
    expect(await h.service.execute(twoGroupInput)).toMatchObject({ success: false, code: "replay_target_unavailable" });
    h.model.reverseGroupOrder = false;
    h.model.groups[1]!.exists = false;
    expect(await h.service.execute(twoGroupInput)).toMatchObject({ success: false, code: "replay_target_unavailable" });
    expect(h.groupAttempts).toEqual([1, 1]);
  });

  it("checks Ledger before new-operation conflict and rejects same key with a different payload", async () => {
    const h = await harness();
    expect((await h.service.execute(twoGroupInput)).success).toBe(true);
    vi.mocked(h.dependencies.readProjectNameConflict).mockResolvedValue({
      success: true, conflict: true, matchingCount: 1, canonicalName: "Project",
    });
    expect(await h.service.execute(twoGroupInput)).toMatchObject({ success: true, operation: { replayed: true } });
    expect(await h.service.execute({ ...twoGroupInput, name: "Different" })).toMatchObject({
      success: false, code: "idempotency_conflict", mayHaveWritten: true, retrySafe: false,
    });
    expect(h.dependencies.readProjectNameConflict).toHaveBeenCalledTimes(1);
  });

  it("does final new-operation Folder and exact-name preflight inside the shared lock", async () => {
    const h = await harness();
    vi.mocked(h.dependencies.readProjectNameConflict).mockResolvedValueOnce({
      success: true, conflict: true, matchingCount: 1, canonicalName: "Project",
    });
    const result = await h.service.execute(twoGroupInput);
    expect(result).toMatchObject({ success: false, code: "project_name_conflict", mayHaveWritten: false, retrySafe: true });
    expect(h.createProject).not.toHaveBeenCalled();
    expect(await h.ledger.read(hashProjectSkeletonIdempotencyKey(twoGroupInput.idempotencyKey))).toBeNull();
    expect(h.events).toEqual(["lock_acquired", "folder_facts", "lock_released"]);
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
  let directIds = model.groups.flatMap((group, index) => group.exists ? [`group-${index + 1}`] : []);
  if (model.reverseGroupOrder) directIds = [...directIds].reverse();
  if (model.extraSibling) directIds = ["later-project-action", ...directIds];
  const allIds = [
    ...(model.extraSibling ? ["later-project-action"] : []),
    ...model.groups.flatMap((group, index) => group.exists ? [
      `group-${index + 1}`,
      ...(group.starterExists ? [`starter-${index + 1}`] : []),
      ...(group.extraAction ? [`later-action-${index + 1}`] : []),
    ] : []),
  ];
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
  const groupMatch = /^group-(\d+)$/.exec(taskId);
  if (groupMatch !== null) {
    const index = Number(groupMatch[1]) - 1;
    const group = model.groups[index];
    if (group?.exists) {
      const childIds = [
        ...(group.starterExists ? [`starter-${index + 1}`] : []),
        ...(group.extraAction ? [`later-action-${index + 1}`] : []),
      ];
      return { success: true, value: { task: task({
        id: taskId, name: group.name,
        kind: group.starterExists ? "action_group" : "action",
        parentId: "project-1", childIds, sequential: group.sequential,
      }), tagIds: [] } };
    }
  }
  const starterMatch = /^starter-(\d+)$/.exec(taskId);
  if (starterMatch !== null) {
    const index = Number(starterMatch[1]) - 1;
    const group = model.groups[index];
    if (group?.starterExists) {
      return { success: true, value: { task: task({
        id: taskId, name: group.starterName, kind: "action",
        parentId: `group-${index + 1}`, childIds: [], sequential: false,
      }), tagIds: [] } };
    }
  }
  return { success: false, reason: "not_exact", taskExists: false };
}

function task(input: {
  id: string;
  name: string;
  kind: "action" | "action_group";
  parentId: string;
  childIds: string[];
  sequential: boolean;
}): TaskView {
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
    hierarchy: {
      parentId: input.parentId, childIds: input.childIds, hasChildren: input.childIds.length > 0,
      sequential: input.sequential, completedByChildren: false,
    },
    tags: [], repeat: { isRepeating: false, rule: null }, estimate: { minutes: null },
    timestamps: { created: null, modified: null },
  };
}
