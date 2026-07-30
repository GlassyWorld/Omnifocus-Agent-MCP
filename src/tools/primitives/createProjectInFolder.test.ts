import { readFile } from "fs/promises";
import { describe, expect, it, vi } from "vitest";
import type { JxaJsonExecutor } from "./createInboxTask.js";
import { createProjectInFolder, _testExports } from "./createProjectInFolder.js";

const input = { name: "Project", folderId: "folder-1", projectType: "parallel" as const };

describe("strict createProjectInFolder primitive", () => {
  it.each(["parallel", "sequential"] as const)("passes exact canonical %s payload and parses success", async projectType => {
    const execute = vi.fn<JxaJsonExecutor["execute"]>().mockResolvedValue({
      success: true,
      project: { id: "project-root-1", name: "Project", folderId: "folder-1", projectType, status: "active" },
    });
    await expect(createProjectInFolder({ ...input, projectType }, { execute })).resolves.toMatchObject({
      success: true, project: { id: "project-root-1", projectType },
    });
    expect(execute).toHaveBeenCalledWith(expect.stringContaining("createProjectInFolder.js"), {
      name: "Project", folderId: "folder-1", projectType,
    });
  });

  it("rejects invalid projectType and malformed canonical Folder ID before the executor", async () => {
    const execute = vi.fn();
    await expect(createProjectInFolder({ ...input, projectType: "serial" as never }, { execute }))
      .resolves.toMatchObject({ success: false, phase: "prewrite", errorCategory: "invalid_arguments" });
    await expect(createProjectInFolder({ ...input, folderId: " folder-1" }, { execute }))
      .resolves.toMatchObject({ success: false, phase: "prewrite", errorCategory: "invalid_arguments" });
    expect(execute).not.toHaveBeenCalled();
  });

  it("maps malformed results and wrong Folder echo without losing a verified candidate ID", async () => {
    await expect(createProjectInFolder(input, { execute: async () => ({ success: true }) }))
      .resolves.toEqual({ success: false, phase: "unknown", errorCategory: "unknown", reason: "schema_drift" });
    await expect(createProjectInFolder(input, { execute: async () => ({
      success: true,
      project: { id: "project-root-1", name: "Project", folderId: "folder-2", projectType: "parallel", status: "active" },
    }) })).resolves.toEqual({
      success: false, phase: "postcreate", projectId: "project-root-1",
      errorCategory: "postcreate_failure", reason: "wrong_folder",
    });
  });

  it("does not swallow executor failures", async () => {
    await expect(createProjectInFolder(input, { execute: async () => { throw new Error("executor_failure"); } }))
      .rejects.toThrow("executor_failure");
  });

  it("uses exact Folder ID and only the frozen Project fields with no lookup fallback", async () => {
    const source = await readFile(_testExports.resolveScriptPath(), "utf8");
    expect(source).toContain("Folder.byIdentifier(payload.folderId)");
    expect(source).toContain("new Project(payload.name, folder)");
    expect(source).toContain("project.sequential = payload.projectType === \"sequential\"");
    expect(source).toContain("project.status = Project.Status.Active");
    expect(source).toContain("canonicalId(project.task)");
    expect(source).not.toMatch(/byName|folderName|folderPath|library\.(beginning|ending)/i);
    expect(source).not.toMatch(/tag|note|dueDate|deferDate|plannedDate|flagged|estimatedMinutes/i);
    expect(source).not.toMatch(/moveSections|reparent|deleteObject/);
  });
});
