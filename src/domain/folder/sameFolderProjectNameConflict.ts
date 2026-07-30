import { z } from "zod";
import { canonicalOmniFocusIdSchema } from "../taskCreation/createTaskSchemas.js";
import { readSameFolderProjectNameConflictRaw } from "../../tools/primitives/readSameFolderProjectNameConflict.js";

export type ProjectNameConflictReadInput = { folderId: string; projectName: string };
export type ProjectNameConflictRawReader = (input: ProjectNameConflictReadInput) => Promise<unknown>;
export type SameFolderProjectNameConflictResult =
  | { success: true; conflict: boolean; matchingCount: number; canonicalName: string }
  | {
      success: false;
      reason:
        | "invalid_folder_id"
        | "invalid_project_name"
        | "folder_not_found"
        | "canonical_id_mismatch"
        | "reader_failed"
        | "schema_drift";
    };

const canonicalFolderIdSchema = canonicalOmniFocusIdSchema.max(512)
  .refine(value => value.trim() === value);
const canonicalProjectNameSchema = z.string().trim().min(1).max(500);
const successSchema = z.object({
  success: z.literal(true),
  folderId: canonicalFolderIdSchema,
  projectName: canonicalProjectNameSchema,
  matchingCount: z.number().int().nonnegative(),
}).strict();
const failureSchema = z.object({
  success: z.literal(false),
  reason: z.enum(["folder_not_found", "reader_failed"]),
}).strict();
const rawSchema = z.discriminatedUnion("success", [successSchema, failureSchema]);

export async function readSameFolderProjectNameConflict(
  input: ProjectNameConflictReadInput,
  reader: ProjectNameConflictRawReader = readSameFolderProjectNameConflictRaw,
): Promise<SameFolderProjectNameConflictResult> {
  const folderId = canonicalFolderIdSchema.safeParse(input.folderId);
  if (!folderId.success) return { success: false, reason: "invalid_folder_id" };
  const projectName = canonicalProjectNameSchema.safeParse(input.projectName);
  if (!projectName.success) return { success: false, reason: "invalid_project_name" };

  let raw: unknown;
  try {
    raw = await reader({ folderId: folderId.data, projectName: projectName.data });
  } catch {
    return { success: false, reason: "reader_failed" };
  }
  const parsed = rawSchema.safeParse(raw);
  if (!parsed.success) return { success: false, reason: "schema_drift" };
  if (!parsed.data.success) return { success: false, reason: parsed.data.reason };
  if (parsed.data.folderId !== folderId.data) return { success: false, reason: "canonical_id_mismatch" };
  if (parsed.data.projectName !== projectName.data) return { success: false, reason: "schema_drift" };
  return {
    success: true,
    conflict: parsed.data.matchingCount > 0,
    matchingCount: parsed.data.matchingCount,
    canonicalName: projectName.data,
  };
}

export const _testExports = { canonicalFolderIdSchema, canonicalProjectNameSchema, rawSchema };
