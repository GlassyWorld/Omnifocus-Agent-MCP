import type { TaskView } from "../task/taskTypes.js";
import type { CreatedTaskVerificationReadResult } from "../../tools/primitives/readCreatedTaskForVerification.js";
import type { CreatedProjectVerificationReadResult } from "../../tools/primitives/readCreatedProjectForVerification.js";

export type SkeletonVerificationFailure = {
  success: false;
  code:
    | "readback_failed"
    | "wrong_identity"
    | "wrong_name"
    | "wrong_object_type"
    | "wrong_project"
    | "wrong_parent"
    | "wrong_folder"
    | "wrong_project_type"
    | "wrong_status"
    | "wrong_group_type"
    | "unexpected_structure";
};

export type VerifiedSkeletonTask = {
  id: string;
  name: string;
  verified: true;
};

type ExpectedTask = { id: string; name: string; projectId: string };

export function verifyGroupCandidate(
  expected: ExpectedTask,
  readback: CreatedTaskVerificationReadResult,
): { success: true; task: VerifiedSkeletonTask } | SkeletonVerificationFailure {
  const actual = exactTask(readback, expected.id);
  if (!actual.success) return actual;
  if (actual.task.name !== expected.name) return failure("wrong_name");
  if (actual.task.kind !== "action") return failure("wrong_object_type");
  const placement = verifyTopLevelProjectPlacement(actual.task, expected.projectId);
  if (!placement.success) return placement;
  if (actual.task.hierarchy.childIds.length !== 0) return failure("unexpected_structure");
  if (!activeTask(actual.task)) return failure("wrong_status");
  return { success: true, task: verifiedTask(actual.task) };
}

export function verifyStarterAction(
  expected: ExpectedTask & { parentTaskId: string },
  readback: CreatedTaskVerificationReadResult,
): { success: true; task: VerifiedSkeletonTask } | SkeletonVerificationFailure {
  const actual = exactTask(readback, expected.id);
  if (!actual.success) return actual;
  if (actual.task.name !== expected.name) return failure("wrong_name");
  if (actual.task.kind !== "action") return failure("wrong_object_type");
  if (actual.task.project?.id !== expected.projectId) return failure("wrong_project");
  if (actual.task.hierarchy.parentId !== expected.parentTaskId) return failure("wrong_parent");
  if (actual.task.location.inInbox) return failure("wrong_project");
  if (!activeTask(actual.task)) return failure("wrong_status");
  return { success: true, task: verifiedTask(actual.task) };
}

export function verifyActionGroupAfterStarter(
  expected: ExpectedTask & { starterTaskId: string },
  readback: CreatedTaskVerificationReadResult,
): { success: true; task: VerifiedSkeletonTask } | SkeletonVerificationFailure {
  const actual = exactTask(readback, expected.id);
  if (!actual.success) return actual;
  if (actual.task.name !== expected.name) return failure("wrong_name");
  if (actual.task.kind !== "action_group") return failure("wrong_group_type");
  const placement = verifyTopLevelProjectPlacement(actual.task, expected.projectId);
  if (!placement.success) return placement;
  if (actual.task.hierarchy.sequential) return failure("wrong_group_type");
  if (
    actual.task.hierarchy.childIds.length !== 1
    || actual.task.hierarchy.childIds[0] !== expected.starterTaskId
  ) return failure("unexpected_structure");
  if (!activeTask(actual.task)) return failure("wrong_status");
  return { success: true, task: verifiedTask(actual.task) };
}

export function verifyInitialSkeletonFinalization(input: {
  projectId: string;
  folderId: string;
  projectType: "parallel" | "sequential";
  groupId: string;
  starterTaskId: string;
  projectReadback: CreatedProjectVerificationReadResult;
  groupReadback: CreatedTaskVerificationReadResult;
  starterReadback: CreatedTaskVerificationReadResult;
}): { success: true } | SkeletonVerificationFailure {
  if (!input.projectReadback.success) return failure("readback_failed");
  const project = input.projectReadback.value.project;
  if (project.id !== input.projectId) return failure("wrong_identity");
  if (project.folder?.id !== input.folderId) return failure("wrong_folder");
  if (project.kind !== "standard") return failure("wrong_object_type");
  if ((project.sequential ? "sequential" : "parallel") !== input.projectType) {
    return failure("wrong_project_type");
  }
  if (!project.status.active || project.status.raw !== "Active") return failure("wrong_status");
  if (
    project.tasks.directIds.length !== 1
    || project.tasks.directIds[0] !== input.groupId
    || project.tasks.allIds.length !== 2
    || !project.tasks.allIds.includes(input.groupId)
    || !project.tasks.allIds.includes(input.starterTaskId)
  ) return failure("unexpected_structure");

  const group = exactTask(input.groupReadback, input.groupId);
  if (!group.success) return group;
  if (group.task.kind !== "action_group" || group.task.hierarchy.sequential) {
    return failure("wrong_group_type");
  }
  if (group.task.project?.id !== input.projectId || group.task.hierarchy.parentId !== input.projectId) {
    return failure("wrong_project");
  }
  if (
    group.task.hierarchy.childIds.length !== 1
    || group.task.hierarchy.childIds[0] !== input.starterTaskId
  ) return failure("unexpected_structure");

  const starter = exactTask(input.starterReadback, input.starterTaskId);
  if (!starter.success) return starter;
  if (starter.task.kind !== "action") return failure("wrong_object_type");
  if (starter.task.project?.id !== input.projectId) return failure("wrong_project");
  if (starter.task.hierarchy.parentId !== input.groupId) return failure("wrong_parent");
  return { success: true };
}

export function verifySkeletonReplay(input: {
  projectId: string;
  folderId: string;
  groupId: string;
  starterTaskId: string;
  projectReadback: CreatedProjectVerificationReadResult;
  groupReadback: CreatedTaskVerificationReadResult;
  starterReadback: CreatedTaskVerificationReadResult;
}):
  | {
      success: true;
      current: {
        projectName: string;
        projectType: "parallel" | "sequential";
        groupName: string;
        starterName: string;
      };
    }
  | SkeletonVerificationFailure {
  if (!input.projectReadback.success) return failure("readback_failed");
  const project = input.projectReadback.value.project;
  if (project.id !== input.projectId) return failure("wrong_identity");
  if (project.folder?.id !== input.folderId) return failure("wrong_folder");
  if (project.kind !== "standard") return failure("wrong_object_type");

  const group = exactTask(input.groupReadback, input.groupId);
  if (!group.success) return group;
  if (group.task.kind !== "action_group") return failure("wrong_group_type");
  if (group.task.project?.id !== input.projectId || group.task.hierarchy.parentId !== input.projectId) {
    return failure("wrong_project");
  }
  if (!group.task.hierarchy.childIds.includes(input.starterTaskId)) {
    return failure("wrong_parent");
  }

  const starter = exactTask(input.starterReadback, input.starterTaskId);
  if (!starter.success) return starter;
  if (starter.task.kind !== "action") return failure("wrong_object_type");
  if (starter.task.project?.id !== input.projectId) return failure("wrong_project");
  if (starter.task.hierarchy.parentId !== input.groupId) return failure("wrong_parent");

  return {
    success: true,
    current: {
      projectName: project.name,
      projectType: project.sequential ? "sequential" : "parallel",
      groupName: group.task.name,
      starterName: starter.task.name,
    },
  };
}

function exactTask(
  readback: CreatedTaskVerificationReadResult,
  expectedId: string,
): { success: true; task: TaskView } | SkeletonVerificationFailure {
  if (!readback.success) return failure("readback_failed");
  if (readback.value.task.id !== expectedId) return failure("wrong_identity");
  return { success: true, task: readback.value.task };
}

function verifyTopLevelProjectPlacement(
  task: TaskView,
  projectId: string,
): { success: true } | SkeletonVerificationFailure {
  if (task.project?.id !== projectId || task.location.inInbox) return failure("wrong_project");
  if (task.hierarchy.parentId !== projectId) return failure("wrong_parent");
  return { success: true };
}

function activeTask(task: TaskView): boolean {
  return task.status.taskStatus !== "Completed"
    && task.status.taskStatus !== "Dropped"
    && !task.status.completion.direct
    && task.status.completion.effectiveDate === null
    && !task.status.drop.direct
    && task.status.drop.effectiveDate === null;
}

function verifiedTask(task: TaskView): VerifiedSkeletonTask {
  return { id: task.id, name: task.name, verified: true };
}

function failure(code: SkeletonVerificationFailure["code"]): SkeletonVerificationFailure {
  return { success: false, code };
}
