/**
 * Phase 0 only: registration-unreachable, mutation-incapable protocol spike.
 *
 * This module must not be imported by src/serverRegistration.ts or the
 * production create_task handler. It models only the proposed V5 wire
 * contract and deterministic local round-trips.
 */
import { z } from "zod";
import {
  createTaskPublicCreatedTaskViewSchemaV4,
  createTaskPublicInputShapeV4,
  createTaskPublicSuccessSchemaV4,
} from "../../domain/taskCreation/createParentTaskSchemas.js";
import { validateDateRelationships } from "../../domain/taskCreation/createTaskSchemas.js";

export const phase0TreeNodeIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9._:-]{1,64}$/);

const {
  destination: _destination,
  idempotencyKey: _idempotencyKey,
  ...phase0NodeTaskShape
} = createTaskPublicInputShapeV4;

export const phase0TreeNodeSchema = z.object({
  nodeId: phase0TreeNodeIdSchema,
  parentNodeId: phase0TreeNodeIdSchema,
  ...phase0NodeTaskShape,
}).strict();

export const phase0TreeSchema = z.object({
  rootNodeId: phase0TreeNodeIdSchema,
  nodes: z.array(phase0TreeNodeSchema).min(1).max(19),
}).strict();

export const phase0WireInputSchema = z.object({
  ...createTaskPublicInputShapeV4,
  tree: phase0TreeSchema.optional(),
}).strict();

export type Phase0WireInput = z.infer<typeof phase0WireInputSchema>;

function validateUniqueTagIds(
  tagIds: string[] | undefined,
  path: Array<string | number>,
  context: z.RefinementCtx,
): void {
  if (tagIds !== undefined && new Set(tagIds).size !== tagIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: [...path, "tagIds"],
      message: "tagIds must be unique per node",
    });
  }
}

export const phase0RelationAwareInputSchema = phase0WireInputSchema.superRefine(
  (value, context) => {
    validateDateRelationships(value, context);
    validateUniqueTagIds(value.tagIds, [], context);
    if (value.tree === undefined) return;

    const knownIds = new Set<string>([value.tree.rootNodeId]);
    const depths = new Map<string, number>([[value.tree.rootNodeId, 1]]);
    let noteCharacters = value.note?.length ?? 0;
    let tagReferences = value.tagIds?.length ?? 0;
    const uniqueTagIds = new Set(value.tagIds ?? []);

    value.tree.nodes.forEach((node, index) => {
      const path = ["tree", "nodes", index];
      validateDateRelationships(node, {
        ...context,
        addIssue(issue) {
          context.addIssue({ ...issue, path: [...path, ...(issue.path ?? [])] });
        },
      });
      validateUniqueTagIds(node.tagIds, path, context);

      if (knownIds.has(node.nodeId)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [...path, "nodeId"],
          message: "rootNodeId and nodeId values must be unique",
        });
      }
      if (!knownIds.has(node.parentNodeId)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [...path, "parentNodeId"],
          message: "parentNodeId must reference the root or an earlier node",
        });
      }

      const parentDepth = depths.get(node.parentNodeId);
      if (parentDepth !== undefined) {
        const depth = parentDepth + 1;
        depths.set(node.nodeId, depth);
        if (depth > 5) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [...path, "parentNodeId"],
            message: "tree depth must not exceed 5",
          });
        }
      }
      knownIds.add(node.nodeId);
      noteCharacters += node.note?.length ?? 0;
      tagReferences += node.tagIds?.length ?? 0;
      for (const tagId of node.tagIds ?? []) uniqueTagIds.add(tagId);
    });

    if (noteCharacters > 50_000) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tree"],
        message: "tree note total must not exceed 50000 characters",
      });
    }
    if (tagReferences > 50) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tree"],
        message: "tree Tag references must not exceed 50",
      });
    }
    if (uniqueTagIds.size > 20) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tree"],
        message: "tree unique Tag IDs must not exceed 20",
      });
    }
    if (Buffer.byteLength(JSON.stringify(value), "utf8") > 96 * 1024) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tree"],
        message: "canonical tree JSON must not exceed 96 KiB",
      });
    }
  },
);

export const phase0CreatedTreeTaskSchema = createTaskPublicCreatedTaskViewSchemaV4
  .extend({
    kind: z.enum(["action", "action_group"]),
  })
  .strict();

export const phase0CreatedTreeSchema = z.object({
  nodes: z.array(z.object({
    nodeId: phase0TreeNodeIdSchema,
    task: phase0CreatedTreeTaskSchema,
  }).strict()).min(2).max(20),
}).strict();

export const phase0WireSuccessSchema = createTaskPublicSuccessSchemaV4.extend({
  createdTree: phase0CreatedTreeSchema.optional(),
}).strict();

export const phase0OutputSchema = phase0WireSuccessSchema.shape;
export type Phase0WireSuccess = z.infer<typeof phase0WireSuccessSchema>;

const phase0FailureScopeSchema = z.enum(["node", "parent_structure", "tree"]);
const phase0KnownNodeSchema = z.object({
  nodeId: phase0TreeNodeIdSchema,
  taskId: z.string().min(1).optional(),
  state: z.enum([
    "planned",
    "prewrite_failed",
    "task_created",
    "field_verified",
    "group_formed",
    "structure_verified",
    "outcome_unknown",
    "not_attempted",
  ]),
}).strict();

export const phase0PartialErrorSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.literal("partial_success"),
    reportComplete: z.literal(true),
    mayHaveWritten: z.literal(true),
    retrySafe: z.literal(false),
    failureScope: phase0FailureScopeSchema,
    failedNodeId: phase0TreeNodeIdSchema.optional(),
    knownNodes: z.array(phase0KnownNodeSchema),
    notAttemptedNodeIds: z.array(phase0TreeNodeIdSchema),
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

export const phase0VerificationErrorSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.literal("verification_failed"),
    reason: z.enum(["readback_unavailable", "final_verifier_unavailable"]),
    reportComplete: z.literal(false),
    mayHaveWritten: z.literal(true),
    retrySafe: z.literal(false),
    failureScope: phase0FailureScopeSchema,
    failedNodeId: phase0TreeNodeIdSchema.optional(),
    knownNodes: z.array(phase0KnownNodeSchema),
    notAttemptedNodeIds: z.tuple([]),
  }).strict(),
}).strict();

export const phase0UnknownErrorSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.literal("outcome_unknown"),
    reason: z.literal("outcome_unknown"),
    reportComplete: z.literal(false),
    mayHaveWritten: z.literal(true),
    retrySafe: z.literal(false),
    uncertainNodeId: phase0TreeNodeIdSchema,
    knownNodes: z.array(phase0KnownNodeSchema),
    notAttemptedNodeIds: z.array(phase0TreeNodeIdSchema),
  }).strict(),
}).strict();

export const phase0ResultSchema = z.union([
  phase0WireSuccessSchema,
  phase0PartialErrorSchema,
  phase0VerificationErrorSchema,
  phase0UnknownErrorSchema,
]);
export type Phase0Result = z.infer<typeof phase0ResultSchema>;

export function parsePhase0SuccessForInput(
  rawInput: unknown,
  rawOutput: unknown,
): { input: Phase0WireInput; output: Phase0WireSuccess } {
  const input = phase0RelationAwareInputSchema.parse(rawInput);
  const output = phase0WireSuccessSchema.parse(rawOutput);
  const isTreeInput = input.tree !== undefined;
  if (isTreeInput !== (output.createdTree !== undefined)) {
    throw new Error("V4/V5 input-output branch relation mismatch");
  }
  if (input.tree !== undefined && output.createdTree !== undefined) {
    const expected = new Set([
      input.tree.rootNodeId,
      ...input.tree.nodes.map(node => node.nodeId),
    ]);
    const actual = output.createdTree.nodes.map(node => node.nodeId);
    if (actual.length !== expected.size || actual.some(nodeId => !expected.has(nodeId))) {
      throw new Error("createdTree node IDs must exactly match the input tree");
    }
  }
  return { input, output };
}

export function parsePhase0ResultForInput(
  rawInput: unknown,
  rawResult: unknown,
): { input: Phase0WireInput; result: Phase0Result } {
  const input = phase0RelationAwareInputSchema.parse(rawInput);
  const result = phase0ResultSchema.parse(rawResult);
  if (result.success) parsePhase0SuccessForInput(input, result);
  return { input, result };
}

export function makePhase0Success(
  input: Phase0WireInput,
  replayed = false,
): Phase0WireSuccess {
  const rootNodeId = input.tree?.rootNodeId ?? "v4-root";
  const childIdsByParent = new Map<string, string[]>();
  for (const node of input.tree?.nodes ?? []) {
    const children = childIdsByParent.get(node.parentNodeId) ?? [];
    children.push(node.nodeId);
    childIdsByParent.set(node.parentNodeId, children);
  }
  const allNodes = input.tree === undefined
    ? []
    : [
        { nodeId: rootNodeId, name: input.name },
        ...input.tree.nodes.map(node => ({ nodeId: node.nodeId, name: node.name })),
      ];
  const makeTask = (nodeId: string, name: string) => ({
    id: `fake-task-${nodeId}`,
    name,
    note: "",
    location: { kind: "inbox" as const },
    plannedDate: null,
    dueDate: null,
    deferDate: null,
    flagged: false,
    estimatedMinutes: null,
    kind: childIdsByParent.has(nodeId) ? "action_group" as const : "action" as const,
  });
  const created = makeTask(rootNodeId, input.name);
  const output: Phase0WireSuccess = {
    success: true,
    created: {
      id: created.id,
      name: created.name,
      note: created.note,
      location: created.location,
      plannedDate: created.plannedDate,
      dueDate: created.dueDate,
      deferDate: created.deferDate,
      flagged: created.flagged,
      estimatedMinutes: created.estimatedMinutes,
    },
    idempotency: {
      key: input.idempotencyKey,
      replayed,
      replayUntil: "2026-07-25T00:00:00.000Z",
    },
    warnings: [],
  };
  if (input.tree !== undefined) {
    output.createdTree = {
      nodes: allNodes.map(node => ({
        nodeId: node.nodeId,
        task: makeTask(node.nodeId, node.name),
      })),
    };
  }
  return output;
}
