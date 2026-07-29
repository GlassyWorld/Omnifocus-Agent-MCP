import { describe, expect, it, vi } from "vitest";
import { readSameFolderProjectNameConflict } from "./sameFolderProjectNameConflict.js";

describe("same-Folder exact Project name conflict", () => {
  it.each([[1, true], [2, true], [0, false]] as const)("maps %i direct exact matches to conflict=%s", async (matchingCount, conflict) => {
    const reader = vi.fn(async () => ({
      success: true, folderId: "folder-1", projectName: "Project", matchingCount,
    }));
    await expect(readSameFolderProjectNameConflict({ folderId: "folder-1", projectName: "Project" }, reader))
      .resolves.toEqual({ success: true, conflict, matchingCount, canonicalName: "Project" });
  });

  it("trims once before the exact same-Folder read", async () => {
    const reader = vi.fn(async () => ({ success: true, folderId: "folder-1", projectName: "Project", matchingCount: 1 }));
    await readSameFolderProjectNameConflict({ folderId: "folder-1", projectName: "  Project  " }, reader);
    expect(reader).toHaveBeenCalledWith({ folderId: "folder-1", projectName: "Project" });
  });

  it("freezes case-sensitive exact-name behavior", async () => {
    const reader = vi.fn(async ({ projectName }: { projectName: string }) => ({
      success: true, folderId: "folder-1", projectName, matchingCount: projectName === "Project" ? 1 : 0,
    }));
    await expect(readSameFolderProjectNameConflict({ folderId: "folder-1", projectName: "project" }, reader))
      .resolves.toMatchObject({ success: true, conflict: false });
  });

  it("does not treat a same name in a different Folder as a conflict", async () => {
    const reader = vi.fn(async () => ({ success: true, folderId: "folder-1", projectName: "Project", matchingCount: 0 }));
    await expect(readSameFolderProjectNameConflict({ folderId: "folder-1", projectName: "Project" }, reader))
      .resolves.toMatchObject({ success: true, conflict: false });
    expect(reader).toHaveBeenCalledWith({ folderId: "folder-1", projectName: "Project" });
  });

  it("counts inactive and dropped exact-name Projects because status is intentionally not filtered", async () => {
    const reader = vi.fn(async () => ({ success: true, folderId: "folder-1", projectName: "Project", matchingCount: 2 }));
    await expect(readSameFolderProjectNameConflict({ folderId: "folder-1", projectName: "Project" }, reader))
      .resolves.toMatchObject({ success: true, conflict: true, matchingCount: 2 });
  });

  it("fails closed for invalid input, reader errors, and malformed results", async () => {
    const reader = vi.fn();
    await expect(readSameFolderProjectNameConflict({ folderId: "", projectName: "Project" }, reader))
      .resolves.toEqual({ success: false, reason: "invalid_folder_id" });
    await expect(readSameFolderProjectNameConflict({ folderId: "folder-1", projectName: "  " }, reader))
      .resolves.toEqual({ success: false, reason: "invalid_project_name" });
    expect(reader).not.toHaveBeenCalled();
    await expect(readSameFolderProjectNameConflict({ folderId: "folder-1", projectName: "Project" }, async () => { throw new Error("private"); }))
      .resolves.toEqual({ success: false, reason: "reader_failed" });
    await expect(readSameFolderProjectNameConflict({ folderId: "folder-1", projectName: "Project" }, async () => ({ success: true })))
      .resolves.toEqual({ success: false, reason: "schema_drift" });
  });
});
