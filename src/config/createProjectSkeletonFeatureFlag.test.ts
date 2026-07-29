import { describe, expect, it } from "vitest";
import {
  CREATE_PROJECT_SKELETON_FEATURE_FLAG,
  isCreateProjectSkeletonEnabled,
} from "./createProjectSkeletonFeatureFlag.js";

describe("OMNIFOCUS_CREATE_PROJECT_SKELETON_ENABLED", () => {
  it.each([
    undefined,
    "",
    "false",
    "FALSE",
    "TRUE",
    "True",
    "1",
    "yes",
    " true ",
  ])("fails closed for %s", value => {
    expect(isCreateProjectSkeletonEnabled({
      [CREATE_PROJECT_SKELETON_FEATURE_FLAG]: value,
    })).toBe(false);
  });

  it("enables registration only for exact lowercase true", () => {
    expect(isCreateProjectSkeletonEnabled({
      [CREATE_PROJECT_SKELETON_FEATURE_FLAG]: "true",
    })).toBe(true);
  });
});
