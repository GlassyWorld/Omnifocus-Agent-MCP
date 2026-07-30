import { readFile } from "fs/promises";
import { describe, expect, it, vi } from "vitest";
import type { JxaJsonExecutor } from "./createInboxTask.js";
import { readFolderFactsRaw, _testExports } from "./readFolderFacts.js";

describe("readFolderFacts raw primitive", () => {
  it("passes only the canonical Folder ID as data", async () => {
    const execute = vi.fn<JxaJsonExecutor["execute"]>().mockResolvedValue({ success: true, exists: false });
    await readFolderFactsRaw("folder-1", { execute });
    expect(execute).toHaveBeenCalledWith(expect.stringContaining("readFolderFacts.js"), { folderId: "folder-1" });
  });

  it("uses exact Folder identity, walks ancestors, and has no mutation or fallback", async () => {
    const source = await readFile(_testExports.resolveFolderFactsScriptPath(), "utf8");
    expect(source).toContain("Folder.byIdentifier(payload.folderId)");
    expect(source).toContain("ancestor = folder.parent");
    expect(source).toContain("folder.status === Folder.Status.Active");
    expect(source).not.toMatch(/byName|folderName|folderPath|flattenedFolders\.byName/i);
    expect(source).not.toMatch(/new\s+(Folder|Project|Task)|\.push\(|moveSections|deleteObject/);
  });
});
