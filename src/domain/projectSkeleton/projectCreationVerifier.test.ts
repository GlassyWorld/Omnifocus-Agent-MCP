import { describe, expect, it } from "vitest";
import type { ProjectView } from "../project/projectTypes.js";
import type { CreatedProjectVerificationReadResult } from "../../tools/primitives/readCreatedProjectForVerification.js";
import { verifyProjectCreation } from "./projectCreationVerifier.js";

const expected = { id: "project-root-1", name: "Project", folderId: "folder-1", projectType: "parallel" as const };
function project(overrides: Partial<ProjectView> = {}): ProjectView {
  return {
    id: "project-root-1", name: "Project", note: "", kind: "standard",
    status: { raw: "Active", active: true, onHold: false, completed: false, dropped: false },
    sequential: false, flagged: false, completedByChildren: false,
    folder: { id: "folder-1", name: "Folder" },
    dates: { due: { direct: null, effective: null, source: "none" }, defer: { direct: null, effective: null, source: "none" } },
    tasks: { directIds: [], allIds: [], total: 0,
      byStatus: { available: 0, next: 0, blocked: 0, dueSoon: 0, overdue: 0, completed: 0, dropped: 0 } },
    timestamps: { created: null, modified: null }, ...overrides,
  };
}
function read(value: ProjectView = project()): CreatedProjectVerificationReadResult {
  return { success: true, value: { objectType: "project", project: value } };
}

describe("Project creation verifier", () => {
  it("returns a verified canonical Project only after exact readback", () => {
    expect(verifyProjectCreation(expected, read())).toEqual({
      success: true, project: { ...expected, status: "active", verified: true },
    });
  });

  it.each([
    [project({ folder: { id: "folder-2", name: "Other" } }), "wrong_folder"],
    [project({ name: "Other" }), "wrong_name"],
    [project({ sequential: true }), "wrong_project_type"],
    [project({ kind: "single_actions" }), "wrong_project_type"],
    [project({ status: { raw: "OnHold", active: false, onHold: true, completed: false, dropped: false } }), "wrong_status"],
  ] as const)("rejects mismatched Project facts %#", (actual, code) => {
    expect(verifyProjectCreation(expected, read(actual))).toEqual({ success: false, code });
  });

  it("distinguishes absent, failed, malformed, and wrong-object readback", () => {
    expect(verifyProjectCreation(expected, { success: false, reason: "not_found", projectExists: false }))
      .toEqual({ success: false, code: "not_found_after_write" });
    expect(verifyProjectCreation(expected, { success: false, reason: "query_failed", projectExists: false }))
      .toEqual({ success: false, code: "readback_failed" });
    expect(verifyProjectCreation(expected, { success: false, reason: "project_schema_drift", projectExists: true }))
      .toEqual({ success: false, code: "malformed_readback" });
    const wrongObject = { success: true, value: { objectType: "task", project: project() } } as unknown as CreatedProjectVerificationReadResult;
    expect(verifyProjectCreation(expected, wrongObject)).toEqual({ success: false, code: "malformed_readback" });
  });

  it("does not accept a same-name Project with a different canonical ID", () => {
    expect(verifyProjectCreation(expected, read(project({ id: "other" }))))
      .toEqual({ success: false, code: "malformed_readback" });
  });
});
