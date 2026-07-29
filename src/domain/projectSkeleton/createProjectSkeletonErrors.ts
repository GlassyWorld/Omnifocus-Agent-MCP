import type { CreateProjectSkeletonFailure } from "./createProjectSkeletonSchemas.js";

export type ProjectSkeletonErrorCode =
  | "invalid_arguments"
  | "s3_scope_supports_at_most_two_groups"
  | "idempotency_conflict"
  | "folder_not_eligible"
  | "project_name_conflict"
  | "write_failed"
  | "partial_success"
  | "verification_failed"
  | "outcome_uncertain"
  | "replay_target_unavailable"
  | "write_disabled";

export function skeletonFailure(
  code: ProjectSkeletonErrorCode,
  message: string,
  mayHaveWritten: boolean,
  retrySafe: boolean,
  progress?: CreateProjectSkeletonFailure["progress"],
): CreateProjectSkeletonFailure {
  return {
    success: false,
    code,
    message,
    mayHaveWritten,
    retrySafe,
    ...(progress === undefined ? {} : { progress }),
  };
}

export class ProjectSkeletonLedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProjectSkeletonLedgerError";
  }
}
