import { z } from "zod";
import { canonicalOmniFocusIdSchema } from "../taskCreation/createTaskSchemas.js";

export const MAX_SKELETON_GROUPS = 5;
export const MAX_SKELETON_OBJECTS = 11;
export const SKELETON_ACTION_GROUP_TYPE = "parallel" as const;

const canonicalIdSchema = canonicalOmniFocusIdSchema
  .max(512)
  .refine(value => value.trim() === value, {
    message: "canonical IDs must not contain surrounding whitespace",
  });

const skeletonNameSchema = z.string().trim().min(1).max(500);

export const createProjectSkeletonInputSchema = z.object({
  name: skeletonNameSchema,
  destination: z.object({
    kind: z.literal("folder"),
    folderId: canonicalIdSchema,
  }).strict(),
  projectType: z.enum(["parallel", "sequential"]),
  groups: z.array(z.object({
    name: skeletonNameSchema,
    starterAction: z.object({
      name: skeletonNameSchema,
    }).strict(),
  }).strict()).min(1).max(MAX_SKELETON_GROUPS),
  idempotencyKey: z.string().uuid(),
}).strict().superRefine((value, context) => {
  const names = value.groups.map(group => group.name);
  if (new Set(names).size !== names.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["groups"],
      message: "Group names must be unique after trimming",
    });
  }
  if (1 + value.groups.length * 2 > MAX_SKELETON_OBJECTS) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["groups"],
      message: "Skeleton exceeds the fixed object capacity",
    });
  }
});

export type CreateProjectSkeletonInput = z.infer<typeof createProjectSkeletonInputSchema>;

const verifiedProjectSchema = z.object({
  id: canonicalIdSchema,
  name: z.string(),
  folderId: canonicalIdSchema,
  projectType: z.enum(["parallel", "sequential"]),
  verified: z.literal(true),
}).strict();

const verifiedStarterSchema = z.object({
  id: canonicalIdSchema,
  name: z.string(),
  verified: z.literal(true),
}).strict();

const verifiedGroupSchema = z.object({
  index: z.number().int().min(0).max(MAX_SKELETON_GROUPS - 1),
  id: canonicalIdSchema,
  name: z.string(),
  verified: z.literal(true),
  starterAction: verifiedStarterSchema,
}).strict();

export const createProjectSkeletonSuccessSchema = z.object({
  success: z.literal(true),
  operation: z.object({
    idempotencyKey: z.string().uuid(),
    replayed: z.boolean(),
  }).strict(),
  project: verifiedProjectSchema,
  groups: z.array(verifiedGroupSchema).min(1).max(MAX_SKELETON_GROUPS),
  partial: z.literal(false),
}).strict();

export const createProjectSkeletonFailureSchema = z.object({
  success: z.literal(false),
  code: z.string().min(1),
  message: z.string().min(1),
  mayHaveWritten: z.boolean(),
  retrySafe: z.boolean(),
  progress: z.object({
    project: verifiedProjectSchema.optional(),
    groups: z.array(verifiedGroupSchema).max(MAX_SKELETON_GROUPS).optional(),
  }).strict().optional(),
}).strict();

export const createProjectSkeletonResultSchema = z.discriminatedUnion("success", [
  createProjectSkeletonSuccessSchema,
  createProjectSkeletonFailureSchema,
]);

export type CreateProjectSkeletonSuccess = z.infer<typeof createProjectSkeletonSuccessSchema>;
export type CreateProjectSkeletonFailure = z.infer<typeof createProjectSkeletonFailureSchema>;
export type CreateProjectSkeletonResult = z.infer<typeof createProjectSkeletonResultSchema>;

export const _testExports = { canonicalIdSchema, skeletonNameSchema };
