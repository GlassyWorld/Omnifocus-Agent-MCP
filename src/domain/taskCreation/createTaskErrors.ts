export type CreateTaskErrorCode =
  | "invalid_arguments"
  | "write_disabled"
  | "safety_guard_failed"
  | "test_environment_mismatch"
  | "duplicate_request"
  | "idempotency_conflict"
  | "ledger_invariant_failed"
  | "write_failed"
  | "project_not_found"
  | "project_not_active"
  | "project_validation_failed"
  | "parent_not_found"
  | "parent_not_allowed"
  | "parent_not_active"
  | "parent_validation_failed"
  | "tag_not_found"
  | "tag_not_allowed"
  | "mutually_exclusive_tags"
  | "tag_validation_failed"
  | "verification_failed"
  | "partial_success"
  | "outcome_unknown"
  | "replay_target_unavailable"
  | "internal_error";

export interface CreateTaskErrorDetail {
  code: CreateTaskErrorCode;
  message: string;
  mayHaveWritten: boolean;
  retrySafe: boolean;
  taskId?: string;
  idempotencyKey?: string;
  reason?: string;
  verificationDiff?: Record<string, unknown>;
}

export interface CreateTaskErrorResponse {
  success: false;
  error: CreateTaskErrorDetail;
}

export class CreateTaskOperationError extends Error {
  constructor(readonly detail: CreateTaskErrorDetail) {
    super(detail.message);
    this.name = "CreateTaskOperationError";
  }
}
