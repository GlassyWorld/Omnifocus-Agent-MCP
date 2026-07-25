import { createHash } from "crypto";
import { readFile } from "fs/promises";
import { join } from "path";
import { CreateTaskOperationError } from "./createTaskErrors.js";
import type {
  CreateTaskLedgerState,
  IdempotencyLedgerRecord,
} from "./createTaskLedger.js";
import type {
  PersistedTreeTaskLedgerRecord,
  TreeTaskLedgerBatchState,
  TreeTaskLedgerNodeRecord,
  TreeTaskLedgerNodeState,
  TreeTaskLedgerRecord,
} from "./createTaskTreeLedgerTypes.js";

const HASH_PATTERN = /^[a-f0-9]{64}$/;
const V4_STATES = new Set<CreateTaskLedgerState>([
  "reserved",
  "write_started",
  "task_created",
  "verified",
  "retryable_validation_error",
  "terminal_prewrite_error",
  "verification_failed",
  "outcome_unknown",
]);
const TREE_BATCH_STATES = new Set<TreeTaskLedgerBatchState>([
  "reserved",
  "retryable_validation_error",
  "terminal_prewrite_error",
  "writing",
  "verified",
  "verification_failed",
  "partial_success",
  "outcome_unknown",
]);
const TREE_NODE_STATES = new Set<TreeTaskLedgerNodeState>([
  "pending",
  "mutation_dispatched",
  "prewrite_failed",
  "task_created",
  "field_verified",
  "group_formed",
  "structure_verified",
  "verification_failed",
  "verification_mismatch",
  "not_attempted",
  "outcome_unknown",
]);
const TREE_RECORD_KEYS = new Set([
  "keyHash",
  "payloadHash",
  "state",
  "nodes",
  "resultCode",
  "createdAt",
  "updatedAt",
  "replayUntil",
]);
const TREE_NODE_KEYS = new Set([
  "ordinal",
  "parentOrdinal",
  "siblingOrdinal",
  "expectedKind",
  "nodeIdHash",
  "parentNodeIdHash",
  "nodeSemanticHash",
  "state",
  "lastVerifiedStage",
  "taskId",
  "resultCode",
]);

function recordChecksum(record: unknown): string {
  return createHash("sha256").update(JSON.stringify(record)).digest("hex");
}

export function treeRecordChecksum(record: TreeTaskLedgerRecord): string {
  return recordChecksum(record);
}

function hasOnlyKeys(value: object, allowed: Set<string>): boolean {
  return Object.keys(value).every(key => allowed.has(key));
}

function validNodeStage(node: TreeTaskLedgerNodeRecord): boolean {
  if (["pending", "mutation_dispatched", "prewrite_failed", "not_attempted", "outcome_unknown"]
    .includes(node.state)) return node.lastVerifiedStage === null;
  if (node.state === "task_created") return node.lastVerifiedStage === "task_created";
  if (node.state === "field_verified") return node.lastVerifiedStage === "field_verified";
  if (node.state === "group_formed" || node.state === "structure_verified") {
    return node.lastVerifiedStage === "group_formed";
  }
  return [null, "task_created", "field_verified", "group_formed"].includes(node.lastVerifiedStage);
}

export function validateTreeTaskLedgerRecord(record: TreeTaskLedgerRecord): boolean {
  if (
    typeof record !== "object"
    || record === null
    || !hasOnlyKeys(record, TREE_RECORD_KEYS)
    || !HASH_PATTERN.test(record.keyHash)
    || !HASH_PATTERN.test(record.payloadHash)
    || !TREE_BATCH_STATES.has(record.state)
    || !Array.isArray(record.nodes)
    || record.nodes.length < 2
    || typeof record.createdAt !== "string"
    || typeof record.updatedAt !== "string"
  ) return false;

  const nodeHashes = new Set<string>();
  const taskIds = new Set<string>();
  const siblingOrdinals = new Map<number, number[]>();
  const nodesValid = record.nodes.every((node, index) => {
    if (
      typeof node !== "object"
      || node === null
      || !hasOnlyKeys(node, TREE_NODE_KEYS)
      || node.ordinal !== index
      || !Number.isInteger(node.siblingOrdinal)
      || node.siblingOrdinal < 0
      || !["action", "action_group"].includes(node.expectedKind)
      || !HASH_PATTERN.test(node.nodeIdHash)
      || !HASH_PATTERN.test(node.nodeSemanticHash)
      || !TREE_NODE_STATES.has(node.state)
      || !validNodeStage(node)
    ) return false;
    if (nodeHashes.has(node.nodeIdHash)) return false;
    nodeHashes.add(node.nodeIdHash);
    if (node.taskId !== undefined) {
      if (taskIds.has(node.taskId)) return false;
      taskIds.add(node.taskId);
    }
    if (index === 0) {
      if (node.parentOrdinal !== null || node.parentNodeIdHash !== null) return false;
    } else if (
      !Number.isInteger(node.parentOrdinal)
      || node.parentOrdinal === null
      || node.parentOrdinal < 0
      || node.parentOrdinal >= index
      || node.parentNodeIdHash === null
      || !HASH_PATTERN.test(node.parentNodeIdHash)
      || record.nodes[node.parentOrdinal]?.nodeIdHash !== node.parentNodeIdHash
    ) return false;
    if (node.parentOrdinal !== null) {
      const siblings = siblingOrdinals.get(node.parentOrdinal) ?? [];
      siblings.push(node.siblingOrdinal);
      siblingOrdinals.set(node.parentOrdinal, siblings);
    }
    if ([
      "task_created",
      "field_verified",
      "group_formed",
      "structure_verified",
      "verification_failed",
      "verification_mismatch",
    ].includes(node.state) && (typeof node.taskId !== "string" || node.taskId.length === 0)) {
      return false;
    }
    if (node.expectedKind === "action" && ["group_formed", "structure_verified"].includes(node.state)) {
      return false;
    }
    return true;
  });
  if (!nodesValid) return false;
  if ([...siblingOrdinals.values()].some(ordinals =>
    [...ordinals].sort((left, right) => left - right)
      .some((ordinal, index) => ordinal !== index),
  )) return false;
  if (record.state === "reserved" && record.nodes.some(node => node.state !== "pending")) return false;
  if (["retryable_validation_error", "terminal_prewrite_error"].includes(record.state)) {
    if (record.nodes.some(node => node.taskId !== undefined || node.state === "outcome_unknown")) return false;
  }
  if (record.state === "verification_failed") {
    if (
      !record.nodes.some(node => node.taskId !== undefined)
      || record.nodes.some(node =>
        ![
          "task_created",
          "field_verified",
          "group_formed",
          "structure_verified",
          "verification_failed",
          "verification_mismatch",
          "not_attempted",
        ].includes(node.state)
        || (node.state === "not_attempted"
          ? node.taskId !== undefined
          : node.taskId === undefined),
      )
    ) return false;
  }
  if (
    record.state === "outcome_unknown"
    && !record.nodes.some(node => node.state === "outcome_unknown")
  ) return false;
  if (record.state === "verified") {
    if (
      typeof record.replayUntil !== "string"
      || record.nodes.some(node => node.expectedKind === "action"
        ? node.state !== "field_verified"
        : node.state !== "structure_verified")
    ) return false;
  }
  return true;
}

export function ledgerInvariant(reason: string, message: string): never {
  throw new CreateTaskOperationError({
    code: "ledger_invariant_failed",
    message,
    mayHaveWritten: true,
    retrySafe: false,
    reason,
  });
}

export function namespaceCollision(): never {
  return ledgerInvariant(
    "namespace_collision",
    "The create_task idempotency key exists in both V4 and V5 Ledger namespaces.",
  );
}

export function crossNamespaceConflict(mayHaveWritten: boolean): never {
  throw new CreateTaskOperationError({
    code: "idempotency_conflict",
    message: "The idempotency key is already claimed by another create_task contract version.",
    mayHaveWritten,
    retrySafe: false,
    reason: "cross_namespace_key_claim",
  });
}

export function v4RecordMayHaveWritten(record: IdempotencyLedgerRecord): boolean {
  return ![
    "reserved",
    "retryable_validation_error",
    "terminal_prewrite_error",
  ].includes(record.state);
}

export function treeRecordMayHaveWritten(record: TreeTaskLedgerRecord): boolean {
  if (![
    "reserved",
    "retryable_validation_error",
    "terminal_prewrite_error",
  ].includes(record.state)) return true;
  return record.nodes.some(node =>
    node.taskId !== undefined
    || node.state === "mutation_dispatched"
    || node.state === "task_created"
    || node.state === "field_verified"
    || node.state === "group_formed"
    || node.state === "structure_verified"
    || node.state === "verification_failed"
    || node.state === "verification_mismatch"
    || node.state === "outcome_unknown",
  );
}

export async function readV4RecordForNamespaceClaim(
  stateDirectory: string,
  keyHash: string,
): Promise<IdempotencyLedgerRecord | null> {
  const path = join(stateDirectory, "records", `${keyHash}.json`);
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as {
      version?: unknown;
      record?: IdempotencyLedgerRecord;
      checksum?: unknown;
    };
    if (
      parsed.version !== 1
      || parsed.record === undefined
      || parsed.record.keyHash !== keyHash
      || !HASH_PATTERN.test(parsed.record.payloadHash)
      || !V4_STATES.has(parsed.record.state)
      || parsed.checksum !== recordChecksum(parsed.record)
    ) {
      ledgerInvariant("record_integrity_failed", "The V4 create_task Ledger record failed integrity validation.");
    }
    return parsed.record;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    if (error instanceof CreateTaskOperationError) throw error;
    ledgerInvariant("record_read_failed", "The V4 create_task Ledger record could not be read safely.");
  }
}

export async function readTreeRecordForNamespaceClaim(
  stateDirectory: string,
  keyHash: string,
): Promise<TreeTaskLedgerRecord | null> {
  const path = join(stateDirectory, "tree-records", `${keyHash}.json`);
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as PersistedTreeTaskLedgerRecord;
    if (
      parsed.version !== 2
      || parsed.record?.keyHash !== keyHash
      || !validateTreeTaskLedgerRecord(parsed.record)
      || parsed.checksum !== recordChecksum(parsed.record)
    ) {
      ledgerInvariant("record_integrity_failed", "The V5 create_task Tree Ledger record failed integrity validation.");
    }
    return parsed.record;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    if (error instanceof CreateTaskOperationError) throw error;
    ledgerInvariant("record_read_failed", "The V5 create_task Tree Ledger record could not be read safely.");
  }
}
