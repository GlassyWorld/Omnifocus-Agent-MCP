import { readFile } from "fs/promises";
import { describe, expect, it, vi } from "vitest";
import type { JxaJsonExecutor } from "./createInboxTask.js";
import {
  createStarterActionUnderCandidate,
  _testExports,
} from "./createStarterActionUnderCandidate.js";
import { _testExports as parentPrimitiveTestExports } from "./createTaskUnderParent.js";

const input = { name: "Start", candidateTaskId: "group-1", projectId: "project-1" };

describe("strict starter-under-candidate primitive", () => {
  it("passes only exact candidate, Project, and starter name fields", async () => {
    const execute = vi.fn<JxaJsonExecutor["execute"]>().mockResolvedValue({
      success: true,
      taskId: "starter-1",
      candidateTaskId: "group-1",
      projectId: "project-1",
    });
    await expect(createStarterActionUnderCandidate(input, { execute })).resolves.toEqual({
      success: true,
      taskId: "starter-1",
      candidateTaskId: "group-1",
      projectId: "project-1",
    });
    expect(execute).toHaveBeenCalledWith(expect.stringContaining("createStarterActionUnderCandidate.js"), input);
  });

  it("fails closed for malformed input, result, and identity echo", async () => {
    const execute = vi.fn();
    await expect(createStarterActionUnderCandidate({ ...input, candidateTaskId: " group-1" }, { execute }))
      .resolves.toMatchObject({ success: false, phase: "prewrite", reason: "invalid_input" });
    expect(execute).not.toHaveBeenCalled();
    await expect(createStarterActionUnderCandidate(input, { execute: async () => ({ success: true }) }))
      .resolves.toEqual({ success: false, phase: "unknown", errorCategory: "unknown", reason: "schema_drift" });
    await expect(createStarterActionUnderCandidate(input, { execute: async () => ({
      success: true, taskId: "starter-1", candidateTaskId: "other", projectId: "project-1",
    }) })).resolves.toMatchObject({
      success: false, phase: "postcreate", taskId: "starter-1", reason: "canonical_id_mismatch",
    });
  });

  it("does not swallow executor failure", async () => {
    await expect(createStarterActionUnderCandidate(input, {
      execute: async () => { throw new Error("executor_failure"); },
    })).rejects.toThrow("executor_failure");
  });

  it("proves the production parent primitive cannot accept a leaf candidate", async () => {
    const existingSource = await readFile(parentPrimitiveTestExports.resolveParentCreateScriptPath(), "utf8");
    expect(existingSource).toContain('if (kind !== "action_group") reject("parent_not_allowed", "unsupported_parent_kind")');
  });

  it("keeps the new path narrow, exact-ID anchored, and metadata-free", async () => {
    const source = await readFile(_testExports.resolveScriptPath(), "utf8");
    expect(source).toContain("Task.byIdentifier(payload.candidateTaskId)");
    expect(source).toContain("canonicalId(project.task) !== payload.projectId");
    expect(source).toContain("childrenOf(candidate).length !== 0");
    expect(source).toContain("new Task(payload.name, candidate)");
    expect(source).toContain("candidate.sequential = false");
    expect(source).not.toMatch(/byName|folderName|folderPath|flattenedTasks/i);
    expect(source).not.toMatch(/tagIds|note|dueDate|deferDate|plannedDate|flagged|estimatedMinutes/i);
    expect(source).not.toMatch(/moveSections|reparent|deleteObject/);
  });
});
