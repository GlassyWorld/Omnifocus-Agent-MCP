import { z } from "zod";
import {
  TREE_ABSOLUTE_DESIGN_NODE_LIMIT,
  TREE_MAX_TAGS_PER_NODE,
} from "./createTaskTreeConstants.js";

const boundedIdSchema = z.string().min(1).max(512);
const instantSchema = z.string().datetime({ offset: true }).refine(
  value => new Date(value).toISOString() === value,
  { message: "observation dates must be canonical UTC instants" },
);

const uniqueIds = (maximum: number) => z.array(boundedIdSchema)
  .max(maximum)
  .refine(values => new Set(values).size === values.length, {
    message: "observation IDs must be unique",
  });

export const treeTaskObservationSchema = z.object({
  taskId: boundedIdSchema,
  kind: z.enum(["action", "action_group", "project_root"]),
  placement: z.object({
    inInbox: z.boolean(),
    projectId: boundedIdSchema.nullable(),
    parentId: boundedIdSchema.nullable(),
  }).strict(),
  fields: z.object({
    name: z.string().min(1).max(500),
    note: z.string().max(20_000),
    plannedDate: instantSchema.nullable(),
    dueDate: instantSchema.nullable(),
    deferDate: instantSchema.nullable(),
    flagged: z.boolean(),
    estimatedMinutes: z.number().int().positive().max(10_080).nullable(),
  }).strict(),
  tagIds: uniqueIds(TREE_MAX_TAGS_PER_NODE),
  // One slot beyond the maximum planned sibling count lets initial
  // verification classify a single unexpected child deterministically.
  directChildIds: uniqueIds(TREE_ABSOLUTE_DESIGN_NODE_LIMIT),
}).strict();

export type TreeTaskObservation = z.infer<typeof treeTaskObservationSchema>;

export type TreeTaskObservationReadResult =
  | { success: true; observation: TreeTaskObservation }
  | { success: false; reason: string };

export interface TreeTaskObservationReader {
  read(taskId: string): Promise<TreeTaskObservationReadResult>;
}

export function parseTreeTaskObservation(value: unknown): TreeTaskObservation {
  const parsed = treeTaskObservationSchema.parse(value);
  return {
    ...parsed,
    placement: { ...parsed.placement },
    fields: { ...parsed.fields },
    tagIds: [...parsed.tagIds].sort(compareCodeUnits),
    directChildIds: [...parsed.directChildIds],
  };
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
