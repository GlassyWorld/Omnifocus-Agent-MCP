import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { z } from "zod";
import type { CanonicalCreateTaskTreeNodeFields } from "./createTaskTreeCanonicalizer.js";
import {
  isVerifiedBatchParentPlacement,
  type VerifiedBatchParentPlacement,
} from "./createTaskTreeProvenance.js";

const boundedId = z.string().min(1).max(512);
const expectedContextSchema = z.object({
  inInbox: z.boolean(),
  projectId: boundedId.nullable(),
  parentId: boundedId.nullable(),
}).strict();

const externalPlacementSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("externalInbox"), expectedProjectId: z.null() }).strict(),
  z.object({
    kind: z.literal("externalProject"),
    projectId: boundedId,
    expectedProjectId: boundedId,
  }).strict(),
  z.object({
    kind: z.literal("externalParent"),
    parentTaskId: boundedId,
    expectedProjectId: boundedId.nullable(),
  }).strict(),
  z.object({
    kind: z.literal("batchParent"),
    parentTaskId: boundedId,
    parentNodeOrdinal: z.number().int().nonnegative(),
    parentNodeSemanticHash: z.string().regex(/^[a-f0-9]{64}$/),
    expectedProjectId: boundedId.nullable(),
  }).strict(),
]);

export type TreeNodePlacement =
  | { kind: "externalInbox"; expectedProjectId: null }
  | { kind: "externalProject"; projectId: string; expectedProjectId: string }
  | { kind: "externalParent"; parentTaskId: string; expectedProjectId: string | null }
  | VerifiedBatchParentPlacement;

export interface TreeNodePrimitiveRequest extends CanonicalCreateTaskTreeNodeFields {
  placement: TreeNodePlacement;
}

export interface TreeNodePrimitiveExecutor {
  execute(scriptPath: string, payload: unknown): Promise<unknown>;
}

export type TreeNodePrimitiveFailureCategory =
  | "payload_validation_failed"
  | "destination_not_found"
  | "destination_not_allowed"
  | "destination_not_active"
  | "destination_validation_failed"
  | "tag_not_found"
  | "tag_not_allowed"
  | "mutually_exclusive_tags"
  | "tag_validation_failed"
  | "postcreate_failure"
  | "unknown";

export type TreeNodePrimitiveResult =
  | {
      success: true;
      taskId: string;
      placement: z.infer<typeof expectedContextSchema>;
      tagIds: string[];
    }
  | {
      success: false;
      phase: "prewrite" | "postcreate" | "unknown";
      errorCategory: TreeNodePrimitiveFailureCategory;
      taskId?: string;
      reason?: string;
    };

const requestSchema = z.object({
  placement: externalPlacementSchema,
  name: z.string().min(1).max(500),
  note: z.string().max(20_000),
  plannedDate: z.string().datetime({ offset: true }).nullable(),
  dueDate: z.string().datetime({ offset: true }).nullable(),
  deferDate: z.string().datetime({ offset: true }).nullable(),
  flagged: z.boolean(),
  estimatedMinutes: z.number().int().positive().max(10_080).nullable(),
  tagIds: z.array(boundedId).max(5).refine(values => new Set(values).size === values.length),
}).strict();

const failureCategorySchema = z.enum([
  "payload_validation_failed",
  "destination_not_found",
  "destination_not_allowed",
  "destination_not_active",
  "destination_validation_failed",
  "tag_not_found",
  "tag_not_allowed",
  "mutually_exclusive_tags",
  "tag_validation_failed",
  "postcreate_failure",
  "unknown",
]);

const resultSchema = z.discriminatedUnion("success", [
  z.object({
    success: z.literal(true),
    taskId: boundedId,
    placement: expectedContextSchema,
    tagIds: z.array(boundedId).max(5),
  }).strict(),
  z.object({
    success: z.literal(false),
    phase: z.enum(["prewrite", "postcreate", "unknown"]),
    errorCategory: failureCategorySchema,
    taskId: boundedId.nullable().optional(),
    reason: z.string().min(1).max(100).nullable().optional(),
  }).strict(),
]);

export const TREE_NODE_PREWRITE_REASONS: Readonly<Record<
  Exclude<TreeNodePrimitiveFailureCategory, "postcreate_failure" | "unknown">,
  readonly string[]
>> = {
  payload_validation_failed: ["schema_drift"],
  destination_not_found: ["not_found"],
  destination_not_allowed: ["project_root_not_allowed", "unsupported_parent_kind"],
  destination_not_active: [
    "self_completed",
    "self_dropped",
    "ancestor_completed",
    "ancestor_dropped",
    "project_not_active",
    "dropped_folder_ancestor",
  ],
  destination_validation_failed: [
    "query_failed",
    "schema_drift",
    "unknown_status",
    "malformed_id",
    "canonical_id_mismatch",
    "parent_chain_unreadable",
    "ancestor_state_unknown",
    "parent_chain_cycle",
    "orphan_parent",
    "project_context_drift",
  ],
  tag_not_found: ["not_found"],
  tag_not_allowed: ["self_on_hold", "self_dropped", "ancestor_on_hold", "ancestor_dropped"],
  mutually_exclusive_tags: ["mutually_exclusive"],
  tag_validation_failed: [
    "duplicate_requested_id",
    "lookup_failed",
    "canonical_id_mismatch",
    "malformed_id",
    "unknown_status",
    "parent_unreadable",
    "property_unreadable",
    "parent_cycle",
    "schema_drift",
  ],
};

export async function createTaskTreeNode(
  request: TreeNodePrimitiveRequest,
  executor: TreeNodePrimitiveExecutor,
): Promise<TreeNodePrimitiveResult> {
  if (
    request.placement.kind === "batchParent"
    && !isVerifiedBatchParentPlacement(request.placement)
  ) return prewritePayloadFailure();

  const parsedRequest = requestSchema.safeParse(request);
  if (!parsedRequest.success) return prewritePayloadFailure();
  const payload = {
    ...parsedRequest.data,
    plannedDateEpochMs: toEpochMilliseconds(parsedRequest.data.plannedDate),
    dueDateEpochMs: toEpochMilliseconds(parsedRequest.data.dueDate),
    deferDateEpochMs: toEpochMilliseconds(parsedRequest.data.deferDate),
  };
  delete (payload as Partial<typeof payload>).plannedDate;
  delete (payload as Partial<typeof payload>).dueDate;
  delete (payload as Partial<typeof payload>).deferDate;

  let raw: unknown;
  try {
    raw = await executor.execute(resolveTreeNodeScriptPath(), payload);
  } catch {
    return { success: false, phase: "unknown", errorCategory: "unknown" };
  }
  const parsedResult = resultSchema.safeParse(raw);
  if (!parsedResult.success) {
    return { success: false, phase: "unknown", errorCategory: "unknown" };
  }
  const result = parsedResult.data;
  if (result.success) {
    if (!successMatchesRequest(result, parsedRequest.data)) {
      return {
        success: false,
        phase: "postcreate",
        errorCategory: "postcreate_failure",
        taskId: result.taskId,
      };
    }
    return {
      success: true,
      taskId: result.taskId,
      placement: result.placement,
      tagIds: sortedUnique(result.tagIds)!,
    };
  }
  if (!hasTrustedFailureCombination(result)) {
    return { success: false, phase: "unknown", errorCategory: "unknown" };
  }
  return {
    success: false,
    phase: result.phase,
    errorCategory: result.errorCategory,
    ...(result.taskId == null ? {} : { taskId: result.taskId }),
    ...(result.reason == null ? {} : { reason: result.reason }),
  };
}

function prewritePayloadFailure(): TreeNodePrimitiveResult {
  return {
    success: false,
    phase: "prewrite",
    errorCategory: "payload_validation_failed",
    reason: "schema_drift",
  };
}

function hasTrustedFailureCombination(
  result: Extract<z.infer<typeof resultSchema>, { success: false }>,
): boolean {
  const hasTaskId = result.taskId !== undefined && result.taskId !== null;
  if (result.phase === "unknown") {
    return result.errorCategory === "unknown" && !hasTaskId && result.reason == null;
  }
  if (result.phase === "postcreate") {
    return result.errorCategory === "postcreate_failure" && result.reason == null;
  }
  if (
    hasTaskId
    || result.reason == null
    || result.errorCategory === "postcreate_failure"
    || result.errorCategory === "unknown"
  ) return false;
  return TREE_NODE_PREWRITE_REASONS[result.errorCategory].includes(result.reason);
}

function successMatchesRequest(
  result: Extract<z.infer<typeof resultSchema>, { success: true }>,
  request: z.infer<typeof requestSchema>,
): boolean {
  const actualTags = sortedUnique(result.tagIds);
  if (
    actualTags === null
    || JSON.stringify(actualTags) !== JSON.stringify([...request.tagIds].sort(compareCodeUnits))
  ) return false;
  const expected = expectedPlacement(request.placement);
  return result.placement.inInbox === expected.inInbox
    && result.placement.projectId === expected.projectId
    && result.placement.parentId === expected.parentId;
}

function expectedPlacement(
  placement: z.infer<typeof externalPlacementSchema>,
): z.infer<typeof expectedContextSchema> {
  if (placement.kind === "externalInbox") {
    return { inInbox: true, projectId: null, parentId: null };
  }
  if (placement.kind === "externalProject") {
    return { inInbox: false, projectId: placement.projectId, parentId: placement.projectId };
  }
  return {
    inInbox: false,
    projectId: placement.expectedProjectId,
    parentId: placement.parentTaskId,
  };
}

function sortedUnique(values: readonly string[]): string[] | null {
  if (new Set(values).size !== values.length) return null;
  return [...values].sort(compareCodeUnits);
}

function toEpochMilliseconds(value: string | null): number | null {
  return value === null ? null : Date.parse(value);
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function resolveTreeNodeScriptPath(): string {
  return join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "utils",
    "omnifocusScripts",
    "createTaskTreeNode.js",
  );
}

export const _testExports = {
  expectedPlacement,
  hasTrustedFailureCombination,
  requestSchema,
  resultSchema,
  sortedUnique,
};
