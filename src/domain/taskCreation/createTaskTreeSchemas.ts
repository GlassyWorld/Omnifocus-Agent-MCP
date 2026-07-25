/**
 * Phase 1 internal-only Tree V5 schema.
 *
 * This module is intentionally not imported by the production Tool definition
 * or registration layer. It has no mutation or OmniFocus dependency.
 */
import { z } from "zod";
import {
  createTaskPublicInputShapeV4,
} from "./createParentTaskSchemas.js";
import {
  canonicalOmniFocusIdSchema,
  validateDateRelationships,
} from "./createTaskSchemas.js";
import {
  TREE_ABSOLUTE_DESIGN_NODE_LIMIT,
  TREE_MAX_CANONICAL_JSON_BYTES,
  TREE_MAX_NOTE_CHARACTERS,
  TREE_MAX_TAGS_PER_NODE,
  TREE_MAX_TAG_REFERENCES,
  TREE_MAX_UNIQUE_TAG_IDS,
} from "./createTaskTreeConstants.js";

const treeNodeTagIdsSchema = z.array(canonicalOmniFocusIdSchema)
  .min(1)
  .max(TREE_MAX_TAGS_PER_NODE);

export const createTaskTreeNodeIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9._:-]{1,64}$/);

const {
  destination: _destination,
  idempotencyKey: _idempotencyKey,
  ...treeNodeTaskShape
} = createTaskPublicInputShapeV4;

export const createTaskTreeNodeSchema = z.object({
  nodeId: createTaskTreeNodeIdSchema,
  parentNodeId: createTaskTreeNodeIdSchema,
  ...treeNodeTaskShape,
  tagIds: treeNodeTagIdsSchema.optional(),
}).strict();

export const createTaskTreeShapeSchema = z.object({
  rootNodeId: createTaskTreeNodeIdSchema,
  nodes: z.array(createTaskTreeNodeSchema)
    .min(1)
    .max(TREE_ABSOLUTE_DESIGN_NODE_LIMIT - 1),
}).strict();

function addDateIssues(
  value: { deferDate?: string; dueDate?: string },
  path: Array<string | number>,
  context: z.RefinementCtx,
): void {
  if (
    value.deferDate !== undefined
    && value.dueDate !== undefined
    && Date.parse(value.dueDate) < Date.parse(value.deferDate)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: [...path, "dueDate"],
      message: "dueDate must not be earlier than deferDate",
    });
  }
}

function addTagUniquenessIssue(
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

export const createTaskTreeInputSchema = z.object({
  ...createTaskPublicInputShapeV4,
  tagIds: treeNodeTagIdsSchema.optional(),
  tree: createTaskTreeShapeSchema,
}).strict().superRefine((value, context) => {
  validateDateRelationships(value, context);
  addTagUniquenessIssue(value.tagIds, [], context);

  let noteCharacters = value.note?.length ?? 0;
  let tagReferences = value.tagIds?.length ?? 0;
  const uniqueTagIds = new Set(value.tagIds ?? []);
  for (const [index, node] of value.tree.nodes.entries()) {
    const path = ["tree", "nodes", index];
    addDateIssues(node, path, context);
    addTagUniquenessIssue(node.tagIds, path, context);
    noteCharacters += node.note?.length ?? 0;
    tagReferences += node.tagIds?.length ?? 0;
    for (const tagId of node.tagIds ?? []) uniqueTagIds.add(tagId);
  }

  if (noteCharacters > TREE_MAX_NOTE_CHARACTERS) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["tree"],
      message: `tree note total must not exceed ${TREE_MAX_NOTE_CHARACTERS} characters`,
    });
  }
  if (tagReferences > TREE_MAX_TAG_REFERENCES) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["tree"],
      message: `tree Tag references must not exceed ${TREE_MAX_TAG_REFERENCES}`,
    });
  }
  if (uniqueTagIds.size > TREE_MAX_UNIQUE_TAG_IDS) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["tree"],
      message: `tree unique Tag IDs must not exceed ${TREE_MAX_UNIQUE_TAG_IDS}`,
    });
  }
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > TREE_MAX_CANONICAL_JSON_BYTES) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["tree"],
      message: "tree JSON must not exceed 96 KiB",
    });
  }
});

export type CreateTaskTreeInput = z.infer<typeof createTaskTreeInputSchema>;
export type CreateTaskTreeNodeInput = z.infer<typeof createTaskTreeNodeSchema>;
