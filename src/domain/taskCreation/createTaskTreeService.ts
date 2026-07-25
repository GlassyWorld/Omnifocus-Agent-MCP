/**
 * Phase 2 internal-only orchestrator. There is deliberately no Tool handler,
 * registration import, feature flag, default JXA executor, or real reader.
 */
import { CreateTaskOperationError } from "./createTaskErrors.js";
import {
  createTreeLedgerNodeEvidence,
  fingerprintCreateTaskTreePlan,
} from "./createTaskTreeCanonicalizer.js";
import {
  classifyTreeCrashRecovery,
  type TreeCrashRecoveryDecision,
} from "./createTaskTreeCrashRecovery.js";
import {
  CreateTaskTreeLedger,
  RETRYABLE_TREE_PREWRITE_REASONS,
  aggregateTreeLedgerEvidence,
  type TreeTaskLedgerNodeRecord,
  type TreeTaskLedgerRecord,
} from "./createTaskTreeLedger.js";
import type {
  TreeNodePlacement,
  TreeNodePrimitiveRequest,
  TreeNodePrimitiveResult,
} from "./createTaskTreeNodePrimitive.js";
import {
  parseTreeTaskObservation,
  type TreeTaskObservation,
  type TreeTaskObservationReader,
} from "./createTaskTreeObservation.js";
import { deriveVerifiedBatchParentPlacement } from "./createTaskTreeProvenance.js";
import {
  calculateReadOnlyTreeRecovery,
  type TreeReadOnlyObservation,
} from "./createTaskTreeReplay.js";
import type { TreeExecutionPlan, TreeExecutionPlanNode } from "./createTaskTreeTopology.js";
import {
  verifyFullCreatedTree,
  verifyTreeGroupFormed,
  verifyTreeNodeFields,
  verifyTreeParentStructure,
  type TreeExpectedNodePlacement,
  type TreeVerificationFailureScope,
  type TreeVerificationResult,
} from "./createTaskTreeVerifier.js";

export type TreeServiceCheckpoint =
  | "after_reservation"
  | "after_batch_writing"
  | "after_mutation_dispatched"
  | "after_primitive_return"
  | "after_task_created"
  | "after_field_verified"
  | "before_final_verification"
  | "after_verified";

export type TreePreflightResult =
  | { success: true }
  | { success: false; reason: string; retryable: boolean };

export interface CreateTaskTreeServiceDependencies {
  ledger: CreateTaskTreeLedger;
  primitive(request: TreeNodePrimitiveRequest): Promise<TreeNodePrimitiveResult>;
  observationReader: TreeTaskObservationReader;
  preflight(plan: TreeExecutionPlan): Promise<TreePreflightResult>;
  now?: () => Date;
  checkpoint?: (checkpoint: TreeServiceCheckpoint, ordinal?: number) => void | Promise<void>;
}

export interface CreateTaskTreeExecutionRequest {
  keyHash: string;
  payloadHash: string;
  plan: TreeExecutionPlan;
  expectedProjectId: string | null;
  signal?: AbortSignal;
}

export interface TreeInternalNodeEvidence {
  ordinal: number;
  state: TreeTaskLedgerNodeRecord["state"];
  taskId?: string;
}

export interface CreateTaskTreeInternalResult {
  status:
    | "verified"
    | "verification_failed"
    | "partial_success"
    | "outcome_unknown"
    | "retryable_validation_error"
    | "terminal_prewrite_error"
    | "aborted_prewrite";
  replayed: boolean;
  reportComplete: boolean;
  mayHaveWritten: boolean;
  retrySafe: boolean;
  failureScope?: TreeVerificationFailureScope;
  failedOrdinal?: number;
  affectedOrdinals?: number[];
  nodes: TreeInternalNodeEvidence[];
  notAttemptedOrdinals: number[];
  warnings: string[];
}

export class CreateTaskTreeService {
  private readonly now: () => Date;

  constructor(private readonly dependencies: CreateTaskTreeServiceDependencies) {
    this.now = dependencies.now ?? (() => new Date());
  }

  async execute(request: CreateTaskTreeExecutionRequest): Promise<CreateTaskTreeInternalResult> {
    this.assertRequestFingerprint(request);
    return this.dependencies.ledger.withGlobalLock(async () => {
      const before = await this.dependencies.ledger.read(request.keyHash);
      const reserved = await this.dependencies.ledger.reserve(
        request.keyHash,
        request.payloadHash,
        createTreeLedgerNodeEvidence(request.plan),
      );
      await this.checkpoint("after_reservation");

      if (before !== null) return this.handleExisting(request, reserved);
      if (request.signal?.aborted) return this.result(reserved, "aborted_prewrite", false);
      return this.executeReserved(request, reserved);
    });
  }

  private async handleExisting(
    request: CreateTaskTreeExecutionRequest,
    record: TreeTaskLedgerRecord,
  ): Promise<CreateTaskTreeInternalResult> {
    const decision = classifyTreeCrashRecovery(record);
    if (decision.action === "resume_mutation") {
      if (request.signal?.aborted) return this.result(record, "aborted_prewrite", true);
      return this.executeReserved(request, record);
    }
    if (decision.action === "verified_replay") return this.replayVerified(request, record);
    if (decision.action === "read_only_verification") {
      return this.recoverVerification(request, record);
    }
    if (decision.action === "terminal_replay") return this.resultFromRecord(record, true);
    return this.normalizeCrash(request, record, decision);
  }

  private async executeReserved(
    request: CreateTaskTreeExecutionRequest,
    record: TreeTaskLedgerRecord,
  ): Promise<CreateTaskTreeInternalResult> {
    const preflight = await this.dependencies.preflight(request.plan);
    if (!preflight.success) {
      const state = preflight.retryable
        ? "retryable_validation_error" as const
        : "terminal_prewrite_error" as const;
      const next = await this.dependencies.ledger.transitionBatch(request.keyHash, state, {
        resultCode: preflight.reason,
      });
      return this.resultFromRecord(next, record.state !== "reserved");
    }
    if (request.signal?.aborted) return this.result(record, "aborted_prewrite", false);

    let retryDispatchedOrdinal: number | null = null;
    if (record.state === "retryable_validation_error") {
      const failed = record.nodes.find(node => node.state === "prewrite_failed");
      if (failed !== undefined) {
        await this.dependencies.ledger.retryPrewriteNode(
          request.keyHash,
          request.payloadHash,
          failed.ordinal,
        );
        retryDispatchedOrdinal = failed.ordinal;
      } else {
        await this.dependencies.ledger.transitionBatch(request.keyHash, "writing");
      }
    } else {
      await this.dependencies.ledger.transitionBatch(request.keyHash, "writing");
    }
    await this.checkpoint("after_batch_writing");

    for (const node of request.plan.nodes) {
      const current = await this.requireRecord(request.keyHash);
      if (current.nodes[node.ordinal].state !== "pending"
        && retryDispatchedOrdinal !== node.ordinal) continue;
      if (request.signal?.aborted && retryDispatchedOrdinal === null) {
        if (!current.nodes.some(item => item.taskId !== undefined)) {
          const aborted = await this.dependencies.ledger.transitionBatch(
            request.keyHash,
            "terminal_prewrite_error",
            { resultCode: "client_aborted_before_dispatch" },
          );
          return this.result(aborted, "aborted_prewrite", false);
        }
        return this.stopAfterCurrentNode(request, current, []);
      }

      if (retryDispatchedOrdinal !== node.ordinal) {
        await this.dependencies.ledger.transitionNode(
          request.keyHash,
          node.ordinal,
          "mutation_dispatched",
        );
      }
      await this.checkpoint("after_mutation_dispatched", node.ordinal);
      let primitiveResult: TreeNodePrimitiveResult;
      try {
        primitiveResult = await this.dependencies.primitive({
          ...this.nodeFields(node),
          placement: await this.primitivePlacement(request, node),
        });
      } catch {
        primitiveResult = { success: false, phase: "unknown", errorCategory: "unknown" };
      }
      await this.checkpoint("after_primitive_return", node.ordinal);

      const stopped = await this.checkpointPrimitiveResult(request, node, primitiveResult);
      if (stopped !== null) return stopped;
      const fieldResult = await this.verifyCreatedNode(request, node);
      if (fieldResult !== null) return fieldResult;
      await this.checkpoint("after_field_verified", node.ordinal);

      const structureResult = await this.advanceParentStructure(request, node);
      if (structureResult !== null) return structureResult;
      if (request.signal?.aborted) {
        const afterCurrent = await this.requireRecord(request.keyHash);
        if (afterCurrent.nodes.some(item => item.state === "pending")) {
          return this.stopAfterCurrentNode(request, afterCurrent, []);
        }
      }
    }

    await this.checkpoint("before_final_verification");
    return this.finalVerification(request);
  }

  private async checkpointPrimitiveResult(
    request: CreateTaskTreeExecutionRequest,
    node: TreeExecutionPlanNode,
    primitive: TreeNodePrimitiveResult,
  ): Promise<CreateTaskTreeInternalResult | null> {
    if (!primitive.success && primitive.phase === "prewrite") {
      await this.dependencies.ledger.transitionNode(request.keyHash, node.ordinal, "prewrite_failed", {
        resultCode: primitive.reason ?? primitive.errorCategory,
      });
      const current = await this.requireRecord(request.keyHash);
      if (current.nodes.some(item => item.taskId !== undefined)) {
        await this.markPendingNotAttempted(request.keyHash);
        const partial = await this.dependencies.ledger.transitionBatch(
          request.keyHash,
          "partial_success",
          { resultCode: "partial_success.prewrite_after_created_prefix" },
        );
        return this.result(partial, "partial_success", false, {
          failureScope: "node",
          failedOrdinal: node.ordinal,
          affectedOrdinals: [node.ordinal],
          warnings: this.strandedStubWarnings(request.plan, partial),
        });
      }
      const retryable = RETRYABLE_TREE_PREWRITE_REASONS.has(primitive.reason ?? "");
      const batch = await this.dependencies.ledger.transitionBatch(
        request.keyHash,
        retryable ? "retryable_validation_error" : "terminal_prewrite_error",
        { resultCode: primitive.reason ?? primitive.errorCategory },
      );
      return this.resultFromRecord(batch, false);
    }

    if (!primitive.success && (primitive.phase === "unknown" || primitive.taskId === undefined)) {
      await this.dependencies.ledger.transitionNode(request.keyHash, node.ordinal, "outcome_unknown", {
        resultCode: primitive.errorCategory,
      });
      await this.markPendingNotAttempted(request.keyHash);
      const unknown = await this.dependencies.ledger.transitionBatch(
        request.keyHash,
        "outcome_unknown",
        { resultCode: "outcome_unknown" },
      );
      return this.result(unknown, "outcome_unknown", false, {
        failureScope: "node",
        failedOrdinal: node.ordinal,
        affectedOrdinals: [node.ordinal],
      });
    }

    const taskId = primitive.taskId;
    await this.dependencies.ledger.transitionNode(request.keyHash, node.ordinal, "task_created", {
      taskId,
      ...(!primitive.success ? { resultCode: primitive.errorCategory } : {}),
    });
    await this.checkpoint("after_task_created", node.ordinal);
    return null;
  }

  private async verifyCreatedNode(
    request: CreateTaskTreeExecutionRequest,
    node: TreeExecutionPlanNode,
  ): Promise<CreateTaskTreeInternalResult | null> {
    const record = await this.requireRecord(request.keyHash);
    const taskId = record.nodes[node.ordinal].taskId!;
    const read = await this.readObservation(taskId);
    if (!read.success) {
      return this.stopForVerificationFailure(request, node.ordinal, "readback_unavailable");
    }
    const result = verifyTreeNodeFields(
      node,
      taskId,
      this.expectedObservationPlacement(request, node, record),
      read.observation,
    );
    if (result.status === "mismatch") return this.stopForMismatch(request, result);
    await this.dependencies.ledger.transitionNode(
      request.keyHash,
      node.ordinal,
      "field_verified",
    );
    return null;
  }

  private async advanceParentStructure(
    request: CreateTaskTreeExecutionRequest,
    child: TreeExecutionPlanNode,
  ): Promise<CreateTaskTreeInternalResult | null> {
    if (child.parentOrdinal === null) return null;
    let record = await this.requireRecord(request.keyHash);
    const parent = request.plan.nodes[child.parentOrdinal];
    const parentTaskId = record.nodes[parent.ordinal].taskId!;
    const childTaskId = record.nodes[child.ordinal].taskId!;
    const [parentRead, childRead] = await Promise.all([
      this.readObservation(parentTaskId),
      this.readObservation(childTaskId),
    ]);
    if (!parentRead.success || !childRead.success) {
      return this.stopForVerificationFailure(request, parent.ordinal, "group_readback_unavailable");
    }
    const group = verifyTreeGroupFormed(parent, parentRead.observation, child, childRead.observation);
    if (group.status === "mismatch") return this.stopForMismatch(request, group);
    if (record.nodes[parent.ordinal].state === "field_verified") {
      await this.dependencies.ledger.transitionNode(request.keyHash, parent.ordinal, "group_formed");
      record = await this.requireRecord(request.keyHash);
    }

    const expectedChildTaskIds = parent.expectedChildOrdinals.map(
      ordinal => record.nodes[ordinal].taskId,
    );
    if (expectedChildTaskIds.some(taskId => taskId === undefined)) return null;
    const structure = verifyTreeParentStructure(
      parent,
      parentRead.observation,
      expectedChildTaskIds as string[],
    );
    if (structure.status === "mismatch") return this.stopForMismatch(request, structure);
    if (record.nodes[parent.ordinal].state === "group_formed") {
      await this.dependencies.ledger.transitionNode(
        request.keyHash,
        parent.ordinal,
        "structure_verified",
      );
    }
    return null;
  }

  private async finalVerification(
    request: CreateTaskTreeExecutionRequest,
  ): Promise<CreateTaskTreeInternalResult> {
    const record = await this.requireRecord(request.keyHash);
    const reads = await this.readAllKnown(record);
    if (!reads.complete) {
      await this.markAllCreatedVerificationFailed(request.keyHash, "final_verifier_unavailable");
      const failed = await this.dependencies.ledger.transitionBatch(
        request.keyHash,
        "verification_failed",
        { resultCode: "final_verifier_unavailable" },
      );
      return this.result(failed, "verification_failed", false, { failureScope: "tree" });
    }
    const verification = verifyFullCreatedTree({
      plan: request.plan,
      observations: reads.observations,
      taskIds: this.taskIdMap(record),
      placements: this.expectedPlacementMap(request, record),
    });
    if (verification.status === "mismatch") return this.stopForMismatch(request, verification);
    const replayUntil = new Date(this.now().getTime() + 24 * 60 * 60 * 1_000).toISOString();
    const verified = await this.dependencies.ledger.transitionBatch(request.keyHash, "verified", {
      resultCode: "success",
      replayUntil,
    });
    await this.checkpoint("after_verified");
    return this.result(verified, "verified", false);
  }

  private async stopForVerificationFailure(
    request: CreateTaskTreeExecutionRequest,
    failedOrdinal: number,
    resultCode: string,
  ): Promise<CreateTaskTreeInternalResult> {
    await this.markPendingNotAttempted(request.keyHash);
    const current = await this.requireRecord(request.keyHash);
    for (const ordinal of this.createdAncestorOrdinals(request.plan, current, failedOrdinal)) {
      await this.markNodeVerificationFailed(request.keyHash, ordinal, resultCode);
    }
    await this.markNodeVerificationFailed(request.keyHash, failedOrdinal, resultCode);
    const failed = await this.dependencies.ledger.transitionBatch(
      request.keyHash,
      "verification_failed",
      { resultCode },
    );
    return this.result(failed, "verification_failed", false, {
      failureScope: "node",
      failedOrdinal,
      affectedOrdinals: [failedOrdinal],
      warnings: this.strandedStubWarnings(request.plan, failed),
    });
  }

  private async stopForMismatch(
    request: CreateTaskTreeExecutionRequest,
    mismatch: Extract<TreeVerificationResult, { status: "mismatch" }>,
  ): Promise<CreateTaskTreeInternalResult> {
    await this.markPendingNotAttempted(request.keyHash);
    const ordinal = mismatch.failedOrdinal;
    if (ordinal !== undefined) {
      await this.markNodeVerificationFailed(request.keyHash, ordinal, mismatch.resultCode);
    }
    await this.dependencies.ledger.transitionBatch(request.keyHash, "verification_failed", {
      resultCode: `deterministic_mismatch.${mismatch.resultCode}`,
    });
    if (ordinal !== undefined) {
      await this.dependencies.ledger.transitionNode(
        request.keyHash,
        ordinal,
        "verification_mismatch",
        { resultCode: mismatch.resultCode },
      );
    }
    const partial = await this.dependencies.ledger.transitionBatch(
      request.keyHash,
      "partial_success",
      { resultCode: mismatch.resultCode },
    );
    return this.result(partial, "partial_success", false, {
      failureScope: mismatch.failureScope,
      failedOrdinal: mismatch.failedOrdinal,
      affectedOrdinals: mismatch.affectedOrdinals,
      warnings: this.strandedStubWarnings(request.plan, partial),
    });
  }

  private async stopAfterCurrentNode(
    request: CreateTaskTreeExecutionRequest,
    _record: TreeTaskLedgerRecord,
    warnings: string[],
  ): Promise<CreateTaskTreeInternalResult> {
    await this.markPendingNotAttempted(request.keyHash);
    const partial = await this.dependencies.ledger.transitionBatch(
      request.keyHash,
      "partial_success",
      { resultCode: "partial_success.client_aborted" },
    );
    return this.result(partial, "partial_success", false, {
      failureScope: "tree",
      warnings: [...warnings, ...this.strandedStubWarnings(request.plan, partial)],
    });
  }

  private async normalizeCrash(
    request: CreateTaskTreeExecutionRequest,
    record: TreeTaskLedgerRecord,
    decision: Exclude<TreeCrashRecoveryDecision, {
      action: "resume_mutation" | "verified_replay" | "terminal_replay" | "read_only_verification";
    }>,
  ): Promise<CreateTaskTreeInternalResult> {
    if (decision.action === "normalize_outcome_unknown") {
      if (record.nodes[decision.uncertainOrdinal].state === "mutation_dispatched") {
        await this.dependencies.ledger.transitionNode(
          request.keyHash,
          decision.uncertainOrdinal,
          "outcome_unknown",
          { resultCode: "crash_after_mutation_dispatched" },
        );
      }
      await this.markPendingNotAttempted(request.keyHash);
      const unknown = await this.dependencies.ledger.transitionBatch(
        request.keyHash,
        "outcome_unknown",
        { resultCode: "outcome_unknown" },
      );
      return this.result(unknown, "outcome_unknown", true, {
        failureScope: "node",
        failedOrdinal: decision.uncertainOrdinal,
        affectedOrdinals: [decision.uncertainOrdinal],
      });
    }
    if (decision.action === "normalize_partial_success") {
      await this.markPendingNotAttempted(request.keyHash);
      const partial = await this.dependencies.ledger.transitionBatch(
        request.keyHash,
        "partial_success",
        { resultCode: "partial_success.crash_after_verified_prefix" },
      );
      return this.result(partial, "partial_success", true, {
        failureScope: "tree",
        warnings: this.strandedStubWarnings(request.plan, partial),
      });
    }
    if (decision.action === "normalize_retryable_prewrite") {
      const retryable = await this.dependencies.ledger.transitionBatch(
        request.keyHash,
        "retryable_validation_error",
        { resultCode: record.nodes[decision.failedOrdinal].resultCode },
      );
      return this.resultFromRecord(retryable, true);
    }
    if (decision.action === "normalize_terminal_prewrite") {
      const terminal = await this.dependencies.ledger.transitionBatch(
        request.keyHash,
        "terminal_prewrite_error",
        { resultCode: record.nodes[decision.failedOrdinal].resultCode },
      );
      return this.resultFromRecord(terminal, true);
    }
    if (decision.action === "normalize_terminal_zero_write") {
      const terminal = await this.dependencies.ledger.transitionBatch(
        request.keyHash,
        "terminal_prewrite_error",
        { resultCode: "crash_before_first_dispatch" },
      );
      return this.result(terminal, "terminal_prewrite_error", true);
    }
    await this.markPendingNotAttempted(request.keyHash);
    await this.markAllCreatedVerificationFailed(request.keyHash, "crash_recovery");
    const failed = await this.dependencies.ledger.transitionBatch(
      request.keyHash,
      "verification_failed",
      { resultCode: "crash_recovery" },
    );
    return this.recoverVerification(request, failed);
  }

  private async recoverVerification(
    request: CreateTaskTreeExecutionRequest,
    record: TreeTaskLedgerRecord,
  ): Promise<CreateTaskTreeInternalResult> {
    const reads = await this.readAllKnown(record);
    const observations: TreeReadOnlyObservation[] = [];
    for (const node of record.nodes.filter(item => item.state === "verification_failed")) {
      const actual = reads.observations.get(node.ordinal);
      if (actual === undefined) {
        observations.push({
          ordinal: node.ordinal,
          outcome: "unavailable",
          reason: "readback_unavailable",
        });
        continue;
      }
      const planNode = request.plan.nodes[node.ordinal];
      const field = verifyTreeNodeFields(
        planNode,
        node.taskId!,
        this.expectedObservationPlacement(request, planNode, record),
        actual,
      );
      if (field.status === "mismatch") {
        observations.push({ ordinal: node.ordinal, outcome: "mismatch", resultCode: field.resultCode });
        continue;
      }
      if (planNode.expectedKind === "action") {
        observations.push({ ordinal: node.ordinal, outcome: "verified", stage: "field_verified" });
        continue;
      }
      const createdChildren = planNode.expectedChildOrdinals
        .filter(ordinal => record.nodes[ordinal].taskId !== undefined);
      if (createdChildren.length === 0) {
        observations.push({ ordinal: node.ordinal, outcome: "verified", stage: "field_verified" });
        continue;
      }
      const firstChildOrdinal = createdChildren[0];
      const childObservation = reads.observations.get(firstChildOrdinal);
      if (childObservation === undefined) {
        observations.push({ ordinal: node.ordinal, outcome: "unavailable", reason: "child_unavailable" });
        continue;
      }
      const group = verifyTreeGroupFormed(
        planNode,
        actual,
        request.plan.nodes[firstChildOrdinal],
        childObservation,
      );
      if (group.status === "mismatch") {
        observations.push({ ordinal: node.ordinal, outcome: "mismatch", resultCode: group.resultCode });
        continue;
      }
      if (createdChildren.length !== planNode.expectedChildOrdinals.length) {
        observations.push({ ordinal: node.ordinal, outcome: "verified", stage: "group_formed" });
        continue;
      }
      const structure = verifyTreeParentStructure(
        planNode,
        actual,
        createdChildren.map(ordinal => record.nodes[ordinal].taskId!),
      );
      observations.push(structure.status === "mismatch"
        ? { ordinal: node.ordinal, outcome: "mismatch", resultCode: structure.resultCode }
        : { ordinal: node.ordinal, outcome: "verified", stage: "structure_verified" });
    }

    const decision = calculateReadOnlyTreeRecovery(record, observations);
    for (const transition of decision.nodeTransitions) {
      await this.dependencies.ledger.transitionNode(
        request.keyHash,
        transition.ordinal,
        transition.nextState,
        { resultCode: transition.resultCode },
      );
    }
    if (decision.batchTransition === "verified") {
      const replayUntil = new Date(this.now().getTime() + 24 * 60 * 60 * 1_000).toISOString();
      const verified = await this.dependencies.ledger.transitionBatch(request.keyHash, "verified", {
        resultCode: "success",
        replayUntil,
      });
      return this.result(verified, "verified", true);
    }
    if (decision.batchTransition === "partial_success") {
      const partial = await this.dependencies.ledger.transitionBatch(
        request.keyHash,
        "partial_success",
        { resultCode: "partial_success.recovered_incomplete_tree" },
      );
      return this.result(partial, "partial_success", true, {
        failureScope: "tree",
        warnings: this.strandedStubWarnings(request.plan, partial),
      });
    }
    const current = await this.requireRecord(request.keyHash);
    return this.result(current, "verification_failed", true, { failureScope: "tree" });
  }

  private async replayVerified(
    request: CreateTaskTreeExecutionRequest,
    record: TreeTaskLedgerRecord,
  ): Promise<CreateTaskTreeInternalResult> {
    const reads = await this.readAllKnown(record);
    const warnings: string[] = [];
    if (!reads.complete) warnings.push("replayed_current_state_unavailable");
    else {
      const verification = verifyFullCreatedTree({
        plan: request.plan,
        observations: reads.observations,
        taskIds: this.taskIdMap(record),
        placements: this.expectedPlacementMap(request, record),
      });
      if (verification.status === "mismatch") warnings.push("replayed_current_state_changed");
    }
    return this.result(record, "verified", true, { warnings });
  }

  private async primitivePlacement(
    request: CreateTaskTreeExecutionRequest,
    node: TreeExecutionPlanNode,
  ): Promise<TreeNodePlacement> {
    if (node.parentOrdinal === null) {
      if (request.plan.destination.kind === "inbox") {
        if (request.expectedProjectId !== null) this.invariant("root_project_context_mismatch");
        return { kind: "externalInbox", expectedProjectId: null };
      }
      if (request.plan.destination.kind === "project") {
        if (request.expectedProjectId !== request.plan.destination.projectId) {
          this.invariant("root_project_context_mismatch");
        }
        return {
          kind: "externalProject",
          projectId: request.plan.destination.projectId,
          expectedProjectId: request.plan.destination.projectId,
        };
      }
      return {
        kind: "externalParent",
        parentTaskId: request.plan.destination.parentTaskId,
        expectedProjectId: request.expectedProjectId,
      };
    }
    const record = await this.requireRecord(request.keyHash);
    return deriveVerifiedBatchParentPlacement({
      record,
      keyHash: request.keyHash,
      payloadHash: request.payloadHash,
      plan: request.plan,
      childOrdinal: node.ordinal,
      expectedProjectId: request.expectedProjectId,
    });
  }

  private expectedObservationPlacement(
    request: CreateTaskTreeExecutionRequest,
    node: TreeExecutionPlanNode,
    record: TreeTaskLedgerRecord,
  ): TreeExpectedNodePlacement {
    if (node.parentOrdinal !== null) {
      return {
        inInbox: false,
        projectId: request.expectedProjectId,
        parentId: record.nodes[node.parentOrdinal].taskId ?? null,
      };
    }
    if (request.plan.destination.kind === "inbox") {
      return { inInbox: true, projectId: null, parentId: null };
    }
    if (request.plan.destination.kind === "project") {
      return {
        inInbox: false,
        projectId: request.plan.destination.projectId,
        parentId: request.plan.destination.projectId,
      };
    }
    return {
      inInbox: false,
      projectId: request.expectedProjectId,
      parentId: request.plan.destination.parentTaskId,
    };
  }

  private expectedPlacementMap(
    request: CreateTaskTreeExecutionRequest,
    record: TreeTaskLedgerRecord,
  ): Map<number, TreeExpectedNodePlacement> {
    return new Map(request.plan.nodes.map(node => [
      node.ordinal,
      this.expectedObservationPlacement(request, node, record),
    ]));
  }

  private taskIdMap(record: TreeTaskLedgerRecord): Map<number, string> {
    return new Map(record.nodes
      .filter(node => node.taskId !== undefined)
      .map(node => [node.ordinal, node.taskId!]));
  }

  private async readAllKnown(record: TreeTaskLedgerRecord): Promise<{
    complete: boolean;
    observations: Map<number, TreeTaskObservation>;
  }> {
    const observations = new Map<number, TreeTaskObservation>();
    for (const node of record.nodes) {
      if (node.taskId === undefined) continue;
      const read = await this.readObservation(node.taskId);
      if (read.success) observations.set(node.ordinal, read.observation);
    }
    return {
      complete: observations.size === record.nodes.filter(node => node.taskId !== undefined).length,
      observations,
    };
  }

  private async readObservation(taskId: string): Promise<
    | { success: true; observation: TreeTaskObservation }
    | { success: false }
  > {
    const read = await this.dependencies.observationReader.read(taskId);
    if (!read.success) return { success: false };
    try {
      return { success: true, observation: parseTreeTaskObservation(read.observation) };
    } catch {
      return { success: false };
    }
  }

  private async markPendingNotAttempted(keyHash: string): Promise<void> {
    let record = await this.requireRecord(keyHash);
    for (const node of record.nodes.filter(item => item.state === "pending")) {
      await this.dependencies.ledger.transitionNode(keyHash, node.ordinal, "not_attempted");
      record = await this.requireRecord(keyHash);
    }
  }

  private async markAllCreatedVerificationFailed(keyHash: string, resultCode: string): Promise<void> {
    let record = await this.requireRecord(keyHash);
    for (const node of record.nodes) {
      if (["task_created", "field_verified", "group_formed", "structure_verified"].includes(node.state)) {
        await this.dependencies.ledger.transitionNode(
          keyHash,
          node.ordinal,
          "verification_failed",
          { resultCode },
        );
        record = await this.requireRecord(keyHash);
      }
    }
  }

  private async markNodeVerificationFailed(
    keyHash: string,
    ordinal: number,
    resultCode: string,
  ): Promise<void> {
    const record = await this.requireRecord(keyHash);
    if (["task_created", "field_verified", "group_formed", "structure_verified"].includes(
      record.nodes[ordinal].state,
    )) {
      await this.dependencies.ledger.transitionNode(
        keyHash,
        ordinal,
        "verification_failed",
        { resultCode },
      );
    }
  }

  private createdAncestorOrdinals(
    plan: TreeExecutionPlan,
    record: TreeTaskLedgerRecord,
    ordinal: number,
  ): number[] {
    const ancestors: number[] = [];
    let parentOrdinal = plan.nodes[ordinal].parentOrdinal;
    while (parentOrdinal !== null) {
      if (record.nodes[parentOrdinal].taskId !== undefined) ancestors.push(parentOrdinal);
      parentOrdinal = plan.nodes[parentOrdinal].parentOrdinal;
    }
    return ancestors;
  }

  private strandedStubWarnings(
    plan: TreeExecutionPlan,
    record: TreeTaskLedgerRecord,
  ): string[] {
    return plan.nodes.some(node =>
      node.expectedKind === "action_group"
      && record.nodes[node.ordinal].taskId !== undefined
      && !node.expectedChildOrdinals.some(ordinal => record.nodes[ordinal].taskId !== undefined),
    ) ? ["stranded_group_stub"] : [];
  }

  private nodeFields(node: TreeExecutionPlanNode) {
    return {
      name: node.name,
      note: node.note,
      plannedDate: node.plannedDate,
      dueDate: node.dueDate,
      deferDate: node.deferDate,
      flagged: node.flagged,
      estimatedMinutes: node.estimatedMinutes,
      tagIds: [...node.tagIds],
    };
  }

  private resultFromRecord(
    record: TreeTaskLedgerRecord,
    replayed: boolean,
  ): CreateTaskTreeInternalResult {
    const status = record.state === "verified" ? "verified"
      : record.state === "verification_failed" ? "verification_failed"
        : record.state === "partial_success" ? "partial_success"
          : record.state === "outcome_unknown" ? "outcome_unknown"
            : record.state === "retryable_validation_error" ? "retryable_validation_error"
              : "terminal_prewrite_error";
    return this.result(record, status, replayed);
  }

  private result(
    record: TreeTaskLedgerRecord,
    status: CreateTaskTreeInternalResult["status"],
    replayed: boolean,
    detail: Partial<Pick<
      CreateTaskTreeInternalResult,
      "failureScope" | "failedOrdinal" | "affectedOrdinals" | "warnings"
    >> = {},
  ): CreateTaskTreeInternalResult {
    const evidence = aggregateTreeLedgerEvidence(record);
    const mayHaveWritten = evidence.mayHaveWritten;
    return {
      status,
      replayed,
      reportComplete: ["verified", "partial_success", "terminal_prewrite_error"].includes(status),
      mayHaveWritten,
      retrySafe: status === "retryable_validation_error" && !mayHaveWritten,
      ...(detail.failureScope === undefined ? {} : { failureScope: detail.failureScope }),
      ...(detail.failedOrdinal === undefined ? {} : { failedOrdinal: detail.failedOrdinal }),
      ...(detail.affectedOrdinals === undefined ? {} : { affectedOrdinals: detail.affectedOrdinals }),
      nodes: record.nodes.map(node => ({
        ordinal: node.ordinal,
        state: node.state,
        ...(node.taskId === undefined ? {} : { taskId: node.taskId }),
      })),
      notAttemptedOrdinals: evidence.notAttemptedOrdinals,
      warnings: detail.warnings ?? [],
    };
  }

  private async requireRecord(keyHash: string): Promise<TreeTaskLedgerRecord> {
    const record = await this.dependencies.ledger.read(keyHash);
    if (record === null) this.invariant("record_missing");
    return record;
  }

  private assertRequestFingerprint(request: CreateTaskTreeExecutionRequest): void {
    if (fingerprintCreateTaskTreePlan(request.plan) !== request.payloadHash) {
      this.invariant("execution_plan_fingerprint_mismatch");
    }
  }

  private async checkpoint(checkpoint: TreeServiceCheckpoint, ordinal?: number): Promise<void> {
    await this.dependencies.checkpoint?.(checkpoint, ordinal);
  }

  private invariant(reason: string): never {
    throw new CreateTaskOperationError({
      code: "ledger_invariant_failed",
      message: "The internal Tree execution evidence is inconsistent.",
      mayHaveWritten: true,
      retrySafe: false,
      reason,
    });
  }
}
