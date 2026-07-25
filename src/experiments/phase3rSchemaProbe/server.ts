import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { ZodRawShape, ZodTypeAny } from "zod";
import {
  phase3rPhase3RelationSchema,
  phase3rPhase3SuccessSchema,
  phase3rPhase3WireInputSchema,
  phase3rProbeCRelationSchema,
  phase3rProbeCWireInputSchema,
  phase3rRequiredTreeRelationSchema,
  phase3rRequiredTreeInputSchema,
  phase3rStaticResponseSchema,
  phase3rV4SuccessSchema,
  type Phase3rProbeMode,
} from "./schemas.js";
import { PHASE3R_PROBE_TOOLS_LIST_SHA256 } from "./hashes.js";

export const PHASE3R_PROBE_VERSION = "3r-p.1";

const PHASE3_CREATE_TASK_DESCRIPTION = "Create one new OmniFocus task, or optionally one explicit single-root action tree of 2-5 total nodes. The Tree contract is published fail-closed and its independent runtime gate may be disabled. destination is required: Inbox, one exact Active Project canonical ID from a fresh get_project read, or one exact existing ordinary Action Group canonical ID from a fresh get_task read. Tree nodes may reference only earlier public nodeId values; they cannot provide destinations, kinds, OmniFocus parent IDs, or idempotency keys. Optional tagIds accepts 1-5 unique canonical IDs of existing Active Tags selected from fresh search_tags results; names and paths are never mutation identifiers, all requested Tags and ancestors are revalidated immediately before creation, and this Tool never creates Tags. Before a Tree call, restate the final tree, external destination, and every node's full Tag paths; AI-generated or changed structure requires explicit confirmation of that exact version and a fresh idempotencyKey. This server may return write_disabled without touching OmniFocus. partial_success, verification_failed, and outcome_unknown may represent created nodes and must never be automatically retried or supplemented. Repeats, notifications, edits, moves, reparenting, completion, deletion, fallback, silent Tag omission, automatic Tag creation, and generic batch CRUD are unsupported.";

export interface Phase3rProbeDefinition {
  mode: Phase3rProbeMode;
  serverName: string;
  serverVersion: string;
  toolName: string;
  descriptionMarker: string;
  description: string;
  inputSchema: ZodTypeAny;
  relationSchema: ZodTypeAny;
  outputSchema: ZodTypeAny;
}

type ProbeRegisterToolServer = {
  registerTool(
    name: string,
    config: {
      description: string;
      inputSchema: ZodTypeAny;
      outputSchema: ZodRawShape;
      annotations: {
        readOnlyHint: boolean;
        destructiveHint: boolean;
        openWorldHint: boolean;
        idempotentHint: boolean;
      };
    },
    handler: (arguments_: unknown) => Promise<CallToolResult>,
  ): void;
};

function definitionForMode(mode: Phase3rProbeMode): Phase3rProbeDefinition {
  const identity = {
    serverName: `phase3r-schema-probe-${mode.toLowerCase()}`,
    serverVersion: `${PHASE3R_PROBE_VERSION}-${mode.toLowerCase()}`,
    descriptionMarker: `[PHASE3R_SCHEMA_PROBE_${mode}]`,
  };
  if (mode === "A") {
    return {
      mode,
      ...identity,
      toolName: "create_task",
      description: `${PHASE3_CREATE_TASK_DESCRIPTION} ${identity.descriptionMarker}`,
      inputSchema: phase3rPhase3WireInputSchema,
      relationSchema: phase3rPhase3RelationSchema,
      outputSchema: phase3rV4SuccessSchema,
    };
  }
  if (mode === "B") {
    return {
      mode,
      ...identity,
      toolName: "create_task",
      description: `${PHASE3_CREATE_TASK_DESCRIPTION} ${identity.descriptionMarker}`,
      inputSchema: phase3rPhase3WireInputSchema,
      relationSchema: phase3rPhase3RelationSchema,
      outputSchema: phase3rPhase3SuccessSchema,
    };
  }
  if (mode === "C") {
    return {
      mode,
      ...identity,
      toolName: "create_task",
      description: `Phase 3R explicit-branch compatibility probe; static and non-mutating. ${identity.descriptionMarker}`,
      inputSchema: phase3rProbeCWireInputSchema,
      relationSchema: phase3rProbeCRelationSchema,
      outputSchema: phase3rStaticResponseSchema,
    };
  }
  return {
    mode,
    ...identity,
    toolName: "phase3r_create_task_tree_schema_probe",
    description: `Phase 3R independent Tree schema compatibility probe; static and non-mutating. ${identity.descriptionMarker}`,
    inputSchema: phase3rRequiredTreeInputSchema,
    relationSchema: phase3rRequiredTreeRelationSchema,
    outputSchema: phase3rStaticResponseSchema,
  };
}

export function getPhase3rProbeDefinition(mode: Phase3rProbeMode): Phase3rProbeDefinition {
  return definitionForMode(mode);
}

export interface Phase3rProbeLogEvent {
  mode: Phase3rProbeMode;
  event: "started" | "stopped" | "call_succeeded" | "call_rejected";
  resultCode?: "static_probe_success" | "invalid_arguments";
  toolsListSha256?: string;
}

export function phase3rProbeStartedEvent(mode: Phase3rProbeMode): Phase3rProbeLogEvent {
  return {
    mode,
    event: "started",
    toolsListSha256: PHASE3R_PROBE_TOOLS_LIST_SHA256[mode],
  };
}

export type Phase3rProbeLogSink = (event: Phase3rProbeLogEvent) => void;

function fixedResponse(mode: Phase3rProbeMode): CallToolResult {
  const probe = { success: true as const, probe: mode };
  const structuredContent = mode === "A" || mode === "B"
    ? {
        success: true,
        created: {
          id: "phase3r-static-task",
          name: "Phase 3R static schema response",
          note: "",
          location: { kind: "inbox" },
          plannedDate: null,
          dueDate: null,
          deferDate: null,
          flagged: false,
          estimatedMinutes: null,
        },
        idempotency: {
          key: "phase3r-static-key",
          replayed: false,
          replayUntil: "2099-01-01T00:00:00.000Z",
        },
        warnings: [],
      }
    : probe;
  return {
    content: [{
      type: "text",
      text: JSON.stringify(probe),
    }],
    structuredContent,
  };
}

export function createPhase3rSchemaProbeServer(
  mode: Phase3rProbeMode,
  log: Phase3rProbeLogSink = () => undefined,
): { server: McpServer; definition: Phase3rProbeDefinition } {
  const definition = definitionForMode(mode);
  const server = new McpServer(
    { name: definition.serverName, version: definition.serverVersion },
    { instructions: `Schema-only probe ${mode}. It cannot read or mutate external state.` },
  );

  const registrationServer = server as unknown as ProbeRegisterToolServer;
  registrationServer.registerTool(
    definition.toolName,
    {
      description: definition.description,
      inputSchema: definition.inputSchema,
      outputSchema: (definition.outputSchema as unknown as { shape: ZodRawShape }).shape,
      annotations: {
        // Preserve mutation-Tool metadata parity for compatibility testing.
        // Runtime safety comes from the Probe having no executor or production imports.
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
        idempotentHint: true,
      },
    },
    async arguments_ => {
      const parsed = definition.relationSchema.safeParse(arguments_);
      if (!parsed.success) {
        log({ mode, event: "call_rejected", resultCode: "invalid_arguments" });
        throw new Error("invalid_arguments");
      }
      log({ mode, event: "call_succeeded", resultCode: "static_probe_success" });
      return fixedResponse(mode);
    },
  );

  return { server, definition };
}
