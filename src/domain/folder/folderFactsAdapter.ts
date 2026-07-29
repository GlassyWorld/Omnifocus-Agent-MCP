import { z } from "zod";
import { canonicalOmniFocusIdSchema } from "../taskCreation/createTaskSchemas.js";
import { readFolderFactsRaw } from "../../tools/primitives/readFolderFacts.js";
import type { FolderFactsRawReader, FolderFactsResolution } from "./folderFacts.js";

const canonicalFolderIdSchema = canonicalOmniFocusIdSchema
  .max(512)
  .refine(value => value.trim() === value, {
    message: "canonical Folder ID must not contain surrounding whitespace",
  });

const missingFolderSchema = z.object({
  success: z.literal(true),
  exists: z.literal(false),
  requestedFolderId: canonicalFolderIdSchema,
}).strict();

const existingFolderSchema = z.object({
  success: z.literal(true),
  exists: z.literal(true),
  objectType: z.string(),
  requestedFolderId: canonicalFolderIdSchema,
  id: canonicalFolderIdSchema,
  name: z.string(),
  status: z.enum(["Active", "Dropped"]),
  active: z.boolean(),
  ancestorDropped: z.boolean(),
}).strict();

const readerFailureSchema = z.object({
  success: z.literal(false),
  reason: z.literal("reader_failed"),
}).strict();

const rawFolderFactsSchema = z.union([
  missingFolderSchema,
  existingFolderSchema,
  readerFailureSchema,
]);

export async function resolveEligibleFolderFacts(
  folderId: string,
  reader: FolderFactsRawReader = readFolderFactsRaw,
): Promise<FolderFactsResolution> {
  const parsedId = canonicalFolderIdSchema.safeParse(folderId);
  if (!parsedId.success) return { success: false, reason: "invalid_folder_id" };

  let raw: unknown;
  try {
    raw = await reader(parsedId.data);
  } catch {
    return { success: false, reason: "reader_failed" };
  }

  const parsed = rawFolderFactsSchema.safeParse(raw);
  if (!parsed.success) return { success: false, reason: "schema_drift" };
  if (!parsed.data.success) return { success: false, reason: "reader_failed" };
  if (!parsed.data.exists) {
    return parsed.data.requestedFolderId === parsedId.data
      ? { success: false, reason: "not_found" }
      : { success: false, reason: "canonical_id_mismatch" };
  }
  if (parsed.data.objectType !== "folder") return { success: false, reason: "not_folder" };
  if (parsed.data.requestedFolderId !== parsedId.data || parsed.data.id !== parsedId.data) {
    return { success: false, reason: "canonical_id_mismatch" };
  }
  if (parsed.data.active !== (parsed.data.status === "Active")) {
    return { success: false, reason: "schema_drift" };
  }
  if (!parsed.data.active) return { success: false, reason: "folder_not_active" };
  if (parsed.data.ancestorDropped) return { success: false, reason: "dropped_ancestor" };

  return {
    success: true,
    facts: {
      id: parsed.data.id,
      name: parsed.data.name,
      status: parsed.data.status,
      active: true,
      ancestorDropped: false,
    },
  };
}

export const _testExports = { canonicalFolderIdSchema, rawFolderFactsSchema };
