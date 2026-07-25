import { randomUUID } from "crypto";
import { constants } from "fs";
import { chmod, mkdir, open, rename } from "fs/promises";
import { join } from "path";
import { CreateTaskOperationError } from "./createTaskErrors.js";
import { GlobalCreateTaskMutationLock } from "./globalCreateTaskMutationLock.js";
import {
  crossNamespaceConflict,
  namespaceCollision,
  readTreeRecordForNamespaceClaim,
  readV4RecordForNamespaceClaim,
  treeRecordChecksum,
  treeRecordMayHaveWritten,
  v4RecordMayHaveWritten,
} from "./createTaskNamespaceClaim.js";
import type {
  NewTreeLedgerNodeEvidence,
  PersistedTreeTaskLedgerRecord,
  TreeTaskLastVerifiedStage,
  TreeTaskLedgerBatchState,
  TreeTaskLedgerNodeRecord,
  TreeTaskLedgerNodeState,
  TreeTaskLedgerRecord,
} from "./createTaskTreeLedgerTypes.js";

export type {
  NewTreeLedgerNodeEvidence,
  TreeTaskLastVerifiedStage,
  TreeTaskLedgerBatchState,
  TreeTaskLedgerNodeRecord,
  TreeTaskLedgerNodeState,
  TreeTaskLedgerRecord,
} from "./createTaskTreeLedgerTypes.js";

export interface CreateTaskTreeLedgerOptions {
  stateDirectory: string;
  lockTimeoutMs?: number;
  staleLockMs?: number;
  pollIntervalMs?: number;
  now?: () => Date;
}

export interface TreeLedgerEvidenceSummary {
  mayHaveWritten: boolean;
  hasOutcomeUnknown: boolean;
  allTaskIdsKnown: boolean;
  allNodesAtRequiredVerificationStage: boolean;
  verificationFailedOrdinals: number[];
  verificationMismatchOrdinals: number[];
  notAttemptedOrdinals: number[];
}

const CREATED_TREE_NODE_STATES = new Set<TreeTaskLedgerNodeState>([
  "task_created",
  "field_verified",
  "group_formed",
  "structure_verified",
  "verification_failed",
  "verification_mismatch",
]);

const BATCH_TRANSITIONS: Record<TreeTaskLedgerBatchState, readonly TreeTaskLedgerBatchState[]> = {
  reserved: ["retryable_validation_error", "terminal_prewrite_error", "writing"],
  retryable_validation_error: ["writing", "retryable_validation_error", "terminal_prewrite_error"],
  terminal_prewrite_error: [],
  writing: [
    "retryable_validation_error",
    "terminal_prewrite_error",
    "verified",
    "verification_failed",
    "partial_success",
    "outcome_unknown",
  ],
  verification_failed: ["verified", "partial_success"],
  verified: [],
  partial_success: [],
  outcome_unknown: [],
};

const NODE_TRANSITIONS: Record<TreeTaskLedgerNodeState, readonly TreeTaskLedgerNodeState[]> = {
  pending: ["mutation_dispatched", "not_attempted"],
  mutation_dispatched: ["prewrite_failed", "task_created", "outcome_unknown"],
  prewrite_failed: ["mutation_dispatched"],
  task_created: ["field_verified", "verification_failed"],
  field_verified: ["group_formed", "verification_failed"],
  group_formed: ["structure_verified", "verification_failed"],
  structure_verified: ["verification_failed"],
  verification_failed: [
    "field_verified",
    "group_formed",
    "structure_verified",
    "verification_mismatch",
  ],
  verification_mismatch: [],
  not_attempted: [],
  outcome_unknown: [],
};

export function isTreeBatchTransitionAllowed(
  from: TreeTaskLedgerBatchState,
  to: TreeTaskLedgerBatchState,
): boolean {
  return BATCH_TRANSITIONS[from].includes(to);
}

export function isTreeNodeTransitionAllowed(
  from: TreeTaskLedgerNodeState,
  to: TreeTaskLedgerNodeState,
): boolean {
  return NODE_TRANSITIONS[from].includes(to);
}

export const RETRYABLE_TREE_PREWRITE_REASONS = new Set([
  "query_failed",
  "lookup_failed",
  "parent_unreadable",
  "property_unreadable",
]);

function invariant(message: string, reason = "invalid_transition"): never {
  throw new CreateTaskOperationError({
    code: "ledger_invariant_failed",
    message,
    mayHaveWritten: true,
    retrySafe: false,
    reason,
  });
}

function stageForState(
  state: TreeTaskLedgerNodeState,
  current: TreeTaskLastVerifiedStage,
): TreeTaskLastVerifiedStage {
  if (state === "task_created") return "task_created";
  if (state === "field_verified") return "field_verified";
  if (state === "group_formed" || state === "structure_verified") return "group_formed";
  if (["verification_failed", "verification_mismatch"].includes(state)) return current;
  return null;
}

export function aggregateTreeLedgerEvidence(
  record: TreeTaskLedgerRecord,
): TreeLedgerEvidenceSummary {
  return {
    mayHaveWritten: treeRecordMayHaveWritten(record),
    hasOutcomeUnknown: record.nodes.some(node => node.state === "outcome_unknown"),
    allTaskIdsKnown: record.nodes.every(node => node.taskId !== undefined),
    allNodesAtRequiredVerificationStage: record.nodes.every(node =>
      node.expectedKind === "action"
        ? node.state === "field_verified"
        : node.state === "structure_verified",
    ),
    verificationFailedOrdinals: record.nodes
      .filter(node => node.state === "verification_failed")
      .map(node => node.ordinal),
    verificationMismatchOrdinals: record.nodes
      .filter(node => node.state === "verification_mismatch")
      .map(node => node.ordinal),
    notAttemptedOrdinals: record.nodes
      .filter(node => node.state === "not_attempted" || node.state === "pending")
      .map(node => node.ordinal),
  };
}

export class CreateTaskTreeLedger {
  private readonly recordsDirectory: string;
  private readonly now: () => Date;
  private readonly globalLock: GlobalCreateTaskMutationLock;

  constructor(private readonly options: CreateTaskTreeLedgerOptions) {
    this.recordsDirectory = join(options.stateDirectory, "tree-records");
    this.now = options.now ?? (() => new Date());
    this.globalLock = new GlobalCreateTaskMutationLock(options);
  }

  async initialize(): Promise<void> {
    await this.globalLock.initialize();
    await mkdir(this.recordsDirectory, { recursive: true, mode: 0o700 });
    await chmod(this.recordsDirectory, 0o700);
  }

  async withGlobalLock<T>(operation: () => Promise<T>): Promise<T> {
    await this.initialize();
    return this.globalLock.withLock(operation);
  }

  async read(keyHash: string): Promise<TreeTaskLedgerRecord | null> {
    this.validateHash(keyHash);
    return readTreeRecordForNamespaceClaim(this.options.stateDirectory, keyHash);
  }

  async reserve(
    keyHash: string,
    payloadHash: string,
    nodeEvidence: readonly NewTreeLedgerNodeEvidence[],
  ): Promise<TreeTaskLedgerRecord> {
    this.globalLock.assertHeld();
    this.validateHash(keyHash);
    this.validateHash(payloadHash);
    if (nodeEvidence.length < 2) invariant("A Tree Ledger reservation requires at least two nodes.");

    // Required order: records/<keyHash>, then tree-records/<keyHash>.
    const v4Record = await readV4RecordForNamespaceClaim(this.options.stateDirectory, keyHash);
    const existing = await this.read(keyHash);
    if (v4Record !== null && existing !== null) namespaceCollision();
    if (v4Record !== null) crossNamespaceConflict(v4RecordMayHaveWritten(v4Record));
    if (existing !== null) {
      if (existing.payloadHash !== payloadHash) {
        throw new CreateTaskOperationError({
          code: "idempotency_conflict",
          message: "The Tree idempotency key is bound to a different semantic payload.",
          mayHaveWritten: treeRecordMayHaveWritten(existing),
          retrySafe: false,
        });
      }
      return existing;
    }

    const timestamp = this.now().toISOString();
    const record: TreeTaskLedgerRecord = {
      keyHash,
      payloadHash,
      state: "reserved",
      nodes: nodeEvidence.map((node, index) => {
        if (node.ordinal !== index) invariant("Tree Ledger node ordinals must be contiguous.");
        return { ...node, state: "pending", lastVerifiedStage: null };
      }),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.write(record);
    return record;
  }

  async transitionBatch(
    keyHash: string,
    nextState: TreeTaskLedgerBatchState,
    update: Pick<TreeTaskLedgerRecord, "resultCode" | "replayUntil"> = {},
  ): Promise<TreeTaskLedgerRecord> {
    this.globalLock.assertHeld();
    const current = await this.requireRecord(keyHash);
    if (!isTreeBatchTransitionAllowed(current.state, nextState)) {
      invariant(`Invalid Tree Ledger batch transition ${current.state} -> ${nextState}.`);
    }
    if (
      current.state === "retryable_validation_error"
      && nextState === "writing"
      && current.nodes.some(node => node.state !== "pending")
    ) {
      invariant("A dispatched prewrite retry must use retryPrewriteNode atomically.");
    }
    if (nextState === "verified") {
      const summary = aggregateTreeLedgerEvidence(current);
      if (!summary.allNodesAtRequiredVerificationStage || !update.replayUntil) {
        invariant("A verified Tree Ledger batch requires complete node evidence and replayUntil.");
      }
    }
    if (nextState === "retryable_validation_error" && current.state === "writing") {
      this.assertRetryablePrewriteEvidence(current);
    }
    if (nextState === "terminal_prewrite_error" && current.state === "writing") {
      if (current.nodes.some(node => node.taskId !== undefined || node.state === "outcome_unknown")) {
        invariant("A terminal prewrite batch cannot contain a known or unknown write outcome.");
      }
    }
    if (nextState === "verification_failed") {
      const invalidNode = current.nodes.some(node =>
        ![
          "task_created",
          "field_verified",
          "group_formed",
          "structure_verified",
          "verification_failed",
          "not_attempted",
        ].includes(node.state)
        || (CREATED_TREE_NODE_STATES.has(node.state) && node.taskId === undefined)
        || (node.state === "not_attempted" && node.taskId !== undefined),
      );
      if (invalidNode || !current.nodes.some(node => node.taskId !== undefined)) {
        invariant(
          "Batch verification_failed requires known IDs for created nodes and durable not_attempted remainder.",
        );
      }
    }
    if (
      nextState === "outcome_unknown"
      && !current.nodes.some(node => node.state === "outcome_unknown")
    ) invariant("Batch outcome_unknown requires an outcome_unknown node.");
    if (nextState === "partial_success" && current.state === "verification_failed") {
      const hasMismatch = current.nodes.some(node => node.state === "verification_mismatch");
      const hasNotAttempted = current.nodes.some(node => node.state === "not_attempted");
      const hasBatchMismatch = current.resultCode?.startsWith("deterministic_mismatch.") === true;
      if (!hasMismatch && !hasNotAttempted && !hasBatchMismatch) {
        invariant(
          "Verification recovery can become partial only after a mismatch or an incomplete plan.",
        );
      }
    }
    const next = {
      ...current,
      ...update,
      state: nextState,
      updatedAt: this.now().toISOString(),
    };
    await this.write(next);
    return next;
  }

  async transitionNode(
    keyHash: string,
    ordinal: number,
    nextState: TreeTaskLedgerNodeState,
    update: Pick<TreeTaskLedgerNodeRecord, "taskId" | "resultCode"> = {},
  ): Promise<TreeTaskLedgerRecord> {
    this.globalLock.assertHeld();
    const current = await this.requireRecord(keyHash);
    const node = current.nodes[ordinal];
    if (node === undefined) invariant("The Tree Ledger node ordinal does not exist.");
    if (node.state === "prewrite_failed" && nextState === "mutation_dispatched") {
      invariant("Use retryPrewriteNode for the guarded prewrite retry transition.");
    }
    if (!isTreeNodeTransitionAllowed(node.state, nextState)) {
      invariant(`Invalid Tree Ledger node transition ${node.state} -> ${nextState}.`);
    }
    const readOnlyRecovery = current.state === "verification_failed"
      && ["verification_failed", "field_verified", "group_formed"].includes(node.state)
      && [
        "field_verified",
        "group_formed",
        "structure_verified",
        "verification_mismatch",
      ].includes(nextState);
    if (node.state === "verification_failed" && !readOnlyRecovery) {
      invariant("Node verification recovery requires batch verification_failed.");
    } else if (!readOnlyRecovery && current.state !== "writing") {
      invariant("A node can transition only while the batch is writing.");
    }
    const taskId = update.taskId ?? node.taskId;
    if ([
      "task_created",
      "field_verified",
      "group_formed",
      "structure_verified",
      "verification_failed",
      "verification_mismatch",
    ].includes(nextState) && taskId === undefined) {
      invariant(`Tree Ledger node state ${nextState} requires a taskId.`);
    }
    if (
      node.expectedKind === "action"
      && ["group_formed", "structure_verified"].includes(nextState)
    ) invariant("A leaf Action cannot enter an Action Group evidence state.");

    const nodes = current.nodes.map(item => item.ordinal === ordinal
      ? {
          ...item,
          ...update,
          state: nextState,
          lastVerifiedStage: stageForState(nextState, item.lastVerifiedStage),
        }
      : item);
    const next = { ...current, nodes, updatedAt: this.now().toISOString() };
    await this.write(next);
    return next;
  }

  async retryPrewriteNode(
    keyHash: string,
    payloadHash: string,
    ordinal: number,
  ): Promise<TreeTaskLedgerRecord> {
    this.globalLock.assertHeld();
    this.validateHash(payloadHash);
    const current = await this.requireRecord(keyHash);
    if (current.payloadHash !== payloadHash) {
      throw new CreateTaskOperationError({
        code: "idempotency_conflict",
        message: "The Tree prewrite retry fingerprint does not match the claimed payload.",
        mayHaveWritten: false,
        retrySafe: false,
      });
    }
    const node = current.nodes[ordinal];
    if (current.state !== "retryable_validation_error" || node?.state !== "prewrite_failed") {
      invariant("The Tree prewrite retry requires matching batch and node states.");
    }
    this.assertRetryablePrewriteEvidence(current);
    const nodes = current.nodes.map(item => item.ordinal === ordinal
      ? { ...item, state: "mutation_dispatched" as const, resultCode: undefined }
      : item);
    const next: TreeTaskLedgerRecord = {
      ...current,
      state: "writing",
      nodes,
      resultCode: undefined,
      updatedAt: this.now().toISOString(),
    };
    await this.write(next);
    return next;
  }

  private assertRetryablePrewriteEvidence(record: TreeTaskLedgerRecord): void {
    const failed = record.nodes.filter(node => node.state === "prewrite_failed");
    if (
      failed.length !== 1
      || !RETRYABLE_TREE_PREWRITE_REASONS.has(failed[0].resultCode ?? "")
      || record.nodes.some(node => node.taskId !== undefined || node.state === "outcome_unknown")
    ) invariant("The Tree prewrite retry evidence does not satisfy the frozen guards.");
  }

  private async requireRecord(keyHash: string): Promise<TreeTaskLedgerRecord> {
    const record = await this.read(keyHash);
    if (record === null) invariant("The Tree Ledger record is missing.", "record_missing");
    return record;
  }

  private async write(record: TreeTaskLedgerRecord): Promise<void> {
    this.validateHash(record.keyHash);
    const target = join(this.recordsDirectory, `${record.keyHash}.json`);
    const temporary = `${target}.${randomUUID()}.tmp`;
    const persisted: PersistedTreeTaskLedgerRecord = {
      version: 2,
      record,
      checksum: treeRecordChecksum(record),
    };
    const handle = await open(temporary, "wx", 0o600);
    try {
      await handle.writeFile(JSON.stringify(persisted), "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, target);
    await chmod(target, 0o600);
    const directory = await open(this.recordsDirectory, constants.O_RDONLY);
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
  }

  private validateHash(value: string): void {
    if (!/^[a-f0-9]{64}$/.test(value)) {
      invariant("Invalid create_task Tree Ledger hash.", "invalid_hash");
    }
  }
}
