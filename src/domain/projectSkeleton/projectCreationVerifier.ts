import type { CreatedProjectVerificationReadResult } from "../../tools/primitives/readCreatedProjectForVerification.js";
import type { ProjectExecutionType } from "../../tools/primitives/createProjectInFolder.js";

export type ExpectedProjectCreation = {
  id: string;
  name: string;
  folderId: string;
  projectType: ProjectExecutionType;
};
export type VerifiedProjectCreation = ExpectedProjectCreation & {
  status: "active";
  verified: true;
};
export type ProjectCreationVerificationResult =
  | { success: true; project: VerifiedProjectCreation }
  | {
      success: false;
      code:
        | "not_found_after_write"
        | "wrong_folder"
        | "wrong_name"
        | "wrong_project_type"
        | "wrong_status"
        | "malformed_readback"
        | "readback_failed";
    };

export function verifyProjectCreation(
  expected: ExpectedProjectCreation,
  readback: CreatedProjectVerificationReadResult,
): ProjectCreationVerificationResult {
  if (!readback.success) {
    if (readback.reason === "not_found") return { success: false, code: "not_found_after_write" };
    if (readback.reason === "query_failed") return { success: false, code: "readback_failed" };
    return { success: false, code: "malformed_readback" };
  }
  if (readback.value.objectType !== "project") return { success: false, code: "malformed_readback" };
  const actual = readback.value.project;
  if (actual.id !== expected.id) return { success: false, code: "malformed_readback" };
  if (actual.name !== expected.name) return { success: false, code: "wrong_name" };
  if (actual.folder?.id !== expected.folderId) return { success: false, code: "wrong_folder" };
  if (actual.kind !== "standard") return { success: false, code: "wrong_project_type" };
  const actualType: ProjectExecutionType = actual.sequential ? "sequential" : "parallel";
  if (actualType !== expected.projectType) return { success: false, code: "wrong_project_type" };
  if (!actual.status.active || actual.status.raw !== "Active") return { success: false, code: "wrong_status" };

  return { success: true, project: { ...expected, status: "active", verified: true } };
}
