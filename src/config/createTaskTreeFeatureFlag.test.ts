import { describe, expect, it } from "vitest";
import { isCreateTaskTreeEnabled } from "./createTaskTreeFeatureFlag.js";

describe("OMNIFOCUS_CREATE_TASK_TREE_ENABLED", () => {
  it.each([undefined, "", "TRUE", "True", "1", "yes", "false"])(
    "keeps Tree disabled for %s",
    value => {
      expect(isCreateTaskTreeEnabled({ OMNIFOCUS_CREATE_TASK_TREE_ENABLED: value })).toBe(false);
    },
  );

  it("enables Tree only for the exact string true", () => {
    expect(isCreateTaskTreeEnabled({ OMNIFOCUS_CREATE_TASK_TREE_ENABLED: "true" })).toBe(true);
  });
});
