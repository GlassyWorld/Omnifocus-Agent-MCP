import { describe, expect, it } from "vitest";
import { parseTreeTaskObservation } from "./createTaskTreeObservation.js";

function observation() {
  return {
    taskId: "task-id",
    kind: "action" as const,
    placement: { inInbox: true, projectId: null, parentId: null },
    fields: {
      name: "Private task",
      note: "Private note",
      plannedDate: "2026-07-25T00:00:00.000Z",
      dueDate: null,
      deferDate: null,
      flagged: false,
      estimatedMinutes: null,
    },
    tagIds: ["tag-z", "tag-a"],
    directChildIds: [],
  };
}

describe("create_task Tree V5 strict observation", () => {
  it("parses the bounded shape and canonicalizes only the unordered Tag set", () => {
    expect(parseTreeTaskObservation(observation())).toMatchObject({
      taskId: "task-id",
      tagIds: ["tag-a", "tag-z"],
      directChildIds: [],
    });
  });

  it.each([
    ["root unknown field", { ...observation(), unknown: true }],
    ["placement unknown field", {
      ...observation(),
      placement: { ...observation().placement, path: "Private/Path" },
    }],
    ["fields unknown field", {
      ...observation(),
      fields: { ...observation().fields, displayName: "Private" },
    }],
    ["empty task ID", { ...observation(), taskId: "" }],
    ["oversized task ID", { ...observation(), taskId: "x".repeat(513) }],
    ["non-canonical date", {
      ...observation(),
      fields: { ...observation().fields, plannedDate: "2026-07-25T08:00:00+08:00" },
    }],
    ["duplicate Tag", { ...observation(), tagIds: ["tag-a", "tag-a"] }],
    ["duplicate child", { ...observation(), directChildIds: ["child", "child"] }],
    ["unbounded child list", {
      ...observation(),
      directChildIds: Array.from({ length: 21 }, (_, index) => `child-${index}`),
    }],
  ])("rejects %s", (_label, value) => {
    expect(() => parseTreeTaskObservation(value)).toThrow();
  });
});
