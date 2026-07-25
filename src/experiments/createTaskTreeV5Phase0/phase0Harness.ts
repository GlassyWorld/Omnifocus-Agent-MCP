/**
 * Phase 0 only: deterministic, in-memory, mutation-incapable Tree V5 harness.
 *
 * There is intentionally no import from JXA primitives, production Ledger,
 * server registration, feature flags, or the production create_task handler.
 */
import { createHash } from "node:crypto";

export type Phase0Branch = "v4" | "v5";
export type Phase0BatchState =
  | "reserved"
  | "writing"
  | "retryable_validation_error"
  | "terminal_prewrite_error"
  | "verification_failed"
  | "verified"
  | "partial_success"
  | "outcome_unknown";
export type Phase0NodeState =
  | "planned"
  | "prewrite_failed"
  | "mutation_dispatched"
  | "task_id_persisted"
  | "field_verified"
  | "group_formed"
  | "outcome_unknown";

export interface Phase0PlanNode {
  nodeId: string;
  parentNodeId?: string;
  expectedChildren: string[];
  tagIds?: string[];
}

export interface Phase0Plan {
  nodes: Phase0PlanNode[];
}

export interface Phase0NodeRecord {
  nodeId: string;
  state: Phase0NodeState;
  taskId?: string;
  reason?: string;
}

export interface Phase0Record {
  branch: Phase0Branch;
  keyHash: string;
  fingerprint: string;
  batchState: Phase0BatchState;
  nodes: Phase0NodeRecord[];
}

export type FailureScope = "node" | "parent_structure" | "tree";

export type Phase0HarnessResult =
  | { code: "verified"; replayed: boolean; nodes: Phase0NodeRecord[] }
  | { code: "retryable_validation_error"; replayed: boolean; reason: string; nodes: Phase0NodeRecord[] }
  | { code: "terminal_prewrite_error"; replayed: boolean; reason: string; nodes: Phase0NodeRecord[] }
  | {
      code: "verification_failed";
      replayed: boolean;
      reason: "readback_unavailable" | "final_verifier_unavailable";
      failureScope: FailureScope;
      failedNodeId?: string;
      nodes: Phase0NodeRecord[];
    }
  | {
      code: "partial_success";
      replayed: boolean;
      failureScope: FailureScope;
      failedNodeId?: string;
      nodes: Phase0NodeRecord[];
      notAttemptedNodeIds: string[];
    }
  | {
      code: "outcome_unknown";
      replayed: boolean;
      uncertainNodeId: string;
      nodes: Phase0NodeRecord[];
      notAttemptedNodeIds: string[];
    }
  | { code: "idempotency_conflict"; mayHaveWritten: boolean }
  | {
      code: "ledger_invariant_failed";
      reason: "namespace_collision";
      mayHaveWritten: true;
      retrySafe: false;
    };

export type PrimitiveOutcome =
  | { kind: "created"; taskId?: string }
  | { kind: "prewrite_failed"; reason: string }
  | { kind: "outcome_unknown" };

export class DeterministicFakePrimitive {
  readonly calls: string[] = [];
  private readonly outcomes = new Map<string, PrimitiveOutcome[]>();

  queue(nodeId: string, ...outcomes: PrimitiveOutcome[]): void {
    this.outcomes.set(nodeId, [...outcomes]);
  }

  async create(node: Phase0PlanNode): Promise<PrimitiveOutcome> {
    this.calls.push(node.nodeId);
    const queue = this.outcomes.get(node.nodeId) ?? [];
    const outcome = queue.shift() ?? { kind: "created" as const };
    this.outcomes.set(node.nodeId, queue);
    if (outcome.kind === "created") {
      return { kind: "created", taskId: outcome.taskId ?? `fake-task-${node.nodeId}` };
    }
    return outcome;
  }
}

type VerificationOutcome =
  | { kind: "verified" }
  | {
      kind: "transient";
      reason: "readback_unavailable" | "final_verifier_unavailable";
      failureScope: FailureScope;
      failedNodeId?: string;
    }
  | { kind: "partial"; failureScope: FailureScope; failedNodeId?: string };

export class DeterministicFakeVerifier {
  readonly calls: Array<{ replay: boolean; nodeCount: number }> = [];
  private outcomes: VerificationOutcome[] = [];

  queue(...outcomes: VerificationOutcome[]): void {
    this.outcomes.push(...outcomes);
  }

  async verify(record: Phase0Record, replay: boolean): Promise<VerificationOutcome> {
    this.calls.push({ replay, nodeCount: record.nodes.length });
    return this.outcomes.shift() ?? { kind: "verified" };
  }
}

export function phase0KeyHash(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export function phase0Fingerprint(plan: Phase0Plan): string {
  return createHash("sha256").update(JSON.stringify(plan)).digest("hex");
}

function recordMayHaveWritten(record: Phase0Record): boolean {
  return record.nodes.some(node =>
    node.taskId !== undefined
    || node.state === "mutation_dispatched"
    || node.state === "outcome_unknown",
  );
}

export class Phase0SharedLedger {
  readonly records = new Map<string, Phase0Record>();
  readonly treeRecords = new Map<string, Phase0Record>();
  private lockTail: Promise<void> = Promise.resolve();

  private async underSharedLock<T>(operation: () => T | Promise<T>): Promise<T> {
    let release!: () => void;
    const previous = this.lockTail;
    this.lockTail = new Promise<void>(resolve => { release = resolve; });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }

  seed(branch: Phase0Branch, key: string, record: Phase0Record): void {
    (branch === "v4" ? this.records : this.treeRecords).set(phase0KeyHash(key), record);
  }

  async reserve(
    branch: Phase0Branch,
    key: string,
    fingerprint: string,
    makeRecord: (keyHash: string) => Phase0Record,
  ): Promise<
    | { kind: "reserved"; record: Phase0Record }
    | { kind: "same_branch"; record: Phase0Record }
    | { kind: "conflict"; mayHaveWritten: boolean }
    | { kind: "namespace_collision" }
  > {
    return this.underSharedLock(() => {
      const keyHash = phase0KeyHash(key);
      const v4 = this.records.get(keyHash);
      const v5 = this.treeRecords.get(keyHash);
      if (v4 !== undefined && v5 !== undefined) return { kind: "namespace_collision" };

      const own = branch === "v4" ? v4 : v5;
      const other = branch === "v4" ? v5 : v4;
      if (other !== undefined) {
        return { kind: "conflict", mayHaveWritten: recordMayHaveWritten(other) };
      }
      if (own !== undefined) {
        if (own.fingerprint !== fingerprint) {
          return { kind: "conflict", mayHaveWritten: recordMayHaveWritten(own) };
        }
        return { kind: "same_branch", record: own };
      }

      const record = makeRecord(keyHash);
      (branch === "v4" ? this.records : this.treeRecords).set(keyHash, record);
      return { kind: "reserved", record };
    });
  }
}

const RETRYABLE_PREWRITE_REASONS = new Set([
  "query_failed",
  "lookup_failed",
  "parent_unreadable",
  "property_unreadable",
]);

function cloneNodes(nodes: Phase0NodeRecord[]): Phase0NodeRecord[] {
  return nodes.map(node => ({ ...node }));
}

export class Phase0TreeEngine {
  constructor(
    private readonly ledger: Phase0SharedLedger,
    private readonly primitive: DeterministicFakePrimitive,
    private readonly verifier: DeterministicFakeVerifier,
  ) {}

  async execute(key: string, plan: Phase0Plan): Promise<Phase0HarnessResult> {
    const fingerprint = phase0Fingerprint(plan);
    const reservation = await this.ledger.reserve("v5", key, fingerprint, keyHash => ({
      branch: "v5",
      keyHash,
      fingerprint,
      batchState: "reserved",
      nodes: plan.nodes.map(node => ({ nodeId: node.nodeId, state: "planned" })),
    }));
    if (reservation.kind === "namespace_collision") {
      return {
        code: "ledger_invariant_failed",
        reason: "namespace_collision",
        mayHaveWritten: true,
        retrySafe: false,
      };
    }
    if (reservation.kind === "conflict") {
      return { code: "idempotency_conflict", mayHaveWritten: reservation.mayHaveWritten };
    }

    const record = reservation.record;
    const replayed = reservation.kind === "same_branch";
    if (replayed) {
      if (record.batchState === "verification_failed") {
        return this.finalizeVerification(record, true);
      }
      if (
        record.batchState === "writing"
        && record.nodes.every(node => node.taskId !== undefined)
      ) {
        record.batchState = "verification_failed";
        return this.finalizeVerification(record, true);
      }
      if (record.batchState === "writing") {
        const uncertain = record.nodes.find(node =>
          node.state === "mutation_dispatched" && node.taskId === undefined,
        );
        if (uncertain !== undefined) {
          uncertain.state = "outcome_unknown";
          record.batchState = "outcome_unknown";
        } else if (recordMayHaveWritten(record)) {
          record.batchState = "partial_success";
        }
        return this.replayResult(record);
      }
      if (record.batchState === "retryable_validation_error" && this.canRetryPrewrite(record)) {
        // The only permitted retry edge: prewrite_failed -> mutation_dispatched.
      } else {
        return this.replayResult(record);
      }
    }

    record.batchState = "writing";
    for (let index = 0; index < plan.nodes.length; index += 1) {
      const planned = plan.nodes[index];
      const node = record.nodes[index];
      if (node.state !== "planned" && node.state !== "prewrite_failed") continue;
      node.state = "mutation_dispatched";
      const outcome = await this.primitive.create(planned);
      if (outcome.kind === "prewrite_failed") {
        node.state = "prewrite_failed";
        node.reason = outcome.reason;
        const hasKnownOrUnknownWrite = record.nodes.some(item =>
          item.taskId !== undefined || item.state === "outcome_unknown",
        );
        if (!hasKnownOrUnknownWrite && RETRYABLE_PREWRITE_REASONS.has(outcome.reason)) {
          record.batchState = "retryable_validation_error";
          return {
            code: "retryable_validation_error",
            replayed,
            reason: outcome.reason,
            nodes: cloneNodes(record.nodes),
          };
        }
        if (!hasKnownOrUnknownWrite) {
          record.batchState = "terminal_prewrite_error";
          return {
            code: "terminal_prewrite_error",
            replayed,
            reason: outcome.reason,
            nodes: cloneNodes(record.nodes),
          };
        }
        record.batchState = "partial_success";
        return {
          code: "partial_success",
          replayed,
          failureScope: "node",
          failedNodeId: node.nodeId,
          nodes: cloneNodes(record.nodes),
          notAttemptedNodeIds: record.nodes.slice(index + 1).map(item => item.nodeId),
        };
      }
      if (outcome.kind === "outcome_unknown") {
        node.state = "outcome_unknown";
        record.batchState = "outcome_unknown";
        return {
          code: "outcome_unknown",
          replayed,
          uncertainNodeId: node.nodeId,
          nodes: cloneNodes(record.nodes),
          notAttemptedNodeIds: record.nodes.slice(index + 1).map(item => item.nodeId),
        };
      }
      node.taskId = outcome.taskId;
      node.state = planned.expectedChildren.length > 0 ? "group_formed" : "field_verified";
    }
    return this.finalizeVerification(record, replayed);
  }

  private canRetryPrewrite(record: Phase0Record): boolean {
    return record.fingerprint.length > 0
      && record.batchState === "retryable_validation_error"
      && record.nodes.every(node => node.taskId === undefined && node.state !== "outcome_unknown")
      && record.nodes.filter(node => node.state === "prewrite_failed").length === 1
      && RETRYABLE_PREWRITE_REASONS.has(
        record.nodes.find(node => node.state === "prewrite_failed")?.reason ?? "",
      );
  }

  private async finalizeVerification(
    record: Phase0Record,
    replayed: boolean,
  ): Promise<Phase0HarnessResult> {
    const verification = await this.verifier.verify(record, replayed);
    if (verification.kind === "transient") {
      record.batchState = "verification_failed";
      return {
        code: "verification_failed",
        replayed,
        reason: verification.reason,
        failureScope: verification.failureScope,
        ...(verification.failedNodeId === undefined ? {} : { failedNodeId: verification.failedNodeId }),
        nodes: cloneNodes(record.nodes),
      };
    }
    if (verification.kind === "partial") {
      record.batchState = "partial_success";
      return {
        code: "partial_success",
        replayed,
        failureScope: verification.failureScope,
        ...(verification.failedNodeId === undefined ? {} : { failedNodeId: verification.failedNodeId }),
        nodes: cloneNodes(record.nodes),
        notAttemptedNodeIds: [],
      };
    }
    record.batchState = "verified";
    return { code: "verified", replayed, nodes: cloneNodes(record.nodes) };
  }

  private replayResult(record: Phase0Record): Phase0HarnessResult {
    const nodes = cloneNodes(record.nodes);
    if (record.batchState === "verified") return { code: "verified", replayed: true, nodes };
    if (record.batchState === "partial_success") {
      return {
        code: "partial_success",
        replayed: true,
        failureScope: "tree",
        nodes,
        notAttemptedNodeIds: nodes.filter(node => node.state === "planned").map(node => node.nodeId),
      };
    }
    if (record.batchState === "outcome_unknown") {
      const uncertain = nodes.find(node => node.state === "outcome_unknown");
      return {
        code: "outcome_unknown",
        replayed: true,
        uncertainNodeId: uncertain?.nodeId ?? "unknown",
        nodes,
        notAttemptedNodeIds: nodes.filter(node => node.state === "planned").map(node => node.nodeId),
      };
    }
    const failed = nodes.find(node => node.state === "prewrite_failed");
    if (record.batchState === "terminal_prewrite_error") {
      return {
        code: "terminal_prewrite_error",
        replayed: true,
        reason: failed?.reason ?? "terminal_prewrite_error",
        nodes,
      };
    }
    return {
      code: "retryable_validation_error",
      replayed: true,
      reason: failed?.reason ?? "not_retryable",
      nodes,
    };
  }
}

export interface Phase0TagFact {
  requestedId: string;
  canonicalId: string;
  active: boolean;
  ancestorIds: string[];
}

export function prevalidateUniqueTreeTags(facts: Phase0TagFact[]): void {
  const requested = new Set<string>();
  for (const fact of facts) {
    if (requested.has(fact.requestedId)) throw new Error("duplicate unique Tag lookup");
    requested.add(fact.requestedId);
    if (fact.canonicalId !== fact.requestedId) throw new Error("Tag identity mismatch");
    if (!fact.active) throw new Error("Tag must be Active");
    if (fact.ancestorIds.includes(fact.canonicalId)) throw new Error("invalid Tag ancestry");
  }
}

export function validatePerNodeTagSet(tagIds: string[], facts: Phase0TagFact[]): void {
  if (new Set(tagIds).size !== tagIds.length) throw new Error("duplicate node Tag");
  const byId = new Map(facts.map(fact => [fact.canonicalId, fact]));
  for (const tagId of tagIds) {
    const fact = byId.get(tagId);
    if (fact === undefined) throw new Error("unvalidated node Tag");
    if (fact.ancestorIds.some(ancestorId => tagIds.includes(ancestorId))) {
      throw new Error("mutually exclusive ancestor and descendant Tags");
    }
  }
}

export function verifyExactNodeTagSet(expected: string[], actual: string[]): void {
  if (expected.length !== actual.length || expected.some(tagId => !actual.includes(tagId))) {
    throw new Error("exact node Tag set mismatch");
  }
}

export function verifyDirectChildren(
  expected: string[],
  actual: string[],
  mode: "initial" | "successful_replay",
): { warnings: string[] } {
  const expectedSet = new Set(expected);
  const actualExpectedOrder = actual.filter(id => expectedSet.has(id));
  const missing = expected.filter(id => !actual.includes(id));
  if (missing.length > 0 || actualExpectedOrder.some((id, index) => id !== expected[index])) {
    throw new Error("parent_structure mismatch");
  }
  const extra = actual.filter(id => !expectedSet.has(id));
  if (mode === "initial" && extra.length > 0) throw new Error("parent_structure mismatch");
  return {
    warnings: extra.length === 0 ? [] : ["replayed_current_state_changed"],
  };
}

export async function collectNodewiseReplay<T>(
  nodes: Phase0NodeRecord[],
  read: (taskId: string) => Promise<T>,
): Promise<Array<{ nodeId: string; taskId?: string; current?: T; unavailable?: true }>> {
  const reports = [];
  for (const node of nodes) {
    if (node.taskId === undefined) {
      reports.push({ nodeId: node.nodeId });
      continue;
    }
    try {
      reports.push({ nodeId: node.nodeId, taskId: node.taskId, current: await read(node.taskId) });
    } catch {
      reports.push({ nodeId: node.nodeId, taskId: node.taskId, unavailable: true as const });
    }
  }
  return reports;
}
