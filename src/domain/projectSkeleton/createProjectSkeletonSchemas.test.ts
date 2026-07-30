import { describe, expect, it } from "vitest";
import {
  createProjectSkeletonInputSchema,
  createProjectSkeletonResultSchema,
  MAX_SKELETON_OBJECTS,
} from "./createProjectSkeletonSchemas.js";

const valid = {
  name: "Project",
  destination: { kind: "folder", folderId: "folder-1" },
  projectType: "parallel",
  groups: [{ name: "Plan", starterAction: { name: "Draft outline" } }],
  idempotencyKey: "11111111-1111-4111-8111-111111111111",
};

describe("create_project_skeleton strict schemas", () => {
  it("accepts the frozen 1-5 Group contract and trims names", () => {
    const parsed = createProjectSkeletonInputSchema.parse({
      ...valid,
      name: "  Project  ",
      groups: [{ name: "  Plan  ", starterAction: { name: "  Draft outline  " } }],
    });
    expect(parsed.name).toBe("Project");
    expect(parsed.groups[0]).toEqual({ name: "Plan", starterAction: { name: "Draft outline" } });
    expect(MAX_SKELETON_OBJECTS).toBe(11);
  });

  it("rejects zero and six Groups", () => {
    expect(createProjectSkeletonInputSchema.safeParse({ ...valid, groups: [] }).success).toBe(false);
    expect(createProjectSkeletonInputSchema.safeParse({
      ...valid,
      groups: Array.from({ length: 6 }, (_, index) => ({
        name: `Group ${index}`,
        starterAction: { name: `Starter ${index}` },
      })),
    }).success).toBe(false);
  });

  it("rejects empty names and duplicate trimmed Group names", () => {
    expect(createProjectSkeletonInputSchema.safeParse({
      ...valid,
      groups: [{ name: " ", starterAction: { name: "Start" } }],
    }).success).toBe(false);
    expect(createProjectSkeletonInputSchema.safeParse({
      ...valid,
      groups: [
        { name: "Plan", starterAction: { name: "One" } },
        { name: " Plan ", starterAction: { name: "Two" } },
      ],
    }).success).toBe(false);
  });

  it.each([
    { note: "not supported" },
    { additionalActions: [] },
    { parentNodeId: "node-1" },
    { tags: ["tag-1"] },
    { dueDate: "2026-07-29T00:00:00Z" },
  ])("rejects unknown top-level fields %#", extra => {
    expect(createProjectSkeletonInputSchema.safeParse({ ...valid, ...extra }).success).toBe(false);
  });

  it("rejects Group metadata and more than one starter representation", () => {
    expect(createProjectSkeletonInputSchema.safeParse({
      ...valid,
      groups: [{ name: "Plan", starterAction: { name: "Start", note: "x" } }],
    }).success).toBe(false);
    expect(createProjectSkeletonInputSchema.safeParse({
      ...valid,
      groups: [{ name: "Plan", starterAction: { name: "Start" }, actions: [{ name: "Second" }] }],
    }).success).toBe(false);
  });

  it("keeps success and failure response semantics disjoint", () => {
    const success = {
      success: true,
      operation: { idempotencyKey: valid.idempotencyKey, replayed: false },
      project: { id: "project-1", name: "Project", folderId: "folder-1", projectType: "parallel", verified: true },
      groups: [{ index: 0, id: "group-1", name: "Plan", verified: true,
        starterAction: { id: "starter-1", name: "Start", verified: true } }],
      partial: false,
    };
    expect(createProjectSkeletonResultSchema.safeParse(success).success).toBe(true);
    expect(createProjectSkeletonResultSchema.safeParse({ ...success, mayHaveWritten: true }).success).toBe(false);
    expect(createProjectSkeletonResultSchema.safeParse({
      success: false,
      code: "partial_success",
      message: "partial",
      mayHaveWritten: true,
      retrySafe: false,
    }).success).toBe(true);
  });
});
