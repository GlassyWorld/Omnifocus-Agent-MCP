import { createHash } from "crypto";
import { appendFileSync, chmodSync, mkdirSync } from "fs";
import { homedir } from "os";
import { dirname, join } from "path";
import { z } from "zod";
import { isCreateProjectSkeletonEnabled } from "../../config/createProjectSkeletonFeatureFlag.js";
import { isCreateTaskMutationEnabled } from "../../config/createTaskFeatureFlag.js";
import { resolveEligibleFolderFacts } from "../../domain/folder/folderFactsAdapter.js";
import { readSameFolderProjectNameConflict } from "../../domain/folder/sameFolderProjectNameConflict.js";
import { hashProjectSkeletonIdempotencyKey } from "../../domain/projectSkeleton/createProjectSkeletonCanonicalizer.js";
import { ProjectSkeletonLedger } from "../../domain/projectSkeleton/createProjectSkeletonLedger.js";
import {
  createProjectSkeletonInputSchema,
  createProjectSkeletonFailureSchema,
  createProjectSkeletonResultSchema,
  createProjectSkeletonSuccessSchema,
  type CreateProjectSkeletonInput,
  type CreateProjectSkeletonResult,
} from "../../domain/projectSkeleton/createProjectSkeletonSchemas.js";
import { ProjectSkeletonService } from "../../domain/projectSkeleton/createProjectSkeletonService.js";
import { CreateTaskOperationError } from "../../domain/taskCreation/createTaskErrors.js";
import { CreateTaskLedger } from "../../domain/taskCreation/createTaskLedger.js";
import { canonicalOmniFocusIdSchema } from "../../domain/taskCreation/createTaskSchemas.js";
import type { RequestHandlerExtra } from "../../types/sdkProtocolCompat.js";
import { createProjectInFolder } from "../primitives/createProjectInFolder.js";
import { createStarterActionUnderCandidate } from "../primitives/createStarterActionUnderCandidate.js";
import { createTaskInProject } from "../primitives/createTaskInProject.js";
import { readCreatedProjectForVerification } from "../primitives/readCreatedProjectForVerification.js";
import { readCreatedTaskForVerification } from "../primitives/readCreatedTaskForVerification.js";

const canonicalFolderIdSchema = canonicalOmniFocusIdSchema
  .max(512)
  .refine(value => value.trim() === value, {
    message: "canonical Folder ID must not contain surrounding whitespace",
  });
const skeletonNameSchema = z.string().trim().min(1).max(500);

// The relation-aware domain schema uses superRefine. MCP SDK 1.29 serializes
// that ZodEffects root as an empty JSON Schema, so registration uses this
// strict structural mirror while the handler always runs the domain parser.
export const schema = z.object({
  name: skeletonNameSchema,
  destination: z.object({
    kind: z.literal("folder"),
    folderId: canonicalFolderIdSchema.describe(
      "Canonical ID of the exact existing OmniFocus Folder.",
    ),
  }).strict(),
  projectType: z.enum(["parallel", "sequential"]),
  groups: z.array(z.object({
    name: skeletonNameSchema,
    starterAction: z.object({
      name: skeletonNameSchema,
    }).strict(),
  }).strict()).min(1).max(5),
  idempotencyKey: z.string().uuid(),
}).strict();
export const inputSchema = schema;
// MCP SDK 1.29 publishes output schemas only when they normalize to an object.
// Keep the precise discriminated union as the handler validation boundary and
// publish its two branches as one structural envelope for protocol clients.
export const outputSchema = {
  success: z.boolean(),
  operation: createProjectSkeletonSuccessSchema.shape.operation.optional(),
  project: createProjectSkeletonSuccessSchema.shape.project.optional(),
  groups: createProjectSkeletonSuccessSchema.shape.groups.optional(),
  partial: createProjectSkeletonSuccessSchema.shape.partial.optional(),
  code: createProjectSkeletonFailureSchema.shape.code.optional(),
  message: createProjectSkeletonFailureSchema.shape.message.optional(),
  mayHaveWritten: createProjectSkeletonFailureSchema.shape.mayHaveWritten.optional(),
  retrySafe: createProjectSkeletonFailureSchema.shape.retrySafe.optional(),
  progress: createProjectSkeletonFailureSchema.shape.progress.optional(),
};
export const annotations = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
  idempotentHint: true,
} as const;

export interface CreateProjectSkeletonHandlerService {
  execute(input: CreateProjectSkeletonInput): Promise<CreateProjectSkeletonResult>;
}

export interface CreateProjectSkeletonAuditRecord {
  correlationId: string;
  requestMetadataHash: string;
  idempotencyKeyHash?: string;
  resultCode: string;
  elapsedMs: number;
}

export type CreateProjectSkeletonAuditSink = (
  record: CreateProjectSkeletonAuditRecord,
) => void;

const applicationSupportRoot = join(
  homedir(),
  "Library",
  "Application Support",
  "OmniFocus-MCP",
);
const defaultAuditPath = join(
  homedir(),
  "Library",
  "Logs",
  "OmniFocus-MCP",
  "create-project-skeleton.jsonl",
);

function createFileAuditSink(filePath: string): CreateProjectSkeletonAuditSink {
  return record => {
    const directory = dirname(filePath);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    chmodSync(directory, 0o700);
    appendFileSync(filePath, `${JSON.stringify(record)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    chmodSync(filePath, 0o600);
  };
}

const defaultAuditSink = createFileAuditSink(defaultAuditPath);

function defaultService(): CreateProjectSkeletonHandlerService {
  const ledger = new ProjectSkeletonLedger({
    stateDirectory: join(applicationSupportRoot, "create-project-skeleton-v1"),
  });
  // The Skeleton operation owns a separate Ledger but intentionally uses the
  // existing create_task state root so both mutations share one global lock.
  const mutationLock = new CreateTaskLedger({
    stateDirectory: join(applicationSupportRoot, "create-task-v1"),
  });
  return new ProjectSkeletonService({
    ledger,
    mutationLock,
    resolveFolderFacts: resolveEligibleFolderFacts,
    readProjectNameConflict: readSameFolderProjectNameConflict,
    createProject: createProjectInFolder,
    readProject: readCreatedProjectForVerification,
    createTaskInProject,
    createStarterUnderCandidate: createStarterActionUnderCandidate,
    readTask: readCreatedTaskForVerification,
  });
}

export async function handler(
  args: z.infer<typeof schema>,
  extra: RequestHandlerExtra,
  service?: CreateProjectSkeletonHandlerService,
  env: NodeJS.ProcessEnv = process.env,
  auditSink: CreateProjectSkeletonAuditSink = defaultAuditSink,
) {
  const startedAt = Date.now();
  const requestMetadataHash = hashAuditValue(String(extra.requestId));
  const parsed = createProjectSkeletonInputSchema.safeParse(args);
  if (!parsed.success) {
    const result = failure(
      "invalid_arguments",
      "The create_project_skeleton arguments do not satisfy the strict fixed-Skeleton contract.",
      false,
      true,
    );
    emitAudit(auditSink, { requestMetadataHash }, result.code, startedAt);
    return toolResponse(result);
  }

  const auditMetadata = {
    requestMetadataHash,
    idempotencyKeyHash: hashProjectSkeletonIdempotencyKey(
      parsed.data.idempotencyKey,
    ),
  };
  if (!isCreateProjectSkeletonEnabled(env)) {
    const result = failure(
      "write_disabled",
      "create_project_skeleton is disabled by its feature gate.",
      false,
      false,
    );
    emitAudit(auditSink, auditMetadata, result.code, startedAt);
    return toolResponse(result);
  }
  if (!isCreateTaskMutationEnabled(env)) {
    const result = failure(
      "write_disabled",
      "The shared personal-production mutation gate is disabled.",
      false,
      false,
    );
    emitAudit(auditSink, auditMetadata, result.code, startedAt);
    return toolResponse(result);
  }

  try {
    const rawResult = await (service ?? defaultService()).execute(parsed.data);
    const result = createProjectSkeletonResultSchema.parse(rawResult);
    emitAudit(
      auditSink,
      auditMetadata,
      result.success ? "success" : result.code,
      startedAt,
    );
    return toolResponse(result);
  } catch (error) {
    const result = error instanceof CreateTaskOperationError
      ? failure(
        error.detail.code,
        error.detail.message,
        error.detail.mayHaveWritten,
        error.detail.retrySafe,
      )
      : failure(
        "outcome_uncertain",
        "create_project_skeleton failed before a trustworthy result was available.",
        true,
        false,
      );
    emitAudit(auditSink, auditMetadata, result.code, startedAt);
    return toolResponse(result);
  }
}

function failure(
  code: string,
  message: string,
  mayHaveWritten: boolean,
  retrySafe: boolean,
): Extract<CreateProjectSkeletonResult, { success: false }> {
  return { success: false, code, message, mayHaveWritten, retrySafe };
}

function toolResponse(result: CreateProjectSkeletonResult) {
  return {
    structuredContent: result,
    content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
    ...(result.success ? {} : { isError: true as const }),
  };
}

function emitAudit(
  auditSink: CreateProjectSkeletonAuditSink,
  metadata: Pick<
    CreateProjectSkeletonAuditRecord,
    "requestMetadataHash" | "idempotencyKeyHash"
  >,
  resultCode: string,
  startedAt: number,
): void {
  const record: CreateProjectSkeletonAuditRecord = {
    correlationId: `cps-${metadata.requestMetadataHash.slice(0, 12)}`,
    ...metadata,
    resultCode,
    elapsedMs: Math.max(0, Date.now() - startedAt),
  };
  try {
    auditSink(record);
  } catch {
    // Audit transport failure must not change the mutation result. This
    // fallback contains hashes and status only, never request content or IDs.
    console.error(JSON.stringify(record));
  }
}

function hashAuditValue(value: string): string {
  return createHash("sha256")
    .update("create_project_skeleton:audit:v1\0")
    .update(value)
    .digest("hex");
}

export const _testExports = {
  createFileAuditSink,
  defaultAuditPath,
  failure,
  toolResponse,
  emitAudit,
  hashAuditValue,
};
