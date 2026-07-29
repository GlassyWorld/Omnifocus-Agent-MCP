import { readFile } from "fs/promises";
import { describe, expect, it, vi } from "vitest";
import type { JxaJsonExecutor } from "./createInboxTask.js";
import { readSameFolderProjectNameConflictRaw, _testExports } from "./readSameFolderProjectNameConflict.js";

describe("same-Folder Project conflict raw reader", () => {
  it("passes one Folder ID and one canonicalized name as data", async () => {
    const execute = vi.fn<JxaJsonExecutor["execute"]>().mockResolvedValue({ success: true, matchingCount: 0 });
    await readSameFolderProjectNameConflictRaw({ folderId: "folder-1", projectName: "Project" }, { execute });
    expect(execute).toHaveBeenCalledWith(expect.stringContaining("readSameFolderProjectNameConflict.js"), {
      folderId: "folder-1", projectName: "Project",
    });
  });

  it("checks only direct projects with exact case-sensitive equality and no name/path lookup", async () => {
    const source = await readFile(_testExports.resolveScriptPath(), "utf8");
    expect(source).toContain("Folder.byIdentifier(payload.folderId)");
    expect(source).toContain("const directProjects = folder.projects");
    expect(source).toContain("project.name === payload.projectName");
    expect(source).not.toContain("folder.flattenedProjects");
    expect(source).not.toMatch(/byName|folderName|folderPath|toLowerCase/i);
    expect(source).not.toMatch(/new\s+(Folder|Project|Task)|\.push\(|moveSections|deleteObject/);
  });
});
