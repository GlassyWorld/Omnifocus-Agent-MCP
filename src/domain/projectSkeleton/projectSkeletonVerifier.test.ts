import { describe, expect, it } from "vitest";
import type { ProjectView } from "../project/projectTypes.js";
import type { TaskView } from "../task/taskTypes.js";
import type { CreatedProjectVerificationReadResult } from "../../tools/primitives/readCreatedProjectForVerification.js";
import type { CreatedTaskVerificationReadResult } from "../../tools/primitives/readCreatedTaskForVerification.js";
import {
  verifyActionGroupAfterStarter,
  verifyGroupCandidate,
  verifyInitialSkeletonFinalization,
  verifySkeletonReplay,
  verifyStarterAction,
} from "./projectSkeletonVerifier.js";

function task(overrides: Partial<TaskView> = {}): TaskView {
  return {
    id: "group-1", name: "Plan", note: "", kind: "action",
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
    project: { id: "project-1", name: "Project" },
    location: { inInbox: false },
    hierarchy: { parentId: "project-1", childIds: [], hasChildren: false, sequential: false, completedByChildren: false },
    tags: [], repeat: { isRepeating: false, rule: null }, estimate: { minutes: null },
    timestamps: { created: null, modified: null },
    ...overrides,
  };
}

function taskRead(value: TaskView): CreatedTaskVerificationReadResult {
  return { success: true, value: { task: value, tagIds: [] } };
}

function project(overrides: Partial<ProjectView> = {}): ProjectView {
  return {
    id: "project-1", name: "Project", note: "", kind: "standard",
    status: { raw: "Active", active: true, onHold: false, completed: false, dropped: false },
    sequential: false, flagged: false, completedByChildren: false,
    folder: { id: "folder-1", name: "Folder" },
    dates: { due: { direct: null, effective: null, source: "none" }, defer: { direct: null, effective: null, source: "none" } },
    tasks: { directIds: ["group-1"], allIds: ["group-1", "starter-1"], total: 2,
      byStatus: { available: 2, next: 0, blocked: 0, dueSoon: 0, overdue: 0, completed: 0, dropped: 0 } },
    timestamps: { created: null, modified: null }, ...overrides,
  };
}

function projectRead(value: ProjectView): CreatedProjectVerificationReadResult {
  return { success: true, value: { objectType: "project", project: value } };
}

const groupAfterStarter = () => task({
  kind: "action_group",
  hierarchy: { parentId: "project-1", childIds: ["starter-1"], hasChildren: true, sequential: false, completedByChildren: false },
});
const starter = () => task({
  id: "starter-1", name: "Start", kind: "action",
  hierarchy: { parentId: "group-1", childIds: [], hasChildren: false, sequential: false, completedByChildren: false },
});

describe("fixed Skeleton verification modes", () => {
  it("verifies candidate, starter, and parallel Action Group only in the frozen order", () => {
    expect(verifyGroupCandidate({ id: "group-1", name: "Plan", projectId: "project-1" }, taskRead(task())).success).toBe(true);
    expect(verifyStarterAction({ id: "starter-1", name: "Start", projectId: "project-1", parentTaskId: "group-1" }, taskRead(starter())).success).toBe(true);
    expect(verifyActionGroupAfterStarter({ id: "group-1", name: "Plan", projectId: "project-1", starterTaskId: "starter-1" }, taskRead(groupAfterStarter())).success).toBe(true);
  });

  it("rejects wrong identity, placement, type, and sequential Group fail-closed", () => {
    expect(verifyGroupCandidate({ id: "group-1", name: "Plan", projectId: "project-1" }, taskRead(task({ id: "other" }))))
      .toEqual({ success: false, code: "wrong_identity" });
    expect(verifyStarterAction({ id: "starter-1", name: "Start", projectId: "project-1", parentTaskId: "group-1" }, taskRead(task({ id: "starter-1", name: "Start", hierarchy: { parentId: "other", childIds: [], hasChildren: false, sequential: false, completedByChildren: false } }))))
      .toEqual({ success: false, code: "wrong_parent" });
    expect(verifyActionGroupAfterStarter({ id: "group-1", name: "Plan", projectId: "project-1", starterTaskId: "starter-1" }, taskRead(task({ kind: "action_group", hierarchy: { parentId: "project-1", childIds: ["starter-1"], hasChildren: true, sequential: true, completedByChildren: false } }))))
      .toEqual({ success: false, code: "wrong_group_type" });
  });

  it("requires an exact immediate structure for initial finalization", () => {
    const base = {
      projectId: "project-1", folderId: "folder-1", projectType: "parallel" as const,
      groupId: "group-1", starterTaskId: "starter-1",
      groupReadback: taskRead(groupAfterStarter()), starterReadback: taskRead(starter()),
    };
    expect(verifyInitialSkeletonFinalization({ ...base, projectReadback: projectRead(project()) }))
      .toEqual({ success: true });
    expect(verifyInitialSkeletonFinalization({
      ...base,
      projectReadback: projectRead(project({ tasks: { ...project().tasks, directIds: ["group-1", "extra"], allIds: ["group-1", "starter-1", "extra"], total: 3 } })),
    })).toEqual({ success: false, code: "unexpected_structure" });
  });

  it("allows later names and extra Actions during verified replay", () => {
    const replay = verifySkeletonReplay({
      projectId: "project-1", folderId: "folder-1", groupId: "group-1", starterTaskId: "starter-1",
      projectReadback: projectRead(project({ name: "Renamed Project", tasks: { ...project().tasks, allIds: ["group-1", "starter-1", "later-action"], total: 3 } })),
      groupReadback: taskRead(task({ name: "Renamed Group", kind: "action_group", hierarchy: { parentId: "project-1", childIds: ["starter-1", "later-action"], hasChildren: true, sequential: true, completedByChildren: false } })),
      starterReadback: taskRead(task({ id: "starter-1", name: "Renamed Starter", hierarchy: { parentId: "group-1", childIds: [], hasChildren: false, sequential: false, completedByChildren: false } })),
    });
    expect(replay).toEqual({
      success: true,
      current: { projectName: "Renamed Project", projectType: "parallel", groupName: "Renamed Group", starterName: "Renamed Starter" },
    });
  });

  it("rejects replay when canonical ancestry is broken", () => {
    expect(verifySkeletonReplay({
      projectId: "project-1", folderId: "folder-1", groupId: "group-1", starterTaskId: "starter-1",
      projectReadback: projectRead(project()), groupReadback: taskRead(groupAfterStarter()),
      starterReadback: taskRead(task({ id: "starter-1", name: "Start", hierarchy: { parentId: "other", childIds: [], hasChildren: false, sequential: false, completedByChildren: false } })),
    })).toEqual({ success: false, code: "wrong_parent" });
  });
});
