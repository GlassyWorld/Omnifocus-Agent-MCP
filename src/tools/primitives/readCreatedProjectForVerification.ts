import { adaptQueryProjectItem } from "../../domain/project/projectAdapter.js";
import { mapRawProjectToProjectView } from "../../domain/project/projectMapper.js";
import type { ProjectView } from "../../domain/project/projectTypes.js";
import { queryOmnifocus, type QueryOmnifocusParams } from "./queryOmnifocus.js";
import { GET_PROJECT_RAW_FIELDS } from "./getProject.js";

export type CreatedProjectVerificationRead = {
  objectType: "project";
  project: ProjectView;
};
export type CreatedProjectVerificationReadResult =
  | { success: true; value: CreatedProjectVerificationRead }
  | {
      success: false;
      reason: "query_failed" | "not_found" | "not_exact" | "project_schema_drift";
      projectExists: boolean;
    };

type QueryResult = { success: boolean; items?: unknown[]; count?: number; error?: string };
export type ProjectVerificationQueryRunner = (params: QueryOmnifocusParams) => Promise<QueryResult>;

export async function readCreatedProjectForVerification(
  projectId: string,
  runner: ProjectVerificationQueryRunner = queryOmnifocus,
): Promise<CreatedProjectVerificationReadResult> {
  let result: QueryResult;
  try {
    result = await runner({
      entity: "projects",
      filters: { projectId },
      fields: [...GET_PROJECT_RAW_FIELDS],
      includeCompleted: true,
      limit: 2,
    });
  } catch {
    return { success: false, reason: "query_failed", projectExists: false };
  }
  if (!result.success) return { success: false, reason: "query_failed", projectExists: false };
  if (!Array.isArray(result.items)) {
    return { success: false, reason: "project_schema_drift", projectExists: false };
  }
  if (result.items.length === 0) return { success: false, reason: "not_found", projectExists: false };
  if (result.items.length !== 1) return { success: false, reason: "not_exact", projectExists: true };

  const adapted = adaptQueryProjectItem(asQueryItem(result.items[0]));
  if (!adapted.success) return { success: false, reason: "project_schema_drift", projectExists: true };
  if (adapted.project.id !== projectId) return { success: false, reason: "not_exact", projectExists: true };
  try {
    return {
      success: true,
      value: { objectType: "project", project: mapRawProjectToProjectView(adapted.project) },
    };
  } catch {
    return { success: false, reason: "project_schema_drift", projectExists: true };
  }
}

function asQueryItem(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}
