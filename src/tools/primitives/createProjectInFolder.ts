import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { z } from "zod";
import { canonicalOmniFocusIdSchema } from "../../domain/taskCreation/createTaskSchemas.js";
import { SafeJxaExecutor } from "../../utils/safeJxaExecutor.js";
import type { JxaJsonExecutor } from "./createInboxTask.js";

export type ProjectExecutionType = "parallel" | "sequential";
export type CreateProjectInFolderInput = {
  name: string;
  folderId: string;
  projectType: ProjectExecutionType;
};

export type CreateProjectInFolderResult =
  | {
      success: true;
      project: {
        id: string;
        name: string;
        folderId: string;
        projectType: ProjectExecutionType;
        status: "active";
      };
    }
  | {
      success: false;
      phase: "prewrite" | "postcreate" | "unknown";
      projectId?: string;
      errorCategory:
        | "invalid_arguments"
        | "folder_not_found"
        | "folder_not_active"
        | "folder_validation_failed"
        | "postcreate_failure"
        | "unknown";
      reason?: string;
    };

const canonicalFolderIdSchema = canonicalOmniFocusIdSchema.max(512)
  .refine(value => value.trim() === value);
const inputSchema = z.object({
  name: z.string().trim().min(1).max(500),
  folderId: canonicalFolderIdSchema,
  projectType: z.enum(["parallel", "sequential"]),
}).strict();
const successSchema = z.object({
  success: z.literal(true),
  project: z.object({
    id: z.string().min(1).max(512),
    name: z.string(),
    folderId: canonicalFolderIdSchema,
    projectType: z.enum(["parallel", "sequential"]),
    status: z.literal("active"),
  }).strict(),
}).strict();
const failureSchema = z.object({
  success: z.literal(false),
  phase: z.enum(["prewrite", "postcreate", "unknown"]),
  projectId: z.string().min(1).max(512).nullable().optional(),
  errorCategory: z.enum([
    "folder_not_found", "folder_not_active", "folder_validation_failed",
    "postcreate_failure", "unknown",
  ]),
  reason: z.string().min(1).nullable().optional(),
}).strict();
const resultSchema = z.discriminatedUnion("success", [successSchema, failureSchema]);

export async function createProjectInFolder(
  input: CreateProjectInFolderInput,
  executor: JxaJsonExecutor = new SafeJxaExecutor(),
): Promise<CreateProjectInFolderResult> {
  const parsedInput = inputSchema.safeParse(input);
  if (!parsedInput.success) {
    return { success: false, phase: "prewrite", errorCategory: "invalid_arguments", reason: "invalid_input" };
  }

  const raw = await executor.execute(resolveScriptPath(), parsedInput.data);
  const parsedResult = resultSchema.safeParse(raw);
  if (!parsedResult.success) {
    return { success: false, phase: "unknown", errorCategory: "unknown", reason: "schema_drift" };
  }
  const result = parsedResult.data;
  if (!result.success) {
    if (!hasTrustedFailureCombination(result)) {
      return { success: false, phase: "unknown", errorCategory: "unknown", reason: "schema_drift" };
    }
    return {
      success: false,
      phase: result.phase,
      projectId: result.projectId ?? undefined,
      errorCategory: result.errorCategory,
      reason: result.reason ?? undefined,
    };
  }

  const reason = successMismatch(result.project, parsedInput.data);
  if (reason !== null) {
    return {
      success: false,
      phase: "postcreate",
      projectId: result.project.id,
      errorCategory: "postcreate_failure",
      reason,
    };
  }
  return result;
}

function successMismatch(
  project: z.infer<typeof successSchema>["project"],
  input: z.infer<typeof inputSchema>,
): string | null {
  if (project.name !== input.name) return "wrong_name";
  if (project.folderId !== input.folderId) return "wrong_folder";
  if (project.projectType !== input.projectType) return "wrong_project_type";
  if (project.status !== "active") return "wrong_status";
  return null;
}

function hasTrustedFailureCombination(result: z.infer<typeof failureSchema>): boolean {
  const hasId = result.projectId !== undefined && result.projectId !== null;
  if (result.phase === "unknown") return result.errorCategory === "unknown" && !hasId;
  if (result.phase === "postcreate") return result.errorCategory === "postcreate_failure";
  if (hasId || result.reason == null) return false;
  if (result.errorCategory === "folder_not_found") return result.reason === "not_found";
  if (result.errorCategory === "folder_not_active") {
    return result.reason === "self_dropped" || result.reason === "dropped_ancestor";
  }
  return result.errorCategory === "folder_validation_failed";
}

function resolveScriptPath(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "..", "utils", "omnifocusScripts", "createProjectInFolder.js");
}

export const _testExports = { inputSchema, resultSchema, hasTrustedFailureCombination, resolveScriptPath };
