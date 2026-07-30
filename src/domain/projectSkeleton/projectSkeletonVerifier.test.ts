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
    project: { id: "project-1", name: "Project" }, location: { inInbox: false },
    hierarchy: { parentId: "project-1", childIds: [], hasChildren: false, sequential: false, completedByChildren: false },
    tags: [], repeat: { isRepeating: false, rule: null }, estimate: { minutes: null },
    timestamps: { created: null, modified: null }, ...overrides,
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

function group(index: number, extraChildren: string[] = [], overrides: Partial<TaskView> = {}): TaskView {
  const number = index + 1;
  return task({
    id: `group-${number}`,
    name: index === 0 ? "Plan" : "Build",
    kind: "action_group",
    hierarchy: {
      parentId: "project-1",
      childIds: [`starter-${number}`, ...extraChildren],
      hasChildren: true,
      sequential: false,
      completedByChildren: false,
    },
    ...overrides,
  });
}

function starter(index: number, overrides: Partial<TaskView> = {}): TaskView {
  const number = index + 1;
  return task({
    id: `starter-${number}`,
    name: index === 0 ? "Start" : "Open editor",
    kind: "action",
    hierarchy: { parentId: `group-${number}`, childIds: [], hasChildren: false, sequential: false, completedByChildren: false },
    ...overrides,
  });
}

function declared(index: number, groupValue = group(index), starterValue = starter(index)) {
  const number = index + 1;
  return {
    index,
    groupId: `group-${number}`,
    starterTaskId: `starter-${number}`,
    groupReadback: taskRead(groupValue),
    starterReadback: taskRead(starterValue),
  };
}

describe("fixed Skeleton verification modes", () => {
  it("verifies candidate, starter, and parallel Action Group only in the frozen order", () => {
    expect(verifyGroupCandidate({ id: "group-1", name: "Plan", projectId: "project-1" }, taskRead(task())).success).toBe(true);
    expect(verifyStarterAction({ id: "starter-1", name: "Start", projectId: "project-1", parentTaskId: "group-1" }, taskRead(starter(0))).success).toBe(true);
    expect(verifyActionGroupAfterStarter({ id: "group-1", name: "Plan", projectId: "project-1", starterTaskId: "starter-1" }, taskRead(group(0))).success).toBe(true);
  });

  it("rejects wrong identity, placement, and sequential Group fail-closed", () => {
    expect(verifyGroupCandidate({ id: "group-1", name: "Plan", projectId: "project-1" }, taskRead(task({ id: "other" }))))
      .toEqual({ success: false, code: "wrong_identity" });
    expect(verifyStarterAction({ id: "starter-1", name: "Start", projectId: "project-1", parentTaskId: "group-1" }, taskRead(starter(0, { hierarchy: { parentId: "other", childIds: [], hasChildren: false, sequential: false, completedByChildren: false } }))))
      .toEqual({ success: false, code: "wrong_parent" });
    expect(verifyActionGroupAfterStarter({ id: "group-1", name: "Plan", projectId: "project-1", starterTaskId: "starter-1" }, taskRead(group(0, [], { hierarchy: { parentId: "project-1", childIds: ["starter-1"], hasChildren: true, sequential: true, completedByChildren: false } }))))
      .toEqual({ success: false, code: "wrong_group_type" });
  });

  it("requires the exact immediate two-Group structure and request order", () => {
    const base = {
      projectId: "project-1", folderId: "folder-1", projectType: "parallel" as const,
      groups: [declared(0), declared(1)],
    };
    const exact = project({
      tasks: { ...project().tasks, directIds: ["group-1", "group-2"], allIds: ["group-1", "starter-1", "group-2", "starter-2"], total: 4 },
    });
    expect(verifyInitialSkeletonFinalization({ ...base, projectReadback: projectRead(exact) }))
      .toEqual({ success: true });
    expect(verifyInitialSkeletonFinalization({
      ...base,
      projectReadback: projectRead({ ...exact, tasks: { ...exact.tasks, directIds: ["group-2", "group-1"] } }),
    })).toEqual({ success: false, code: "wrong_sibling_order" });
    expect(verifyInitialSkeletonFinalization({
      ...base,
      projectReadback: projectRead({ ...exact, tasks: { ...exact.tasks, directIds: ["group-1", "extra", "group-2"], allIds: [...exact.tasks.allIds, "extra"], total: 5 } }),
    })).toEqual({ success: false, code: "unexpected_structure" });
  });

  it("verifies every declared sibling position at the final five-Group capacity", () => {
    const declaredGroups = Array.from({ length: 5 }, (_, index) => declared(index));
    const directIds = declaredGroups.map(item => item.groupId);
    const allIds = declaredGroups.flatMap(item => [item.groupId, item.starterTaskId]);
    const exact = project({
      tasks: { ...project().tasks, directIds, allIds, total: allIds.length },
    });
    expect(verifyInitialSkeletonFinalization({
      projectId: "project-1",
      folderId: "folder-1",
      projectType: "parallel",
      projectReadback: projectRead(exact),
      groups: declaredGroups,
    })).toEqual({ success: true });
    expect(verifyInitialSkeletonFinalization({
      projectId: "project-1",
      folderId: "folder-1",
      projectType: "parallel",
      projectReadback: projectRead({
        ...exact,
        tasks: { ...exact.tasks, directIds: ["group-1", "group-3", "group-2", "group-4", "group-5"] },
      }),
      groups: declaredGroups,
    })).toEqual({ success: false, code: "wrong_sibling_order" });

    const replayDirectIds = ["extra-a", "group-1", "group-2", "extra-b", "group-3", "group-4", "group-5", "extra-c"];
    expect(verifySkeletonReplay({
      projectId: "project-1",
      folderId: "folder-1",
      projectReadback: projectRead(project({
        tasks: { ...project().tasks, directIds: replayDirectIds, allIds: [...allIds, "extra-a", "extra-b", "extra-c"], total: 13 },
      })),
      groups: declaredGroups,
    }).success).toBe(true);
  });

  it("allows replay renames, extra Actions, and extra siblings while preserving relative order", () => {
    const replayProject = project({
      name: "Renamed Project",
      tasks: { ...project().tasks, directIds: ["other-before", "group-1", "other-middle", "group-2"], allIds: ["other-before", "group-1", "starter-1", "later-1", "other-middle", "group-2", "starter-2"], total: 7 },
    });
    const replay = verifySkeletonReplay({
      projectId: "project-1", folderId: "folder-1", projectReadback: projectRead(replayProject),
      groups: [
        declared(0, group(0, ["later-1"], { name: "Renamed Group" }), starter(0, { name: "Renamed Starter" })),
        declared(1),
      ],
    });
    expect(replay).toEqual({
      success: true,
      current: {
        projectName: "Renamed Project",
        projectType: "parallel",
        groups: [
          { index: 0, groupName: "Renamed Group", starterName: "Renamed Starter" },
          { index: 1, groupName: "Build", starterName: "Open editor" },
        ],
      },
    });
  });

  it("rejects replay on reversed order, changed ancestry, missing identity, or sequential Group", () => {
    const base = { projectId: "project-1", folderId: "folder-1", groups: [declared(0), declared(1)] };
    expect(verifySkeletonReplay({
      ...base,
      projectReadback: projectRead(project({ tasks: { ...project().tasks, directIds: ["group-2", "group-1"], allIds: ["group-2", "starter-2", "group-1", "starter-1"], total: 4 } })),
    })).toEqual({ success: false, code: "wrong_sibling_order" });
    expect(verifySkeletonReplay({
      ...base,
      projectReadback: projectRead(project({ tasks: { ...project().tasks, directIds: ["group-1", "group-2"], allIds: ["group-1", "starter-1", "group-2", "starter-2"], total: 4 } })),
      groups: [declared(0), declared(1, group(1, [], { id: "replacement" }))],
    })).toEqual({ success: false, code: "wrong_identity" });
    expect(verifySkeletonReplay({
      ...base,
      projectReadback: projectRead(project({ tasks: { ...project().tasks, directIds: ["group-1", "group-2"], allIds: ["group-1", "starter-1", "group-2", "starter-2"], total: 4 } })),
      groups: [declared(0), declared(1, group(1), starter(1, { hierarchy: { parentId: "other", childIds: [], hasChildren: false, sequential: false, completedByChildren: false } }))],
    })).toEqual({ success: false, code: "wrong_parent" });
    expect(verifySkeletonReplay({
      ...base,
      projectReadback: projectRead(project({ tasks: { ...project().tasks, directIds: ["group-1", "group-2"], allIds: ["group-1", "starter-1", "group-2", "starter-2"], total: 4 } })),
      groups: [declared(0), declared(1, group(1, [], { hierarchy: { parentId: "project-1", childIds: ["starter-2"], hasChildren: true, sequential: true, completedByChildren: false } }))],
    })).toEqual({ success: false, code: "wrong_group_type" });
  });
});
