import type { TaskView } from "../task/taskTypes.js";
import type { CreatedTaskVerificationReadResult } from "../../tools/primitives/readCreatedTaskForVerification.js";
import type { CreatedProjectVerificationReadResult } from "../../tools/primitives/readCreatedProjectForVerification.js";
import { MAX_SKELETON_GROUPS } from "./createProjectSkeletonSchemas.js";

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
    | "wrong_sibling_order"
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
  projectReadback: CreatedProjectVerificationReadResult;
  groups: SkeletonGroupVerificationInput[];
}): { success: true } | SkeletonVerificationFailure {
  if (input.groups.length < 1 || input.groups.length > MAX_SKELETON_GROUPS) {
    return failure("unexpected_structure");
  }
  if (!input.projectReadback.success) return failure("readback_failed");
  const project = input.projectReadback.value.project;
  if (project.id !== input.projectId) return failure("wrong_identity");
  if (project.folder?.id !== input.folderId) return failure("wrong_folder");
  if (project.kind !== "standard") return failure("wrong_object_type");
  if ((project.sequential ? "sequential" : "parallel") !== input.projectType) {
    return failure("wrong_project_type");
  }
  if (!project.status.active || project.status.raw !== "Active") return failure("wrong_status");
  const groupIds = input.groups.map(group => group.groupId);
  const declaredIds = input.groups.flatMap(group => [group.groupId, group.starterTaskId]);
  if (
    new Set(declaredIds).size !== declaredIds.length
    || project.tasks.directIds.length !== groupIds.length
    || project.tasks.allIds.length !== declaredIds.length
    || declaredIds.some(id => !project.tasks.allIds.includes(id))
  ) return failure("unexpected_structure");
  if (project.tasks.directIds.some((id, index) => id !== groupIds[index])) {
    return failure("wrong_sibling_order");
  }

  for (const declared of input.groups) {
    const verification = verifyGroupAndStarter(input.projectId, declared, false);
    if (!verification.success) return verification;
  }
  return { success: true };
}

export function verifySkeletonReplay(input: {
  projectId: string;
  folderId: string;
  projectReadback: CreatedProjectVerificationReadResult;
  groups: SkeletonGroupVerificationInput[];
}):
  | {
      success: true;
      current: {
        projectName: string;
        projectType: "parallel" | "sequential";
        groups: Array<{ index: number; groupName: string; starterName: string }>;
      };
    }
  | SkeletonVerificationFailure {
  if (!input.projectReadback.success) return failure("readback_failed");
  const project = input.projectReadback.value.project;
  if (project.id !== input.projectId) return failure("wrong_identity");
  if (project.folder?.id !== input.folderId) return failure("wrong_folder");
  if (project.kind !== "standard") return failure("wrong_object_type");
  if (input.groups.length < 1 || input.groups.length > MAX_SKELETON_GROUPS) {
    return failure("unexpected_structure");
  }

  const siblingPositions = input.groups.map(group => project.tasks.directIds.indexOf(group.groupId));
  if (siblingPositions.some(position => position < 0)) return failure("wrong_project");
  if (siblingPositions.some((position, index) => index > 0 && position <= siblingPositions[index - 1]!)) {
    return failure("wrong_sibling_order");
  }

  const currentGroups: Array<{ index: number; groupName: string; starterName: string }> = [];
  for (const declared of input.groups) {
    const verification = verifyGroupAndStarter(input.projectId, declared, true);
    if (!verification.success) return verification;
    currentGroups.push({
      index: declared.index,
      groupName: verification.group.name,
      starterName: verification.starter.name,
    });
  }

  return {
    success: true,
    current: {
      projectName: project.name,
      projectType: project.sequential ? "sequential" : "parallel",
      groups: currentGroups,
    },
  };
}

type SkeletonGroupVerificationInput = {
  index: number;
  groupId: string;
  starterTaskId: string;
  groupReadback: CreatedTaskVerificationReadResult;
  starterReadback: CreatedTaskVerificationReadResult;
};

function verifyGroupAndStarter(
  projectId: string,
  declared: SkeletonGroupVerificationInput,
  allowAdditionalChildren: boolean,
):
  | { success: true; group: TaskView; starter: TaskView }
  | SkeletonVerificationFailure {
  const group = exactTask(declared.groupReadback, declared.groupId);
  if (!group.success) return group;
  if (group.task.kind !== "action_group" || group.task.hierarchy.sequential) {
    return failure("wrong_group_type");
  }
  if (group.task.project?.id !== projectId || group.task.hierarchy.parentId !== projectId) {
    return failure("wrong_project");
  }
  if (allowAdditionalChildren) {
    if (!group.task.hierarchy.childIds.includes(declared.starterTaskId)) return failure("wrong_parent");
  } else if (
    group.task.hierarchy.childIds.length !== 1
    || group.task.hierarchy.childIds[0] !== declared.starterTaskId
  ) {
    return failure("unexpected_structure");
  }

  const starter = exactTask(declared.starterReadback, declared.starterTaskId);
  if (!starter.success) return starter;
  if (starter.task.kind !== "action") return failure("wrong_object_type");
  if (starter.task.project?.id !== projectId) return failure("wrong_project");
  if (starter.task.hierarchy.parentId !== declared.groupId) return failure("wrong_parent");
  return { success: true, group: group.task, starter: starter.task };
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
