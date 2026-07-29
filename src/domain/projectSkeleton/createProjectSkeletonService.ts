import type { CreateTaskLedger } from "../taskCreation/createTaskLedger.js";
import type { CanonicalCreateTaskPayloadV2 } from "../taskCreation/createTaskSchemas.js";
import type { FolderFactsResolution } from "../folder/folderFacts.js";
import type { SameFolderProjectNameConflictResult } from "../folder/sameFolderProjectNameConflict.js";
import type { CreateProjectInFolderResult } from "../../tools/primitives/createProjectInFolder.js";
import type { CreatedProjectVerificationReadResult } from "../../tools/primitives/readCreatedProjectForVerification.js";
import type { CreateTaskInProjectResult } from "../../tools/primitives/createTaskInProject.js";
import type { CreatedTaskVerificationReadResult } from "../../tools/primitives/readCreatedTaskForVerification.js";
import type { CreateStarterActionUnderCandidateResult } from "../../tools/primitives/createStarterActionUnderCandidate.js";
import { verifyProjectCreation } from "./projectCreationVerifier.js";
import {
  canonicalizeProjectSkeletonInput,
  fingerprintProjectSkeletonPayload,
  hashProjectSkeletonIdempotencyKey,
  type CanonicalProjectSkeletonPayload,
} from "./createProjectSkeletonCanonicalizer.js";
import { skeletonFailure } from "./createProjectSkeletonErrors.js";
import {
  ProjectSkeletonLedger,
  type ProjectSkeletonLedgerRecord,
} from "./createProjectSkeletonLedger.js";
import {
  createProjectSkeletonInputSchema,
  type CreateProjectSkeletonResult,
} from "./createProjectSkeletonSchemas.js";
import {
  verifyActionGroupAfterStarter,
  verifyGroupCandidate,
  verifyInitialSkeletonFinalization,
  verifySkeletonReplay,
  verifyStarterAction,
} from "./projectSkeletonVerifier.js";

type ProjectTaskPayload = CanonicalCreateTaskPayloadV2 & {
  destination: { kind: "project"; projectId: string };
};

export type ProjectSkeletonServiceDependencies = {
  ledger: ProjectSkeletonLedger;
  mutationLock: Pick<CreateTaskLedger, "withGlobalLock">;
  resolveFolderFacts: (folderId: string) => Promise<FolderFactsResolution>;
  readProjectNameConflict: (input: {
    folderId: string;
    projectName: string;
  }) => Promise<SameFolderProjectNameConflictResult>;
  createProject: (input: {
    name: string;
    folderId: string;
    projectType: "parallel" | "sequential";
  }) => Promise<CreateProjectInFolderResult>;
  readProject: (projectId: string) => Promise<CreatedProjectVerificationReadResult>;
  createTaskInProject: (payload: ProjectTaskPayload) => Promise<CreateTaskInProjectResult>;
  createStarterUnderCandidate: (input: {
    name: string;
    candidateTaskId: string;
    projectId: string;
  }) => Promise<CreateStarterActionUnderCandidateResult>;
  readTask: (taskId: string) => Promise<CreatedTaskVerificationReadResult>;
};

export class ProjectSkeletonService {
  constructor(private readonly dependencies: ProjectSkeletonServiceDependencies) {}

  async execute(input: unknown): Promise<CreateProjectSkeletonResult> {
    const parsed = createProjectSkeletonInputSchema.safeParse(input);
    if (!parsed.success) {
      return skeletonFailure("invalid_arguments", "The Skeleton request does not match the strict contract.", false, true);
    }
    if (parsed.data.groups.length > 2) {
      return skeletonFailure(
        "s3_scope_supports_at_most_two_groups",
        "S3 supports one or two Action Groups; capacity up to five begins in S4.",
        false,
        true,
      );
    }

    const payload = canonicalizeProjectSkeletonInput(parsed.data);
    const payloadHash = fingerprintProjectSkeletonPayload(payload);
    const keyHash = hashProjectSkeletonIdempotencyKey(parsed.data.idempotencyKey);
    const existing = await this.dependencies.ledger.read(keyHash);
    if (existing !== null && existing.payloadHash !== payloadHash) {
      return skeletonFailure(
        "idempotency_conflict",
        "The idempotency key is already bound to a different Skeleton payload.",
        this.recordMayHaveWritten(existing),
        false,
      );
    }

    return this.dependencies.mutationLock.withGlobalLock(async () => {
      const lockedRecord = await this.dependencies.ledger.read(keyHash);
      if (lockedRecord !== null) {
        if (lockedRecord.payloadHash !== payloadHash) {
          return skeletonFailure(
            "idempotency_conflict",
            "The idempotency key was concurrently bound to a different Skeleton payload.",
            this.recordMayHaveWritten(lockedRecord),
            false,
          );
        }
        if (lockedRecord.state === "verified") {
          return this.replayVerified(lockedRecord, payload, parsed.data.idempotencyKey);
        }
        if (this.unrecoverableDispatch(lockedRecord)) {
          return skeletonFailure(
            "outcome_uncertain",
            "A previous dispatch may have written an object without preserving a canonical identity.",
            true,
            false,
            await this.verifiedProgress(lockedRecord, payload),
          );
        }
        if (lockedRecord.project.projectId === undefined) {
          const preflight = await this.preflight(payload);
          if (preflight !== null) return preflight;
        }
        return this.runOperation(lockedRecord, payload, parsed.data.idempotencyKey);
      }

      const preflight = await this.preflight(payload);
      if (preflight !== null) return preflight;
      const reserved = await this.dependencies.ledger.reserve(keyHash, payloadHash, payload.groups.length);
      return this.runOperation(reserved, payload, parsed.data.idempotencyKey);
    });
  }

  private async preflight(payload: CanonicalProjectSkeletonPayload): Promise<CreateProjectSkeletonResult | null> {
    const folder = await this.dependencies.resolveFolderFacts(payload.destination.folderId);
    if (!folder.success) {
      return skeletonFailure(
        "folder_not_eligible",
        `The canonical Folder failed fresh eligibility checks: ${folder.reason}.`,
        false,
        true,
      );
    }
    const conflict = await this.dependencies.readProjectNameConflict({
      folderId: payload.destination.folderId,
      projectName: payload.name,
    });
    if (!conflict.success) {
      return skeletonFailure(
        "folder_not_eligible",
        `The exact same-Folder Project conflict check failed: ${conflict.reason}.`,
        false,
        true,
      );
    }
    if (conflict.conflict) {
      return skeletonFailure(
        "project_name_conflict",
        "An exact-name Project already exists directly in the target Folder.",
        false,
        true,
      );
    }
    return null;
  }

  private async runOperation(
    record: ProjectSkeletonLedgerRecord,
    payload: CanonicalProjectSkeletonPayload,
    idempotencyKey: string,
  ): Promise<CreateProjectSkeletonResult> {
    record = await this.update(record, current => {
      current.state = "running";
      current.resultCode = undefined;
      return current;
    });

    const projectResult = await this.ensureProject(record, payload);
    if (!projectResult.success) return projectResult.result;
    record = projectResult.record;
    const projectId = projectResult.projectId;

    const verifiedGroups: Array<{ index: number; groupId: string; starterId: string }> = [];
    for (let index = 0; index < payload.groups.length; index += 1) {
      const candidateResult = await this.ensureGroupCandidate(record, payload, projectId, index);
      if (!candidateResult.success) return candidateResult.result;
      record = candidateResult.record;
      const groupId = candidateResult.groupId;

      const starterResult = await this.ensureStarter(record, payload, projectId, groupId, index);
      if (!starterResult.success) return starterResult.result;
      record = starterResult.record;
      const starterId = starterResult.starterId;

      const groupResult = await this.ensureVerifiedGroup(record, payload, projectId, groupId, starterId, index);
      if (!groupResult.success) return groupResult.result;
      record = groupResult.record;
      verifiedGroups.push({ index, groupId, starterId });
    }

    const projectReadback = await this.dependencies.readProject(projectId);
    const finalizationGroups = await Promise.all(verifiedGroups.map(async group => ({
      index: group.index,
      groupId: group.groupId,
      starterTaskId: group.starterId,
      groupReadback: await this.dependencies.readTask(group.groupId),
      starterReadback: await this.dependencies.readTask(group.starterId),
    })));
    const finalization = verifyInitialSkeletonFinalization({
      projectId,
      folderId: payload.destination.folderId,
      projectType: payload.projectType,
      projectReadback,
      groups: finalizationGroups,
    });
    if (!finalization.success) {
      await this.fail(record, "partial", `initial_finalization.${finalization.code}`);
      return skeletonFailure(
        "verification_failed",
        "The written objects did not satisfy initial fixed-Skeleton finalization.",
        true,
        false,
        await this.verifiedProgress(record, payload),
      );
    }

    record = await this.update(record, current => {
      current.state = "verified";
      current.resultCode = "success";
      return current;
    });
    return this.successResponse(record, payload, idempotencyKey, false);
  }

  private async ensureProject(
    record: ProjectSkeletonLedgerRecord,
    payload: CanonicalProjectSkeletonPayload,
  ): Promise<
    | { success: true; record: ProjectSkeletonLedgerRecord; projectId: string }
    | { success: false; result: CreateProjectSkeletonResult }
  > {
    if (record.project.state === "verified" && record.project.projectId !== undefined) {
      return { success: true, record, projectId: record.project.projectId };
    }
    if (record.project.state === "written" && record.project.projectId !== undefined) {
      return this.verifyExistingProject(record, payload, record.project.projectId);
    }
    if (record.project.dispatchStarted && record.project.projectId === undefined) {
      await this.fail(record, "uncertain", "project.outcome_uncertain");
      return { success: false, result: skeletonFailure("outcome_uncertain", "Project creation may have occurred without a canonical identity.", true, false) };
    }

    record = await this.update(record, current => {
      current.project = { state: "pending", dispatchStarted: true };
      return current;
    });
    let primitive: CreateProjectInFolderResult;
    try {
      primitive = await this.dependencies.createProject({
        name: payload.name,
        folderId: payload.destination.folderId,
        projectType: payload.projectType,
      });
    } catch {
      await this.fail(record, "uncertain", "project.executor_failure", current => {
        current.project.state = "uncertain";
      });
      return { success: false, result: skeletonFailure("outcome_uncertain", "Project creation ended with an unknown outcome.", true, false) };
    }
    if (!primitive.success) {
      if (primitive.projectId !== undefined) {
        record = await this.update(record, current => {
          current.project = { state: "written", dispatchStarted: true, projectId: primitive.projectId };
          return current;
        });
        return this.verifyExistingProject(record, payload, primitive.projectId);
      }
      if (primitive.phase === "prewrite") {
        await this.fail(record, "failed", `project.prewrite.${primitive.errorCategory}`, current => {
          current.project = { state: "failed", dispatchStarted: false };
        });
        return { success: false, result: skeletonFailure("write_failed", "Project creation was rejected before write.", false, true) };
      }
      await this.fail(record, "uncertain", "project.outcome_uncertain", current => {
        current.project.state = "uncertain";
      });
      return { success: false, result: skeletonFailure("outcome_uncertain", "Project creation may have occurred without a canonical identity.", true, false) };
    }
    record = await this.update(record, current => {
      current.project = { state: "written", dispatchStarted: true, projectId: primitive.project.id };
      return current;
    });
    return this.verifyExistingProject(record, payload, primitive.project.id);
  }

  private async verifyExistingProject(
    record: ProjectSkeletonLedgerRecord,
    payload: CanonicalProjectSkeletonPayload,
    projectId: string,
  ): Promise<
    | { success: true; record: ProjectSkeletonLedgerRecord; projectId: string }
    | { success: false; result: CreateProjectSkeletonResult }
  > {
    const readback = await this.dependencies.readProject(projectId);
    const verification = verifyProjectCreation({
      id: projectId,
      name: payload.name,
      folderId: payload.destination.folderId,
      projectType: payload.projectType,
    }, readback);
    if (!verification.success) {
      await this.fail(record, "partial", `project.verification.${verification.code}`, current => {
        current.project.state = verification.code === "readback_failed" ? "uncertain" : "failed";
      });
      return {
        success: false,
        result: skeletonFailure("partial_success", "A Project may exist, but exact Project verification failed.", true, false),
      };
    }
    record = await this.update(record, current => {
      current.project = { state: "verified", dispatchStarted: true, projectId };
      return current;
    });
    return { success: true, record, projectId };
  }

  private async ensureGroupCandidate(
    record: ProjectSkeletonLedgerRecord,
    payload: CanonicalProjectSkeletonPayload,
    projectId: string,
    index: number,
  ): Promise<
    | { success: true; record: ProjectSkeletonLedgerRecord; groupId: string }
    | { success: false; result: CreateProjectSkeletonResult }
  > {
    const slot = record.groups[index]!;
    if (slot.candidateTaskId !== undefined) {
      if (slot.candidateVerified) return { success: true, record, groupId: slot.candidateTaskId };
      const verification = verifyGroupCandidate(
        { id: slot.candidateTaskId, name: payload.groups[index]!.name, projectId },
        await this.dependencies.readTask(slot.candidateTaskId),
      );
      if (!verification.success) {
        await this.fail(record, "partial", `group.candidate_verification.${verification.code}`, current => {
          current.groups[index]!.state = verification.code === "readback_failed" ? "uncertain" : "failed";
        });
        return { success: false, result: skeletonFailure("partial_success", "The Group candidate exists but could not be verified.", true, false, await this.verifiedProgress(record, payload)) };
      }
      record = await this.update(record, current => {
        current.groups[index]!.state = "candidate_written";
        current.groups[index]!.candidateVerified = true;
        return current;
      });
      return { success: true, record, groupId: slot.candidateTaskId };
    }
    if (slot.candidateDispatchStarted) {
      await this.fail(record, "uncertain", "group.candidate_outcome_uncertain", current => {
        current.groups[index]!.state = "uncertain";
      });
      return { success: false, result: skeletonFailure("outcome_uncertain", "Group candidate creation may have occurred without a canonical identity.", true, false, await this.verifiedProgress(record, payload)) };
    }

    record = await this.update(record, current => {
      const group = current.groups[index]!;
      group.state = "pending";
      group.candidateDispatchStarted = true;
      group.candidateVerified = false;
      return current;
    });
    let primitive: CreateTaskInProjectResult;
    try {
      primitive = await this.dependencies.createTaskInProject(taskPayload(payload.groups[index]!.name, projectId));
    } catch {
      await this.fail(record, "uncertain", "group.candidate_executor_failure", current => {
        current.groups[index]!.state = "uncertain";
      });
      return { success: false, result: skeletonFailure("outcome_uncertain", "Group candidate creation ended with an unknown outcome.", true, false, await this.verifiedProgress(record, payload)) };
    }
    if (!primitive.success) {
      if (primitive.taskId !== undefined) {
        record = await this.update(record, current => {
          current.groups[index]!.state = "candidate_written";
          current.groups[index]!.candidateTaskId = primitive.taskId;
          return current;
        });
        return this.ensureGroupCandidate(record, payload, projectId, index);
      }
      if (primitive.phase === "prewrite") {
        await this.fail(record, "partial", `group.candidate_prewrite.${primitive.errorCategory}`, current => {
          current.groups[index]!.state = "failed";
          current.groups[index]!.candidateDispatchStarted = false;
        });
        return { success: false, result: skeletonFailure("partial_success", "The verified Project exists, but Group candidate creation was rejected before write.", true, false, await this.verifiedProgress(record, payload)) };
      }
      await this.fail(record, "uncertain", "group.candidate_outcome_uncertain", current => {
        current.groups[index]!.state = "uncertain";
      });
      return { success: false, result: skeletonFailure("outcome_uncertain", "Group candidate creation may have occurred without a canonical identity.", true, false, await this.verifiedProgress(record, payload)) };
    }
    record = await this.update(record, current => {
      current.groups[index]!.state = "candidate_written";
      current.groups[index]!.candidateTaskId = primitive.taskId;
      return current;
    });
    return this.ensureGroupCandidate(record, payload, projectId, index);
  }

  private async ensureStarter(
    record: ProjectSkeletonLedgerRecord,
    payload: CanonicalProjectSkeletonPayload,
    projectId: string,
    groupId: string,
    index: number,
  ): Promise<
    | { success: true; record: ProjectSkeletonLedgerRecord; starterId: string }
    | { success: false; result: CreateProjectSkeletonResult }
  > {
    const slot = record.groups[index]!.starter;
    if (slot.state === "verified" && slot.taskId !== undefined) {
      return { success: true, record, starterId: slot.taskId };
    }
    if (slot.taskId !== undefined) {
      const verification = verifyStarterAction({
        id: slot.taskId,
        name: payload.groups[index]!.starterAction.name,
        projectId,
        parentTaskId: groupId,
      }, await this.dependencies.readTask(slot.taskId));
      if (!verification.success) {
        await this.fail(record, "partial", `starter.verification.${verification.code}`, current => {
          current.groups[index]!.starter.state = verification.code === "readback_failed" ? "uncertain" : "failed";
        });
        return { success: false, result: skeletonFailure("partial_success", "The starter may exist, but exact verification failed.", true, false, await this.verifiedProgress(record, payload)) };
      }
      record = await this.update(record, current => {
        current.groups[index]!.starter.state = "verified";
        return current;
      });
      return { success: true, record, starterId: slot.taskId };
    }
    if (slot.dispatchStarted) {
      await this.fail(record, "uncertain", "starter.outcome_uncertain", current => {
        current.groups[index]!.starter.state = "uncertain";
      });
      return { success: false, result: skeletonFailure("outcome_uncertain", "Starter creation may have occurred without a canonical identity.", true, false, await this.verifiedProgress(record, payload)) };
    }

    record = await this.update(record, current => {
      current.groups[index]!.starter = { state: "pending", dispatchStarted: true };
      return current;
    });
    let primitive: CreateStarterActionUnderCandidateResult;
    try {
      primitive = await this.dependencies.createStarterUnderCandidate({
        name: payload.groups[index]!.starterAction.name,
        candidateTaskId: groupId,
        projectId,
      });
    } catch {
      await this.fail(record, "uncertain", "starter.executor_failure", current => {
        current.groups[index]!.starter.state = "uncertain";
      });
      return { success: false, result: skeletonFailure("outcome_uncertain", "Starter creation ended with an unknown outcome.", true, false, await this.verifiedProgress(record, payload)) };
    }
    if (!primitive.success) {
      if (primitive.taskId !== undefined) {
        record = await this.update(record, current => {
          current.groups[index]!.starter = { state: "written", dispatchStarted: true, taskId: primitive.taskId };
          return current;
        });
        return this.ensureStarter(record, payload, projectId, groupId, index);
      }
      if (primitive.phase === "prewrite") {
        await this.fail(record, "partial", `starter.prewrite.${primitive.errorCategory}`, current => {
          current.groups[index]!.starter = { state: "failed", dispatchStarted: false };
        });
        return { success: false, result: skeletonFailure("partial_success", "The Group candidate exists, but starter creation was rejected before write.", true, false, await this.verifiedProgress(record, payload)) };
      }
      await this.fail(record, "uncertain", "starter.outcome_uncertain", current => {
        current.groups[index]!.starter.state = "uncertain";
      });
      return { success: false, result: skeletonFailure("outcome_uncertain", "Starter creation may have occurred without a canonical identity.", true, false, await this.verifiedProgress(record, payload)) };
    }
    record = await this.update(record, current => {
      current.groups[index]!.starter = { state: "written", dispatchStarted: true, taskId: primitive.taskId };
      return current;
    });
    return this.ensureStarter(record, payload, projectId, groupId, index);
  }

  private async ensureVerifiedGroup(
    record: ProjectSkeletonLedgerRecord,
    payload: CanonicalProjectSkeletonPayload,
    projectId: string,
    groupId: string,
    starterId: string,
    index: number,
  ): Promise<
    | { success: true; record: ProjectSkeletonLedgerRecord }
    | { success: false; result: CreateProjectSkeletonResult }
  > {
    if (record.groups[index]!.state === "verified_as_group") return { success: true, record };
    const verification = verifyActionGroupAfterStarter({
      id: groupId,
      name: payload.groups[index]!.name,
      projectId,
      starterTaskId: starterId,
    }, await this.dependencies.readTask(groupId));
    if (!verification.success) {
      await this.fail(record, "partial", `group.verification.${verification.code}`, current => {
        current.groups[index]!.state = verification.code === "readback_failed" ? "uncertain" : "failed";
      });
      return { success: false, result: skeletonFailure("partial_success", "The starter was verified, but its parent was not a verified parallel Action Group.", true, false, await this.verifiedProgress(record, payload)) };
    }
    record = await this.update(record, current => {
      current.groups[index]!.state = "verified_as_group";
      return current;
    });
    return { success: true, record };
  }

  private async replayVerified(
    record: ProjectSkeletonLedgerRecord,
    payload: CanonicalProjectSkeletonPayload,
    idempotencyKey: string,
  ): Promise<CreateProjectSkeletonResult> {
    const projectId = record.project.projectId;
    const recordedGroups = record.groups.map(group => ({
      index: group.index,
      groupId: group.candidateTaskId,
      starterId: group.starter.taskId,
    }));
    if (
      projectId === undefined
      || recordedGroups.some(group => group.groupId === undefined || group.starterId === undefined)
    ) {
      return skeletonFailure("write_disabled", "The verified Skeleton Ledger record is incomplete.", true, false);
    }
    const projectReadback = await this.dependencies.readProject(projectId);
    const replayGroups = await Promise.all(recordedGroups.map(async group => ({
      index: group.index,
      groupId: group.groupId!,
      starterTaskId: group.starterId!,
      groupReadback: await this.dependencies.readTask(group.groupId!),
      starterReadback: await this.dependencies.readTask(group.starterId!),
    })));
    const replay = verifySkeletonReplay({
      projectId,
      folderId: payload.destination.folderId,
      projectReadback,
      groups: replayGroups,
    });
    if (!replay.success) {
      return skeletonFailure("replay_target_unavailable", "The recorded Skeleton identities or ancestry could not be verified.", true, false);
    }
    return {
      success: true,
      operation: { idempotencyKey, replayed: true },
      project: {
        id: projectId,
        name: replay.current.projectName,
        folderId: payload.destination.folderId,
        projectType: replay.current.projectType,
        verified: true as const,
      },
      groups: replay.current.groups.map(current => ({
        index: current.index,
        id: recordedGroups[current.index]!.groupId!,
        name: current.groupName,
        verified: true,
        starterAction: {
          id: recordedGroups[current.index]!.starterId!,
          name: current.starterName,
          verified: true as const,
        },
      })),
      partial: false,
    };
  }

  private successResponse(
    record: ProjectSkeletonLedgerRecord,
    payload: CanonicalProjectSkeletonPayload,
    idempotencyKey: string,
    replayed: boolean,
  ): CreateProjectSkeletonResult {
    const projectId = record.project.projectId!;
    return {
      success: true,
      operation: { idempotencyKey, replayed },
      project: {
        id: projectId,
        name: payload.name,
        folderId: payload.destination.folderId,
        projectType: payload.projectType,
        verified: true,
      },
      groups: record.groups.map((group, index) => ({
        index,
        id: group.candidateTaskId!,
        name: payload.groups[index]!.name,
        verified: true,
        starterAction: {
          id: group.starter.taskId!,
          name: payload.groups[index]!.starterAction.name,
          verified: true,
        },
      })),
      partial: false,
    };
  }

  private async verifiedProgress(
    record: ProjectSkeletonLedgerRecord,
    payload: CanonicalProjectSkeletonPayload,
  ): Promise<NonNullable<Extract<CreateProjectSkeletonResult, { success: false }>["progress"]> | undefined> {
    if (record.project.state !== "verified" || record.project.projectId === undefined) return undefined;
    const progress: NonNullable<Extract<CreateProjectSkeletonResult, { success: false }>["progress"]> = {
      project: {
        id: record.project.projectId,
        name: payload.name,
        folderId: payload.destination.folderId,
        projectType: payload.projectType,
        verified: true,
      },
    };
    const groups = record.groups.flatMap((group, index) => (
      group.state === "verified_as_group"
      && group.candidateTaskId !== undefined
      && group.starter.taskId !== undefined
        ? [{
        index,
        id: group.candidateTaskId,
        name: payload.groups[index]!.name,
        verified: true as const,
        starterAction: {
          id: group.starter.taskId,
          name: payload.groups[index]!.starterAction.name,
          verified: true as const,
        },
      }]
        : []
    ));
    if (groups.length > 0) progress.groups = groups;
    return progress;
  }

  private unrecoverableDispatch(record: ProjectSkeletonLedgerRecord): boolean {
    if (record.project.dispatchStarted && record.project.projectId === undefined && record.project.state !== "failed") return true;
    if (record.groups.length === 0) return true;
    return record.groups.some(group => (
      (group.candidateDispatchStarted && group.candidateTaskId === undefined && group.state !== "failed")
      || (
        group.starter.dispatchStarted
        && group.starter.taskId === undefined
        && group.starter.state !== "failed"
      )
    ));
  }

  private recordMayHaveWritten(record: ProjectSkeletonLedgerRecord): boolean {
    return record.project.dispatchStarted
      || record.project.projectId !== undefined
      || record.groups.some(group => (
        group.candidateDispatchStarted
        || group.candidateTaskId !== undefined
        || group.starter.dispatchStarted
        || group.starter.taskId !== undefined
      ));
  }

  private async update(
    record: ProjectSkeletonLedgerRecord,
    updater: (current: ProjectSkeletonLedgerRecord) => ProjectSkeletonLedgerRecord,
  ): Promise<ProjectSkeletonLedgerRecord> {
    return this.dependencies.ledger.update(record.keyHash, updater);
  }

  private async fail(
    record: ProjectSkeletonLedgerRecord,
    state: "partial" | "failed" | "uncertain",
    resultCode: string,
    mutate?: (current: ProjectSkeletonLedgerRecord) => void,
  ): Promise<ProjectSkeletonLedgerRecord> {
    return this.update(record, current => {
      current.state = state;
      current.resultCode = resultCode;
      mutate?.(current);
      return current;
    });
  }
}

function taskPayload(name: string, projectId: string): ProjectTaskPayload {
  return {
    name,
    note: "",
    plannedDate: null,
    dueDate: null,
    deferDate: null,
    flagged: false,
    estimatedMinutes: null,
    destination: { kind: "project", projectId },
  };
}

export const _testExports = { taskPayload };
