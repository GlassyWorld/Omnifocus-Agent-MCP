import { readFile } from "fs/promises";
import { describe, expect, it, vi } from "vitest";
import type { JxaJsonExecutor } from "./createInboxTask.js";
import { readSameFolderProjectNameConflictRaw, _testExports } from "./readSameFolderProjectNameConflict.js";

type NativeProjectCollection = {
  length: number;
  forEach: (callback: (project: { name: string }) => void) => void;
  map: <T>(callback: (project: { name: string }) => T) => T[];
  [Symbol.iterator]: () => Iterator<{ name: string }>;
};

function nativeProjectCollection(names: readonly string[]): NativeProjectCollection {
  const projects = names.map(name => ({ name }));
  return {
    length: projects.length,
    forEach: callback => projects.forEach(callback),
    map: callback => projects.map(callback),
    [Symbol.iterator]: () => projects[Symbol.iterator](),
  };
}

async function executeInnerReader(folder: object | null): Promise<unknown> {
  const source = await readFile(_testExports.resolveScriptPath(), "utf8");
  const match = source.match(/const INNER_SOURCE_TEMPLATE = `([\s\S]*?)`;\n\nfunction readPayload/);
  if (!match) throw new Error("inner_source_not_found");

  const encodedPayload = Buffer.from(JSON.stringify({
    folderId: "folder-1",
    projectName: "Project",
  }), "utf8").toString("base64");
  const innerSource = match[1].replace("${PAYLOAD_PLACEHOLDER}", encodedPayload);
  const Data = {
    fromBase64(value: string) {
      return { toString: () => Buffer.from(value, "base64").toString("utf8") };
    },
  };
  const Folder = { byIdentifier: (id: string) => id === "folder-1" ? folder : null };
  const output = new Function("Data", "Folder", `return ${innerSource};`)(Data, Folder);
  return JSON.parse(output);
}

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
    expect(source).toContain("const normalizedProjects = Array.from(directProjects)");
    expect(source).not.toContain("!Array.isArray(directProjects)");
    expect(source).toContain("project.name === payload.projectName");
    expect(source).not.toContain("folder.flattenedProjects");
    expect(source).not.toMatch(/byName|folderName|folderPath|toLowerCase/i);
    expect(source).not.toMatch(/new\s+(Folder|Project|Task)|\.push\(|moveSections|deleteObject/);
  });

  it("accepts the observed native iterable collection when no direct Project conflicts", async () => {
    await expect(executeInnerReader({
      id: { primaryKey: "folder-1" },
      projects: nativeProjectCollection(["Different Project"]),
    })).resolves.toEqual({
      success: true,
      folderId: "folder-1",
      projectName: "Project",
      matchingCount: 0,
    });
  });

  it("counts an exact direct Project conflict from the observed native iterable collection", async () => {
    await expect(executeInnerReader({
      id: { primaryKey: "folder-1" },
      projects: nativeProjectCollection(["Different Project", "Project"]),
    })).resolves.toEqual({
      success: true,
      folderId: "folder-1",
      projectName: "Project",
      matchingCount: 1,
    });
  });

  it("accepts an empty observed native iterable collection as no conflict", async () => {
    await expect(executeInnerReader({
      id: { primaryKey: "folder-1" },
      projects: nativeProjectCollection([]),
    })).resolves.toEqual({
      success: true,
      folderId: "folder-1",
      projectName: "Project",
      matchingCount: 0,
    });
  });

  it("fails closed when the native collection cannot be accessed", async () => {
    const folder = { id: { primaryKey: "folder-1" } };
    Object.defineProperty(folder, "projects", {
      get() { throw new Error("native_collection_unavailable"); },
    });
    await expect(executeInnerReader(folder)).resolves.toEqual({ success: false, reason: "reader_failed" });
  });

  it("fails closed when the exact Folder cannot be found", async () => {
    await expect(executeInnerReader(null)).resolves.toEqual({ success: false, reason: "folder_not_found" });
  });
});
