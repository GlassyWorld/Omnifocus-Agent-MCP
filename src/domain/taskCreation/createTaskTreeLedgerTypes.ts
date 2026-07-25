import type { TreeExpectedKind } from "./createTaskTreeTopology.js";

export type TreeTaskLedgerBatchState =
  | "reserved"
  | "retryable_validation_error"
  | "terminal_prewrite_error"
  | "writing"
  | "verified"
  | "verification_failed"
  | "partial_success"
  | "outcome_unknown";

export type TreeTaskLedgerNodeState =
  | "pending"
  | "mutation_dispatched"
  | "prewrite_failed"
  | "task_created"
  | "field_verified"
  | "group_formed"
  | "structure_verified"
  | "verification_failed"
  | "verification_mismatch"
  | "not_attempted"
  | "outcome_unknown";

export type TreeTaskLastVerifiedStage =
  | "task_created"
  | "field_verified"
  | "group_formed"
  | null;

export interface NewTreeLedgerNodeEvidence {
  ordinal: number;
  parentOrdinal: number | null;
  siblingOrdinal: number;
  expectedKind: TreeExpectedKind;
  nodeIdHash: string;
  parentNodeIdHash: string | null;
  nodeSemanticHash: string;
}

export interface TreeTaskLedgerNodeRecord extends NewTreeLedgerNodeEvidence {
  state: TreeTaskLedgerNodeState;
  lastVerifiedStage: TreeTaskLastVerifiedStage;
  taskId?: string;
  resultCode?: string;
}

export interface TreeTaskLedgerRecord {
  keyHash: string;
  payloadHash: string;
  state: TreeTaskLedgerBatchState;
  nodes: TreeTaskLedgerNodeRecord[];
  resultCode?: string;
  createdAt: string;
  updatedAt: string;
  replayUntil?: string;
}

export interface PersistedTreeTaskLedgerRecord {
  version: 2;
  record: TreeTaskLedgerRecord;
  checksum: string;
}
