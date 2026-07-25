import { z } from "zod";
import {
  createTaskPublicCreatedTaskViewSchemaV4,
  createTaskPublicInputShapeV4,
  createTaskPublicSuccessSchemaV4,
  createTaskInputSchemaV4,
  type CreateTaskInputV4,
} from "./createParentTaskSchemas.js";
import {
  createTaskTreeInputSchema,
  createTaskTreeNodeIdSchema,
  createTaskTreeNodeSchema,
  type CreateTaskTreeInput,
} from "./createTaskTreeSchemas.js";
import { TREE_PUBLIC_DISABLED_CONTRACT_NODE_LIMIT } from "./createTaskTreeConstants.js";
import { canonicalizeCreateTaskTreeInput } from "./createTaskTreeCanonicalizer.js";
import { buildTreeExecutionPlan } from "./createTaskTreeTopology.js";

export const createTaskTreePublicShapeSchema = z.object({
  rootNodeId: createTaskTreeNodeIdSchema,
  nodes: z.array(createTaskTreeNodeSchema)
    .min(1)
    .max(TREE_PUBLIC_DISABLED_CONTRACT_NODE_LIMIT - 1),
}).strict();

/** Raw strict object published through tools/list. Runtime uses parseCreateTaskPublicInput. */
export const createTaskPublicWireInputSchema = z.object({
  ...createTaskPublicInputShapeV4,
  tree: createTaskTreePublicShapeSchema.optional(),
}).strict();

export type CreateTaskPublicWireInput = z.infer<typeof createTaskPublicWireInputSchema>;
export type ParsedCreateTaskPublicInput =
  | { branch: "v4"; input: CreateTaskInputV4 }
  | { branch: "tree"; input: CreateTaskTreeInput };

export function parseCreateTaskPublicInput(raw: unknown): ParsedCreateTaskPublicInput {
  const wire = createTaskPublicWireInputSchema.parse(raw);
  if (wire.tree === undefined) {
    return { branch: "v4", input: createTaskInputSchemaV4.parse(wire) };
  }
  // Re-run the internal relation-aware validator after the publishable raw object parser.
  const input = createTaskTreeInputSchema.parse(wire);
  // The schema owns aggregate field limits; the immutable plan builder owns
  // parent-first, uniqueness, depth and sibling-order topology validation.
  buildTreeExecutionPlan(canonicalizeCreateTaskTreeInput(input));
  return { branch: "tree", input };
}

export const createdTreeTaskSchema = createTaskPublicCreatedTaskViewSchemaV4
  .extend({ kind: z.enum(["action", "action_group"]) })
  .strict();

export type CreatedTreeTask = z.infer<typeof createdTreeTaskSchema>;

export const createdTreeSchema = z.object({
  nodes: z.array(z.object({
    nodeId: createTaskTreeNodeIdSchema,
    task: createdTreeTaskSchema,
  }).strict())
    .min(2)
    .max(TREE_PUBLIC_DISABLED_CONTRACT_NODE_LIMIT),
}).strict();

export const createTaskPublicWireSuccessSchema = createTaskPublicSuccessSchemaV4.extend({
  createdTree: createdTreeSchema.optional(),
}).strict();

export const createTaskPublicWireOutputShape = createTaskPublicWireSuccessSchema.shape;
export type CreateTaskPublicWireSuccess = z.infer<typeof createTaskPublicWireSuccessSchema>;

export const createTaskTreeFailureScopeSchema = z.enum(["node", "parent_structure", "tree"]);
export const createTaskTreePublicNodeStateSchema = z.enum([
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
export const createTaskTreePublicKnownNodeSchema = z.object({
  nodeId: createTaskTreeNodeIdSchema,
  state: createTaskTreePublicNodeStateSchema,
  taskId: z.string().min(1).optional(),
}).strict();

const treePublicReportShape = {
  knownNodes: z.array(createTaskTreePublicKnownNodeSchema),
  notAttemptedNodeIds: z.array(createTaskTreeNodeIdSchema),
} as const;

const treePublicScopedFailureShape = {
  ...treePublicReportShape,
  failureScope: createTaskTreeFailureScopeSchema,
  failedNodeId: createTaskTreeNodeIdSchema.optional(),
} as const;

export const createTaskTreePartialErrorResponseSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.literal("partial_success"),
    reportComplete: z.literal(true),
    mayHaveWritten: z.literal(true),
    retrySafe: z.literal(false),
    ...treePublicScopedFailureShape,
  }).strict().superRefine((error, context) => {
    if (error.failureScope === "node" && error.failedNodeId === undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["failedNodeId"],
        message: "failedNodeId is required for node-scoped partial failure",
      });
    }
  }),
}).strict();

export const createTaskTreeVerificationErrorResponseSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.literal("verification_failed"),
    reason: z.enum(["readback_unavailable", "final_verifier_unavailable"]),
    reportComplete: z.literal(false),
    mayHaveWritten: z.literal(true),
    retrySafe: z.literal(false),
    ...treePublicScopedFailureShape,
  }).strict(),
}).strict();

export const createTaskTreeUnknownErrorResponseSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.literal("outcome_unknown"),
    reason: z.literal("outcome_unknown"),
    reportComplete: z.literal(false),
    mayHaveWritten: z.literal(true),
    retrySafe: z.literal(false),
    uncertainNodeId: createTaskTreeNodeIdSchema,
    ...treePublicReportShape,
    failureScope: createTaskTreeFailureScopeSchema.optional(),
    failedNodeId: createTaskTreeNodeIdSchema.optional(),
  }).strict(),
}).strict();

const ordinalEvidenceSchema = z.object({
  ordinal: z.number().int().nonnegative(),
  state: createTaskTreePublicNodeStateSchema,
}).strict();

export const createTaskTreeExpiredReplayErrorResponseSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.literal("duplicate_request"),
    reason: z.literal("replay_window_expired"),
    mayHaveWritten: z.literal(true),
    retrySafe: z.literal(false),
    knownOrdinals: z.array(ordinalEvidenceSchema),
    notAttemptedOrdinals: z.array(z.number().int().nonnegative()),
    failedOrdinal: z.number().int().nonnegative().optional(),
    failureScope: createTaskTreeFailureScopeSchema.optional(),
  }).strict(),
}).strict();

export function parseCreateTaskPublicSuccessForInput(
  parsedInput: ParsedCreateTaskPublicInput,
  raw: unknown,
): CreateTaskPublicWireSuccess {
  const output = createTaskPublicWireSuccessSchema.parse(raw);
  if (parsedInput.branch === "v4") {
    if (output.createdTree !== undefined) {
      throw new Error("V4 create_task output must not contain createdTree.");
    }
    return output;
  }
  if (output.createdTree === undefined) {
    throw new Error("Tree create_task output must contain createdTree.");
  }
  const expected = [
    parsedInput.input.tree.rootNodeId,
    ...parsedInput.input.tree.nodes.map(node => node.nodeId),
  ];
  const actual = output.createdTree.nodes.map(node => node.nodeId);
  if (actual.length !== expected.length || actual.some((nodeId, index) => nodeId !== expected[index])) {
    throw new Error("createdTree nodes must follow the frozen canonical ordinal order.");
  }
  return output;
}
