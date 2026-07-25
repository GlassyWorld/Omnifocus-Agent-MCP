import { appendFileSync, chmodSync, mkdirSync } from "fs";
import { homedir } from "os";
import { dirname, join } from "path";
import { z } from "zod";
import type { RequestHandlerExtra } from "../../types/sdkProtocolCompat.js";
import { CreateTaskOperationError, CreateTaskErrorResponse } from "../../domain/taskCreation/createTaskErrors.js";
import { CreateTaskLedger } from "../../domain/taskCreation/createTaskLedger.js";
import { CreateTaskService } from "../../domain/taskCreation/createTaskService.js";
import {
  createTaskInputSchema,
  createTaskSuccessSchema,
} from "../../domain/taskCreation/createTaskSchemas.js";
import { CreateTaggedTaskService } from "../../domain/taskCreation/createTaggedTaskService.js";
import { CreateParentTaskService } from "../../domain/taskCreation/createParentTaskService.js";
import {
  hasParentDestination,
  parentCreateTaskInputSchema,
  parentCreateTaskSuccessWithoutTagsSchema,
  taggedParentCreateTaskSuccessSchema,
  type CreateTaskInputV4,
  type ParentCreateTaskSuccess,
} from "../../domain/taskCreation/createParentTaskSchemas.js";
import {
  createTaskInputSchemaV3,
  hasTagAssignment,
  taggedCreateTaskSuccessSchema,
  type TaggedCreateTaskSuccess,
} from "../../domain/taskCreation/createTaskTagSchemas.js";
import { createInboxTask } from "../primitives/createInboxTask.js";
import { createTaskInProject } from "../primitives/createTaskInProject.js";
import { getTask } from "../primitives/getTask.js";
import { createTaggedTask } from "../primitives/createTaggedTask.js";
import { createTaskUnderParent } from "../primitives/createTaskUnderParent.js";
import { readParentTaskFactsById } from "../primitives/readParentTaskFacts.js";
import { readCreatedTaskForVerification } from "../primitives/readCreatedTaskForVerification.js";
import { isCreateTaskMutationEnabled } from "../../config/createTaskFeatureFlag.js";
import { isCreateTaskProjectPlacementEnabled } from "../../config/createTaskProjectFeatureFlag.js";
import { isCreateTaskParentPlacementEnabled } from "../../config/createTaskParentFeatureFlag.js";
import { isCreateTaskTagAssignmentEnabled } from "../../config/createTaskTagsFeatureFlag.js";
import { isCreateTaskTreeEnabled } from "../../config/createTaskTreeFeatureFlag.js";
import {
  canonicalizeCreateTaskInput,
  canonicalizeTaggedCreateTaskInput,
} from "../../domain/taskCreation/createTaskCanonicalizer.js";
import { canonicalizeParentCreateTaskInput } from "../../domain/taskCreation/createParentTaskCanonicalizer.js";
import { hashIdempotencyKey } from "../../domain/taskCreation/createTaskLedger.js";
import { resolveProjectById } from "../../domain/taskCreation/projectDestination.js";
import {
  createTaskPublicWireInputSchema,
  createTaskPublicWireOutputShape,
  createTaskTreeExpiredReplayErrorResponseSchema,
  createTaskTreePartialErrorResponseSchema,
  createTaskTreeUnknownErrorResponseSchema,
  createTaskTreeVerificationErrorResponseSchema,
  parseCreateTaskPublicInput,
  parseCreateTaskPublicSuccessForInput,
  type CreatedTreeTask,
  type ParsedCreateTaskPublicInput,
} from "../../domain/taskCreation/createTaskTreePublicSchemas.js";
import {
  canonicalizeCreateTaskTreeInput,
  fingerprintCreateTaskTreePlan,
} from "../../domain/taskCreation/createTaskTreeCanonicalizer.js";
import { buildTreeExecutionPlan, type TreeExecutionPlan } from "../../domain/taskCreation/createTaskTreeTopology.js";
import {
  mapTreeEvidenceToOrdinalReport,
  mapTreeEvidenceToPublicReport,
  type TreeFingerprintMatchedEvidence,
} from "../../domain/taskCreation/createTaskTreePublicReport.js";

// MCP SDK 1.29 serializes refined/effects schemas as an empty JSON Schema.
// Register a strict ZodObject so clients receive the complete properties and
// required list; the handler still runs the full relation-aware parser.
export const schema = createTaskPublicWireInputSchema;
export const inputSchema = schema;
export const outputSchema = createTaskPublicWireOutputShape;
export const annotations = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
  idempotentHint: true,
} as const;

export interface CreateTaskHandlerService {
  execute(
    input: CreateTaskInputV4,
    effectiveKey: string,
  ): Promise<
    | z.infer<typeof createTaskSuccessSchema>
    | TaggedCreateTaskSuccess
    | ParentCreateTaskSuccess
  >;
}

export type CreateTaskTreeHandlerStatus =
  | "verified"
  | "partial_success"
  | "verification_failed"
  | "outcome_unknown"
  | "replay_window_expired";

export interface CreateTaskTreeHandlerResult extends TreeFingerprintMatchedEvidence {
  status: CreateTaskTreeHandlerStatus;
  replayed: boolean;
  reportComplete: boolean;
  mayHaveWritten: boolean;
  retrySafe: false;
  reason?: string;
  replayUntil?: string;
  tasks?: Array<{ ordinal: number; task: CreatedTreeTask }>;
  warnings?: z.infer<typeof createTaskPublicWireOutputShape.warnings>;
}

export interface CreateTaskTreeHandlerService {
  execute(request: {
    keyHash: string;
    payloadHash: string;
    plan: TreeExecutionPlan;
  }): Promise<CreateTaskTreeHandlerResult>;
}

export interface CreateTaskCanaryAuditRecord {
  correlationId: string;
  requestMetadataHash: string;
  argsIdempotencyKeyHash: string;
  effectiveKeyHash: string;
  resultCode: string;
  elapsedMs: number;
  branch?: "tree";
}

export type CreateTaskCanaryAuditSink = (record: CreateTaskCanaryAuditRecord) => void;

const defaultAuditPath = join(
  homedir(),
  "Library",
  "Logs",
  "OmniFocus-MCP",
  "create-task-canary.jsonl",
);

function createFileCanaryAuditSink(filePath: string): CreateTaskCanaryAuditSink {
  return record => {
    const directory = dirname(filePath);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    chmodSync(directory, 0o700);
    appendFileSync(filePath, `${JSON.stringify(record)}\n`, { encoding: "utf8", mode: 0o600 });
    chmodSync(filePath, 0o600);
  };
}

const defaultAuditSink = createFileCanaryAuditSink(defaultAuditPath);

function defaultService(): CreateTaskHandlerService {
  const ledger = new CreateTaskLedger({
    stateDirectory: join(homedir(), "Library", "Application Support", "OmniFocus-MCP", "create-task-v1"),
  });
  const noTagService = new CreateTaskService({
    ledger,
    createInboxTask,
    createTaskInProject,
    resolveProjectById,
    readTaskById: taskId => getTask({ id: taskId }),
  });
  const taggedService = new CreateTaggedTaskService({
    ledger,
    createTaggedTask,
    resolveProjectById,
    readCreatedTaskForVerification,
  });
  const parentService = new CreateParentTaskService({
    ledger,
    readParentTaskFactsById,
    createTaskUnderParent,
    readCreatedTaskForVerification,
  });
  return {
    execute(input, effectiveKey) {
      if (hasParentDestination(input)) {
        return parentService.execute(parentCreateTaskInputSchema.parse(input), effectiveKey);
      }
      const legacyInput = createTaskInputSchemaV3.parse(input);
      if (hasTagAssignment(legacyInput)) {
        return taggedService.execute(legacyInput, effectiveKey);
      }
      return noTagService.execute(createTaskInputSchema.parse(legacyInput), effectiveKey);
    },
  };
}

function resolveEffectiveKey(
  inputKey: string | undefined,
  extra: Pick<RequestHandlerExtra, "requestId">,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (env.OMNIFOCUS_MCP_STABLE_REQUEST_ID === "true") {
    const requestId = String(extra.requestId);
    if (requestId.length > 0 && requestId.length <= 180) return `mcp:${requestId}`;
  }
  return inputKey ?? null;
}

export async function handler(
  args: z.infer<typeof schema>,
  extra: RequestHandlerExtra,
  service?: CreateTaskHandlerService,
  env: NodeJS.ProcessEnv = process.env,
  auditSink: CreateTaskCanaryAuditSink = defaultAuditSink,
  treeService?: CreateTaskTreeHandlerService,
) {
  const startedAt = Date.now();
  let parsed: ParsedCreateTaskPublicInput;
  try {
    parsed = parseCreateTaskPublicInput(args);
  } catch {
    return errorResponse(new CreateTaskOperationError({
      code: "invalid_arguments",
      message: "The create_task arguments do not satisfy the strict public contract.",
      mayHaveWritten: false,
      retrySafe: false,
    }));
  }
  const effectiveKey = resolveEffectiveKey(parsed.input.idempotencyKey, extra);
  if (effectiveKey === null) {
    return errorResponse(new CreateTaskOperationError({
      code: "invalid_arguments",
      message: "A stable idempotency key is required before create_task can write.",
      mayHaveWritten: false,
      retrySafe: false,
    }));
  }

  // Preserve the same semantic normalization boundary in disabled and enabled
  // Canary runs without retaining or logging the payload.
  let treePlan: TreeExecutionPlan | undefined;
  let treePayloadHash: string | undefined;
  if (parsed.branch === "tree") {
    try {
      treePlan = buildTreeExecutionPlan(canonicalizeCreateTaskTreeInput(parsed.input));
      treePayloadHash = fingerprintCreateTaskTreePlan(treePlan);
    } catch {
      return errorResponse(new CreateTaskOperationError({
        code: "invalid_arguments",
        message: "The create_task tree topology or canonical payload is invalid.",
        mayHaveWritten: false,
        retrySafe: false,
      }));
    }
  } else if (hasParentDestination(parsed.input)) {
    canonicalizeParentCreateTaskInput(parentCreateTaskInputSchema.parse(parsed.input));
  } else {
    const legacyInput = createTaskInputSchemaV3.parse(parsed.input);
    if (hasTagAssignment(legacyInput)) {
      canonicalizeTaggedCreateTaskInput(legacyInput);
    } else {
      canonicalizeCreateTaskInput(createTaskInputSchema.parse(legacyInput));
    }
  }
  const canaryMetadata = {
    requestMetadataHash: hashIdempotencyKey(String(extra.requestId)),
    argsIdempotencyKeyHash: hashIdempotencyKey(parsed.input.idempotencyKey!),
    effectiveKeyHash: hashIdempotencyKey(effectiveKey),
  };

  if (!isCreateTaskMutationEnabled(env)) {
    emitCanaryAudit(auditSink, canaryMetadata, "write_disabled", startedAt, parsed.branch);
    return errorResponse(new CreateTaskOperationError({
      code: "write_disabled",
      message: "create_task is registered for canary validation but mutation is disabled.",
      mayHaveWritten: false,
      retrySafe: false,
    }));
  }

  if (parsed.branch === "tree") {
    if (!isCreateTaskTreeEnabled(env)) {
      emitCanaryAudit(
        auditSink,
        canaryMetadata,
        "write_disabled.tree_creation_disabled",
        startedAt,
        "tree",
      );
      return errorResponse(new CreateTaskOperationError({
        code: "write_disabled",
        message: "Tree creation is published for disabled-contract validation but is disabled.",
        mayHaveWritten: false,
        retrySafe: false,
        reason: "tree_creation_disabled",
      }));
    }

    const gateError = treeSubGateError(parsed.input, env);
    if (gateError !== null) {
      emitCanaryAudit(
        auditSink,
        canaryMetadata,
        `${gateError.detail.code}.${gateError.detail.reason}`,
        startedAt,
        "tree",
      );
      return errorResponse(gateError);
    }

    if (treeService === undefined) {
      emitCanaryAudit(
        auditSink,
        canaryMetadata,
        "write_disabled.tree_creation_disabled",
        startedAt,
        "tree",
      );
      return errorResponse(new CreateTaskOperationError({
        code: "write_disabled",
        message: "Tree runtime is intentionally unavailable in this production phase.",
        mayHaveWritten: false,
        retrySafe: false,
        reason: "tree_creation_disabled",
      }));
    }

    try {
      const rawResult = await treeService.execute({
        keyHash: hashIdempotencyKey(effectiveKey),
        payloadHash: treePayloadHash!,
        plan: treePlan!,
      });
      const result = mapTreeHandlerResult(parsed, treePlan!, rawResult);
      const resultCode = result.success
        ? "success"
        : result.error.reason === undefined
          ? result.error.code
          : `${result.error.code}.${result.error.reason}`;
      emitCanaryAudit(auditSink, canaryMetadata, resultCode, startedAt, "tree");
      return result.success
        ? {
            structuredContent: result,
            content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          }
        : {
            content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
            isError: true,
          };
    } catch (error) {
      return handleOperationFailure(error, auditSink, canaryMetadata, startedAt, "tree");
    }
  }

  if (
    parsed.input.destination.kind === "project"
    && !isCreateTaskProjectPlacementEnabled(env)
  ) {
    emitCanaryAudit(auditSink, canaryMetadata, "write_disabled", startedAt);
    return errorResponse(new CreateTaskOperationError({
      code: "write_disabled",
      message: "Project placement is registered for canary validation but mutation is disabled.",
      mayHaveWritten: false,
      retrySafe: false,
      reason: "project_placement_disabled",
    }));
  }

  if (
    parsed.input.destination.kind === "parentTask"
    && !isCreateTaskParentPlacementEnabled(env)
  ) {
    emitCanaryAudit(
      auditSink,
      canaryMetadata,
      "write_disabled.parent_placement_disabled",
      startedAt,
    );
    return errorResponse(new CreateTaskOperationError({
      code: "write_disabled",
      message: "Parent placement is registered for canary validation but mutation is disabled.",
      mayHaveWritten: false,
      retrySafe: false,
      reason: "parent_placement_disabled",
    }));
  }

  if (
    parsed.input.tagIds !== undefined
    && !isCreateTaskTagAssignmentEnabled(env)
  ) {
    emitCanaryAudit(
      auditSink,
      canaryMetadata,
      "write_disabled.tag_assignment_disabled",
      startedAt,
    );
    return errorResponse(new CreateTaskOperationError({
      code: "write_disabled",
      message: "Tag assignment is registered for canary validation but mutation is disabled.",
      mayHaveWritten: false,
      retrySafe: false,
      reason: "tag_assignment_disabled",
    }));
  }

  try {
    const activeService = service ?? defaultService();
    const rawResult = await activeService.execute(parsed.input, effectiveKey);
    const result = hasParentDestination(parsed.input)
      ? parsed.input.tagIds === undefined
        ? parentCreateTaskSuccessWithoutTagsSchema.parse(rawResult)
        : taggedParentCreateTaskSuccessSchema.parse(rawResult)
      : parsed.input.tagIds === undefined
        ? createTaskSuccessSchema.parse(rawResult)
        : taggedCreateTaskSuccessSchema.parse(rawResult);
    emitCanaryAudit(auditSink, canaryMetadata, "success", startedAt);
    return {
      structuredContent: result,
      content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
    };
  } catch (error) {
    return handleOperationFailure(error, auditSink, canaryMetadata, startedAt);
  }
}

function treeSubGateError(
  input: Extract<ParsedCreateTaskPublicInput, { branch: "tree" }>["input"],
  env: NodeJS.ProcessEnv,
): CreateTaskOperationError | null {
  if (input.destination.kind === "project" && !isCreateTaskProjectPlacementEnabled(env)) {
    return new CreateTaskOperationError({
      code: "write_disabled", message: "Project placement is disabled.",
      mayHaveWritten: false, retrySafe: false, reason: "project_placement_disabled",
    });
  }
  if (input.destination.kind === "parentTask" && !isCreateTaskParentPlacementEnabled(env)) {
    return new CreateTaskOperationError({
      code: "write_disabled", message: "Parent placement is disabled.",
      mayHaveWritten: false, retrySafe: false, reason: "parent_placement_disabled",
    });
  }
  if (
    [input, ...input.tree.nodes].some(node => node.tagIds !== undefined)
    && !isCreateTaskTagAssignmentEnabled(env)
  ) {
    return new CreateTaskOperationError({
      code: "write_disabled", message: "Tag assignment is disabled.",
      mayHaveWritten: false, retrySafe: false, reason: "tag_assignment_disabled",
    });
  }
  return null;
}

function mapTreeHandlerResult(
  parsed: Extract<ParsedCreateTaskPublicInput, { branch: "tree" }>,
  plan: TreeExecutionPlan,
  result: CreateTaskTreeHandlerResult,
): any {
  if (result.status === "replay_window_expired") {
    if (fingerprintCreateTaskTreePlan(plan) !== result.payloadHash) {
      throw new Error("Expired replay evidence payload identity is not proven.");
    }
    return createTaskTreeExpiredReplayErrorResponseSchema.parse({
      success: false,
      error: {
        code: "duplicate_request",
        reason: "replay_window_expired",
        mayHaveWritten: true,
        retrySafe: false,
        ...mapTreeEvidenceToOrdinalReport(result),
      },
    });
  }
  const report = mapTreeEvidenceToPublicReport({ plan, evidence: result });
  if (result.status === "verified") {
    if (result.tasks === undefined || result.replayUntil === undefined) {
      throw new Error("Verified Tree result is incomplete.");
    }
    if (result.tasks.length !== plan.nodes.length) {
      throw new Error("Verified Tree result task count differs from the frozen plan.");
    }
    const tasks = new Map(result.tasks.map(entry => [entry.ordinal, entry.task]));
    const nodes = plan.nodes.map(node => {
      const task = tasks.get(node.ordinal);
      if (task === undefined) throw new Error(`Verified Tree result lacks ordinal ${node.ordinal}.`);
      return { nodeId: node.nodeId, task };
    });
    const { kind: _kind, ...created } = nodes[0].task;
    return parseCreateTaskPublicSuccessForInput(parsed, {
      success: true,
      created,
      createdTree: { nodes },
      idempotency: {
        key: parsed.input.idempotencyKey,
        replayed: result.replayed,
        replayUntil: result.replayUntil,
      },
      warnings: result.warnings ?? [],
    });
  }
  const common = {
    reportComplete: result.reportComplete,
    mayHaveWritten: result.mayHaveWritten,
    retrySafe: false as const,
    ...report,
  };
  if (result.status === "partial_success") {
    return createTaskTreePartialErrorResponseSchema.parse({
      success: false,
      error: {
        code: "partial_success",
        ...common,
        reportComplete: true,
        mayHaveWritten: true,
      },
    });
  }
  if (result.status === "verification_failed") {
    return createTaskTreeVerificationErrorResponseSchema.parse({
      success: false,
      error: {
        code: "verification_failed",
        reason: result.reason,
        ...common,
        reportComplete: false,
        mayHaveWritten: true,
      },
    });
  }
  if (result.failedOrdinal === undefined) {
    throw new Error("Outcome-unknown evidence lacks the uncertain ordinal.");
  }
  return createTaskTreeUnknownErrorResponseSchema.parse({
    success: false,
    error: {
      code: "outcome_unknown",
      reason: "outcome_unknown",
      ...common,
      reportComplete: false,
      mayHaveWritten: true,
      uncertainNodeId: plan.nodes[result.failedOrdinal]?.nodeId,
    },
  });
}

function handleOperationFailure(
  error: unknown,
  auditSink: CreateTaskCanaryAuditSink,
  metadata: Pick<CreateTaskCanaryAuditRecord, "requestMetadataHash" | "argsIdempotencyKeyHash" | "effectiveKeyHash">,
  startedAt: number,
  branch?: "tree",
) {
  if (error instanceof CreateTaskOperationError) {
    emitCanaryAudit(
      auditSink,
      metadata,
      error.detail.reason ? `${error.detail.code}.${error.detail.reason}` : error.detail.code,
      startedAt,
      branch,
    );
    return errorResponse(error);
  }
  const operationError = new CreateTaskOperationError({
    code: "internal_error",
    message: "create_task failed before a trustworthy result was available.",
    mayHaveWritten: true,
    retrySafe: false,
  });
  emitCanaryAudit(auditSink, metadata, operationError.detail.code, startedAt, branch);
  return errorResponse(operationError);
}

function emitCanaryAudit(
  auditSink: CreateTaskCanaryAuditSink,
  metadata: Pick<CreateTaskCanaryAuditRecord, "requestMetadataHash" | "argsIdempotencyKeyHash" | "effectiveKeyHash">,
  resultCode: CreateTaskCanaryAuditRecord["resultCode"],
  startedAt: number,
  branch?: "v4" | "tree",
) {
  const correlationId = `ct-${metadata.requestMetadataHash.slice(0, 12)}`;
  const record: CreateTaskCanaryAuditRecord = {
    correlationId,
    ...metadata,
    resultCode,
    elapsedMs: Math.max(0, Date.now() - startedAt),
    ...(branch === "tree" ? { branch } : {}),
  };
  try {
    auditSink(record);
  } catch {
    // Audit transport failure must not alter the Tool result. The same
    // privacy-safe record is emitted to stderr as a best-effort fallback.
    console.error(JSON.stringify(record));
  }
}

function errorResponse(error: CreateTaskOperationError) {
  const detail = error.detail.code === "ledger_invariant_failed"
    ? {
        code: error.detail.code,
        message: "The create_task Ledger invariant could not be proven safely.",
        mayHaveWritten: error.detail.mayHaveWritten,
        retrySafe: false,
        ...(error.detail.reason === undefined ? {} : { reason: error.detail.reason }),
      }
    : error.detail.code === "idempotency_conflict"
      ? {
          code: error.detail.code,
          message: "The idempotency key is already bound to a different creation intent.",
          mayHaveWritten: error.detail.mayHaveWritten,
          retrySafe: false,
          ...(error.detail.reason === undefined ? {} : { reason: error.detail.reason }),
        }
      : error.detail;
  const payload: CreateTaskErrorResponse = { success: false, error: detail };
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
    isError: true,
  };
}

export const _testExports = {
  createFileCanaryAuditSink,
  defaultAuditPath,
  resolveEffectiveKey,
  emitCanaryAudit,
  errorResponse,
};
