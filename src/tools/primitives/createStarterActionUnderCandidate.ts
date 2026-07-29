import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { z } from "zod";
import { canonicalOmniFocusIdSchema } from "../../domain/taskCreation/createTaskSchemas.js";
import { SafeJxaExecutor } from "../../utils/safeJxaExecutor.js";
import type { JxaJsonExecutor } from "./createInboxTask.js";

export type CreateStarterActionUnderCandidateInput = {
  name: string;
  candidateTaskId: string;
  projectId: string;
};

export type CreateStarterActionUnderCandidateResult =
  | {
      success: true;
      taskId: string;
      candidateTaskId: string;
      projectId: string;
    }
  | {
      success: false;
      phase: "prewrite" | "postcreate" | "unknown";
      taskId?: string;
      errorCategory: "candidate_not_found" | "candidate_not_eligible" | "candidate_validation_failed" | "postcreate_failure" | "unknown";
      reason?: string;
    };

const canonicalIdSchema = canonicalOmniFocusIdSchema.max(512)
  .refine(value => value.trim() === value);
const inputSchema = z.object({
  name: z.string().trim().min(1).max(500),
  candidateTaskId: canonicalIdSchema,
  projectId: canonicalIdSchema,
}).strict();
const resultSchema = z.discriminatedUnion("success", [
  z.object({
    success: z.literal(true),
    taskId: canonicalIdSchema,
    candidateTaskId: canonicalIdSchema,
    projectId: canonicalIdSchema,
  }).strict(),
  z.object({
    success: z.literal(false),
    phase: z.enum(["prewrite", "postcreate", "unknown"]),
    taskId: canonicalIdSchema.nullable().optional(),
    errorCategory: z.enum([
      "candidate_not_found",
      "candidate_not_eligible",
      "candidate_validation_failed",
      "postcreate_failure",
      "unknown",
    ]),
    reason: z.string().min(1).nullable().optional(),
  }).strict(),
]);

export async function createStarterActionUnderCandidate(
  input: CreateStarterActionUnderCandidateInput,
  executor: JxaJsonExecutor = new SafeJxaExecutor(),
): Promise<CreateStarterActionUnderCandidateResult> {
  const parsedInput = inputSchema.safeParse(input);
  if (!parsedInput.success) {
    return {
      success: false,
      phase: "prewrite",
      errorCategory: "candidate_validation_failed",
      reason: "invalid_input",
    };
  }
  const raw = await executor.execute(resolveScriptPath(), parsedInput.data);
  const parsedResult = resultSchema.safeParse(raw);
  if (!parsedResult.success) {
    return { success: false, phase: "unknown", errorCategory: "unknown", reason: "schema_drift" };
  }
  const result = parsedResult.data;
  if (!result.success) {
    if (!trustedFailure(result)) {
      return { success: false, phase: "unknown", errorCategory: "unknown", reason: "schema_drift" };
    }
    return {
      success: false,
      phase: result.phase,
      taskId: result.taskId ?? undefined,
      errorCategory: result.errorCategory,
      reason: result.reason ?? undefined,
    };
  }
  if (
    result.candidateTaskId !== parsedInput.data.candidateTaskId
    || result.projectId !== parsedInput.data.projectId
  ) {
    return {
      success: false,
      phase: "postcreate",
      taskId: result.taskId,
      errorCategory: "postcreate_failure",
      reason: "canonical_id_mismatch",
    };
  }
  return result;
}

function trustedFailure(result: Extract<z.infer<typeof resultSchema>, { success: false }>): boolean {
  const hasId = result.taskId !== undefined && result.taskId !== null;
  if (result.phase === "unknown") return result.errorCategory === "unknown" && !hasId;
  if (result.phase === "postcreate") return result.errorCategory === "postcreate_failure" && hasId;
  if (hasId || result.reason == null) return false;
  if (result.errorCategory === "candidate_not_found") return result.reason === "not_found";
  return result.errorCategory === "candidate_not_eligible"
    || result.errorCategory === "candidate_validation_failed";
}

function resolveScriptPath(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "..", "utils", "omnifocusScripts", "createStarterActionUnderCandidate.js");
}

export const _testExports = { inputSchema, resultSchema, trustedFailure, resolveScriptPath };
