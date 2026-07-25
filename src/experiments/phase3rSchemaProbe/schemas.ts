import { z } from "zod";

export const PHASE3R_TREE_PUBLIC_NODE_LIMIT = 5;
export const PHASE3R_TREE_MAX_DEPTH = 5;
export const PHASE3R_TREE_MAX_TAGS_PER_NODE = 5;
export const PHASE3R_TREE_MAX_UNIQUE_TAG_IDS = 20;
export const PHASE3R_TREE_MAX_TAG_REFERENCES = 50;
export const PHASE3R_TREE_MAX_NOTE_CHARACTERS = 50_000;
export const PHASE3R_TREE_MAX_CANONICAL_JSON_BYTES = 96 * 1024;

function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (index + 1 >= value.length) return true;
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

const canonicalIdSchema = z.string().min(1);
const absoluteDateTimeSchema = z
  .string()
  .datetime({ offset: true })
  .refine(value => /(?:Z|[+-]\d{2}:\d{2})$/.test(value), {
    message: "datetime must include Z or an explicit UTC offset",
  });
const idempotencyKeySchema = z.string().uuid();
const tagIdsSchema = z
  .array(canonicalIdSchema)
  .min(1)
  .max(PHASE3R_TREE_MAX_TAGS_PER_NODE)
  .describe(
    "1-5 unique canonical IDs of existing OmniFocus Tags; names, paths, and automatic Tag creation are not accepted.",
  );
const treeNodeTagIdsSchema = z
  .array(canonicalIdSchema)
  .min(1)
  .max(PHASE3R_TREE_MAX_TAGS_PER_NODE);

const destinationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("inbox") }).strict(),
  z.object({
    kind: z.literal("project"),
    projectId: canonicalIdSchema,
  }).strict(),
  z.object({
    kind: z.literal("parentTask"),
    parentTaskId: canonicalIdSchema,
  }).strict(),
]);

const baseTaskInputShape = {
  name: z.string().trim().min(1).max(500).refine(value => !hasLoneSurrogate(value), {
    message: "name must contain well-formed Unicode",
  }),
  note: z.string().max(20_000).refine(value => !hasLoneSurrogate(value), {
    message: "note must contain well-formed Unicode",
  }).optional(),
  plannedDate: absoluteDateTimeSchema.optional(),
  dueDate: absoluteDateTimeSchema.optional(),
  deferDate: absoluteDateTimeSchema.optional(),
  flagged: z.boolean().optional(),
  estimatedMinutes: z.number().int().positive().max(10_080).optional(),
} as const;

const publicV4InputShape = {
  ...baseTaskInputShape,
  destination: destinationSchema,
  idempotencyKey: idempotencyKeySchema,
  tagIds: tagIdsSchema.optional(),
} as const;

export const phase3rV4InputSchema = z.object(publicV4InputShape).strict();

export const phase3rTreeNodeIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9._:-]{1,64}$/);

const phase3rTreeNodeSchema = z.object({
  nodeId: phase3rTreeNodeIdSchema,
  parentNodeId: phase3rTreeNodeIdSchema,
  ...baseTaskInputShape,
  tagIds: treeNodeTagIdsSchema.optional(),
}).strict();

export const phase3rTreeShapeSchema = z.object({
  rootNodeId: phase3rTreeNodeIdSchema,
  nodes: z.array(phase3rTreeNodeSchema)
    .min(1)
    .max(PHASE3R_TREE_PUBLIC_NODE_LIMIT - 1),
}).strict();

export const phase3rPhase3WireInputSchema = z.object({
  ...publicV4InputShape,
  tree: phase3rTreeShapeSchema.optional(),
}).strict();

export const phase3rRequiredTreeInputSchema = z.object({
  ...publicV4InputShape,
  tree: phase3rTreeShapeSchema,
}).strict();

function validateDateOrder(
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

function validateUniqueTags(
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

function validateTreeRelations(
  value: z.infer<typeof phase3rRequiredTreeInputSchema>,
  context: z.RefinementCtx,
): void {
  validateDateOrder(value, [], context);
  validateUniqueTags(value.tagIds, [], context);

  let noteCharacters = value.note?.length ?? 0;
  let tagReferences = value.tagIds?.length ?? 0;
  const uniqueTagIds = new Set(value.tagIds ?? []);
  const seen = new Set([value.tree.rootNodeId]);
  const depths = new Map([[value.tree.rootNodeId, 1]]);

  for (const [index, node] of value.tree.nodes.entries()) {
    const path = ["tree", "nodes", index];
    validateDateOrder(node, path, context);
    validateUniqueTags(node.tagIds, path, context);
    noteCharacters += node.note?.length ?? 0;
    tagReferences += node.tagIds?.length ?? 0;
    for (const tagId of node.tagIds ?? []) uniqueTagIds.add(tagId);

    if (seen.has(node.nodeId)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...path, "nodeId"],
        message: "nodeId must be unique across the tree",
      });
      continue;
    }
    if (!seen.has(node.parentNodeId)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...path, "parentNodeId"],
        message: "parentNodeId must reference the root or an earlier node",
      });
      continue;
    }
    const depth = (depths.get(node.parentNodeId) ?? PHASE3R_TREE_MAX_DEPTH) + 1;
    if (depth > PHASE3R_TREE_MAX_DEPTH) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...path, "parentNodeId"],
        message: `tree depth must not exceed ${PHASE3R_TREE_MAX_DEPTH}`,
      });
    }
    seen.add(node.nodeId);
    depths.set(node.nodeId, depth);
  }

  if (noteCharacters > PHASE3R_TREE_MAX_NOTE_CHARACTERS) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["tree"],
      message: `tree note total must not exceed ${PHASE3R_TREE_MAX_NOTE_CHARACTERS} characters`,
    });
  }
  if (tagReferences > PHASE3R_TREE_MAX_TAG_REFERENCES) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["tree"],
      message: `tree Tag references must not exceed ${PHASE3R_TREE_MAX_TAG_REFERENCES}`,
    });
  }
  if (uniqueTagIds.size > PHASE3R_TREE_MAX_UNIQUE_TAG_IDS) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["tree"],
      message: `tree unique Tag IDs must not exceed ${PHASE3R_TREE_MAX_UNIQUE_TAG_IDS}`,
    });
  }
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > PHASE3R_TREE_MAX_CANONICAL_JSON_BYTES) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["tree"],
      message: "tree JSON must not exceed 96 KiB",
    });
  }
}

export const phase3rRequiredTreeRelationSchema = phase3rRequiredTreeInputSchema
  .superRefine(validateTreeRelations);

export const phase3rV4RelationSchema = phase3rV4InputSchema
  .superRefine((value, context) => {
    validateDateOrder(value, [], context);
    validateUniqueTags(value.tagIds, [], context);
  });

export const phase3rPhase3RelationSchema = phase3rPhase3WireInputSchema
  .superRefine((value, context) => {
    const parsed = value.tree === undefined
      ? phase3rV4RelationSchema.safeParse(value)
      : phase3rRequiredTreeRelationSchema.safeParse(value);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) context.addIssue(issue);
    }
  });

const baseCreatedTaskLocationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("inbox") }).strict(),
  z.object({
    kind: z.literal("project"),
    projectId: canonicalIdSchema,
    projectName: z.string(),
  }).strict(),
]);

const baseCreatedTaskViewSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  note: z.string(),
  location: baseCreatedTaskLocationSchema,
  plannedDate: absoluteDateTimeSchema.nullable(),
  dueDate: absoluteDateTimeSchema.nullable(),
  deferDate: absoluteDateTimeSchema.nullable(),
  flagged: z.boolean(),
  estimatedMinutes: z.number().int().nullable(),
}).strict();

const baseWarningSchema = z.object({
  code: z.enum([
    "planned_before_defer",
    "planned_after_due",
    "replayed_current_state_changed",
    "project_state_changed_after_creation",
    "project_state_unverified_after_creation",
  ]),
  message: z.string(),
}).strict();

const baseSuccessSchema = z.object({
  success: z.literal(true),
  created: baseCreatedTaskViewSchema,
  idempotency: z.object({
    key: z.string().min(1).max(200),
    replayed: z.boolean(),
    replayUntil: absoluteDateTimeSchema,
  }).strict(),
  warnings: z.array(baseWarningSchema),
}).strict();

const publicCreatedTaskViewSchemaV3 = baseCreatedTaskViewSchema.extend({
  tagIds: tagIdsSchema.optional(),
}).strict();

const publicSuccessSchemaV3 = baseSuccessSchema.extend({
  created: publicCreatedTaskViewSchemaV3,
}).strict();

const publicCreatedTaskLocationSchemaV4 = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("inbox") }).strict(),
  z.object({
    kind: z.literal("project"),
    projectId: canonicalIdSchema,
    projectName: z.string(),
  }).strict(),
  z.object({
    kind: z.literal("parentTask"),
    parentTaskId: canonicalIdSchema,
    parentTaskName: z.string(),
    projectId: canonicalIdSchema.nullable(),
    projectName: z.string().nullable(),
  }).strict(),
]);

const publicCreatedTaskViewSchemaV4 = publicCreatedTaskViewSchemaV3
  .omit({ location: true })
  .extend({ location: publicCreatedTaskLocationSchemaV4 })
  .strict();

const warningSchema = z.object({
  code: z.enum([
    "planned_before_defer",
    "planned_after_due",
    "replayed_current_state_changed",
    "project_state_changed_after_creation",
    "project_state_unverified_after_creation",
    "parent_state_changed_after_creation",
    "parent_state_unverified_after_creation",
  ]),
  message: z.string(),
}).strict();

export const phase3rV4SuccessSchema = publicSuccessSchemaV3.extend({
  created: publicCreatedTaskViewSchemaV4,
  warnings: z.array(warningSchema),
}).strict();

const createdTreeTaskSchema = publicCreatedTaskViewSchemaV4
  .extend({ kind: z.enum(["action", "action_group"]) })
  .strict();

const createdTreeSchema = z.object({
  nodes: z.array(z.object({
    nodeId: phase3rTreeNodeIdSchema,
    task: createdTreeTaskSchema,
  }).strict())
    .min(2)
    .max(PHASE3R_TREE_PUBLIC_NODE_LIMIT),
}).strict();

export const phase3rPhase3SuccessSchema = phase3rV4SuccessSchema.extend({
  createdTree: createdTreeSchema.optional(),
}).strict();

export const phase3rProbeCWireInputSchema = z.object({
  requestKind: z.enum(["single", "tree"]),
  single: phase3rV4InputSchema.optional(),
  tree: phase3rRequiredTreeInputSchema.optional(),
}).strict();

export const phase3rProbeCRelationSchema = phase3rProbeCWireInputSchema
  .superRefine((value, context) => {
    const matching = value.requestKind === "single" ? value.single : value.tree;
    const nonMatching = value.requestKind === "single" ? value.tree : value.single;
    if (matching === undefined || nonMatching !== undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [value.requestKind],
        message: "requestKind requires exactly its matching branch",
      });
      return;
    }
    if (value.requestKind === "tree") {
      const parsed = phase3rRequiredTreeRelationSchema.safeParse(value.tree);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          context.addIssue({ ...issue, path: ["tree", ...issue.path] });
        }
      }
    } else {
      const parsed = phase3rV4RelationSchema.safeParse(value.single);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          context.addIssue({ ...issue, path: ["single", ...issue.path] });
        }
      }
    }
  });

export const phase3rStaticResponseSchema = z.object({
  success: z.literal(true),
  probe: z.enum(["A", "B", "C", "D"]),
}).strict();

export type Phase3rProbeMode = "A" | "B" | "C" | "D";
