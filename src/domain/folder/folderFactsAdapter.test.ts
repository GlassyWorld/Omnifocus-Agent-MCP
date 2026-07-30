import { describe, expect, it, vi } from "vitest";
import { resolveEligibleFolderFacts } from "./folderFactsAdapter.js";

function rawFolder(overrides: Record<string, unknown> = {}) {
  return {
    success: true, exists: true, objectType: "folder",
    requestedFolderId: "folder-1", id: "folder-1", name: "Projects",
    status: "Active", active: true, ancestorDropped: false, ...overrides,
  };
}

describe("canonical Folder facts adapter", () => {
  it("returns exact eligible active Folder facts", async () => {
    await expect(resolveEligibleFolderFacts("folder-1", async () => rawFolder())).resolves.toEqual({
      success: true,
      facts: { id: "folder-1", name: "Projects", status: "Active", active: true, ancestorDropped: false },
    });
  });

  it("distinguishes not found and non-Folder objects", async () => {
    await expect(resolveEligibleFolderFacts("folder-1", async () => ({
      success: true, exists: false, requestedFolderId: "folder-1",
    }))).resolves.toEqual({ success: false, reason: "not_found" });
    await expect(resolveEligibleFolderFacts("folder-1", async () => rawFolder({ objectType: "project" })))
      .resolves.toEqual({ success: false, reason: "not_folder" });
  });

  it("rejects inactive self and dropped ancestors", async () => {
    await expect(resolveEligibleFolderFacts("folder-1", async () => rawFolder({ status: "Dropped", active: false })))
      .resolves.toEqual({ success: false, reason: "folder_not_active" });
    await expect(resolveEligibleFolderFacts("folder-1", async () => rawFolder({ ancestorDropped: true })))
      .resolves.toEqual({ success: false, reason: "dropped_ancestor" });
  });

  it("rejects identity mismatch and inconsistent status mapping", async () => {
    await expect(resolveEligibleFolderFacts("folder-1", async () => rawFolder({ id: "folder-2" })))
      .resolves.toEqual({ success: false, reason: "canonical_id_mismatch" });
    await expect(resolveEligibleFolderFacts("folder-1", async () => rawFolder({ status: "Dropped", active: true })))
      .resolves.toEqual({ success: false, reason: "schema_drift" });
  });

  it.each(["", " ", " folder-1", "folder-1 ", "x".repeat(513)])(
    "rejects malformed canonical ID without invoking the reader: %j",
    async folderId => {
      const reader = vi.fn();
      await expect(resolveEligibleFolderFacts(folderId, reader))
        .resolves.toEqual({ success: false, reason: "invalid_folder_id" });
      expect(reader).not.toHaveBeenCalled();
    },
  );

  it("fails closed on reader errors and malformed payloads", async () => {
    await expect(resolveEligibleFolderFacts("folder-1", async () => { throw new Error("private"); }))
      .resolves.toEqual({ success: false, reason: "reader_failed" });
    await expect(resolveEligibleFolderFacts("folder-1", async () => ({ success: true, exists: true, id: "folder-1" })))
      .resolves.toEqual({ success: false, reason: "schema_drift" });
  });
});
