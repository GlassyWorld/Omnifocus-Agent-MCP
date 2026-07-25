import { readFile } from "fs/promises";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";
import {
  inputSchema as productionCreateTaskInputSchema,
  outputSchema as productionCreateTaskOutputShape,
} from "../../tools/definitions/createTask.js";
import {
  PERSONAL_PRODUCTION_TOOL_NAMES,
} from "../../serverRegistration.js";

const here = dirname(fileURLToPath(import.meta.url));

describe("create_task Tree V5 Phase 3 production isolation", () => {
  it("publishes only optional Tree additions on the existing strict V4 surface", () => {
    expect(Object.keys(productionCreateTaskInputSchema.shape).sort()).toEqual([
      "deferDate",
      "destination",
      "dueDate",
      "estimatedMinutes",
      "flagged",
      "idempotencyKey",
      "name",
      "note",
      "plannedDate",
      "tagIds",
      "tree",
    ]);
    expect(Object.keys(productionCreateTaskOutputShape)).toEqual([
      "success",
      "created",
      "idempotency",
      "warnings",
      "createdTree",
    ]);
    expect(productionCreateTaskInputSchema.shape).toHaveProperty("tree");
    expect(productionCreateTaskOutputShape).toHaveProperty("createdTree");
  });

  it("keeps the exact personal-production Tool set and no Tree Tool", () => {
    expect([...PERSONAL_PRODUCTION_TOOL_NAMES].sort()).toEqual([
      "create_task",
      "get_completed_since",
      "get_lean_snapshot",
      "get_project",
      "get_task",
      "search_tags",
    ]);
    expect(PERSONAL_PRODUCTION_TOOL_NAMES.some(name => name.includes("tree"))).toBe(false);
  });

  it("does not make the Phase 2 mutating internals reachable from production registration", async () => {
    const sources = await Promise.all([
      readFile(join(here, "..", "..", "tools", "definitions", "createTask.ts"), "utf8"),
      readFile(join(here, "..", "..", "serverRegistration.ts"), "utf8"),
      readFile(join(here, "..", "..", "serverInstructions.ts"), "utf8"),
    ]);
    for (const source of sources) {
      expect(source).not.toContain("CreateTaskTreeService");
      expect(source).not.toContain("createTaskTreeNodePrimitive");
      expect(source).not.toContain("createTaskTreeObservation");
      expect(source).not.toContain("CreateTaskTreeLedger");
    }
  });
});
