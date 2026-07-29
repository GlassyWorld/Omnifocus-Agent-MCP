import { describe, expect, it, vi } from "vitest";
import { GET_PROJECT_RAW_FIELDS } from "./getProject.js";
import {
  readCreatedProjectForVerification,
  type ProjectVerificationQueryRunner,
} from "./readCreatedProjectForVerification.js";

function rawProject(overrides: Record<string, unknown> = {}) {
  return {
    id: "project-root-1", name: "Project", note: "", status: "Active",
    sequential: false, flagged: false, containsSingletonActions: false,
    completedByChildren: false, folderId: "folder-1", folderName: "Folder",
    directTaskIds: [], taskIds: [],
    taskStatusCounts: { available: 0, next: 0, blocked: 0, dueSoon: 0, overdue: 0, completed: 0, dropped: 0 },
    dueDate: null, effectiveDueDate: null, deferDate: null, effectiveDeferDate: null,
    creationDate: null, modificationDate: null, ...overrides,
  };
}

describe("created Project exact readback", () => {
  it("anchors the query on the primitive-returned canonical Project ID", async () => {
    const runner = vi.fn<ProjectVerificationQueryRunner>().mockResolvedValue({ success: true, items: [rawProject()] });
    await expect(readCreatedProjectForVerification("project-root-1", runner)).resolves.toMatchObject({
      success: true,
      value: { objectType: "project", project: { id: "project-root-1", name: "Project", folder: { id: "folder-1" } } },
    });
    expect(runner).toHaveBeenCalledWith({
      entity: "projects", filters: { projectId: "project-root-1" },
      fields: [...GET_PROJECT_RAW_FIELDS], includeCompleted: true, limit: 2,
    });
  });

  it("distinguishes not found, non-exact identity, and malformed mapper data", async () => {
    await expect(readCreatedProjectForVerification("project-root-1", async () => ({ success: true, items: [] })))
      .resolves.toEqual({ success: false, reason: "not_found", projectExists: false });
    await expect(readCreatedProjectForVerification("project-root-1", async () => ({ success: true, items: [rawProject({ id: "other" })] })))
      .resolves.toEqual({ success: false, reason: "not_exact", projectExists: true });
    await expect(readCreatedProjectForVerification("project-root-1", async () => ({ success: true, items: [rawProject({ status: "Unknown" })] })))
      .resolves.toEqual({ success: false, reason: "project_schema_drift", projectExists: true });
  });

  it("does not recognize a same-name interfering Project with another ID", async () => {
    await expect(readCreatedProjectForVerification("project-root-1", async () => ({
      success: true, items: [rawProject({ id: "same-name-other", name: "Project" })],
    }))).resolves.toEqual({ success: false, reason: "not_exact", projectExists: true });
  });

  it("fails closed on reader failures and multiple results", async () => {
    await expect(readCreatedProjectForVerification("project-root-1", async () => { throw new Error("private"); }))
      .resolves.toEqual({ success: false, reason: "query_failed", projectExists: false });
    await expect(readCreatedProjectForVerification("project-root-1", async () => ({ success: true, items: [rawProject(), rawProject()] })))
      .resolves.toEqual({ success: false, reason: "not_exact", projectExists: true });
  });
});
