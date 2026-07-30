import { describe, expect, it } from "vitest";
import {
  canonicalizeProjectSkeletonInput,
  fingerprintProjectSkeletonPayload,
  hashProjectSkeletonIdempotencyKey,
} from "./createProjectSkeletonCanonicalizer.js";

describe("Skeleton canonicalization and namespaces", () => {
  it("canonicalizes only frozen semantic fields", () => {
    expect(canonicalizeProjectSkeletonInput({
      name: " Project ",
      destination: { kind: "folder", folderId: "folder-1" },
      projectType: "sequential",
      groups: [{ name: " Group ", starterAction: { name: " Start " } }],
      idempotencyKey: "11111111-1111-4111-8111-111111111111",
    })).toEqual({
      name: "Project",
      destination: { kind: "folder", folderId: "folder-1" },
      projectType: "sequential",
      groups: [{ name: "Group", starterAction: { name: "Start" } }],
    });
  });

  it("separates payload and key namespaces", () => {
    const payload = {
      name: "Project",
      destination: { kind: "folder" as const, folderId: "folder-1" },
      projectType: "parallel" as const,
      groups: [{ name: "Group", starterAction: { name: "Start" } }],
    };
    expect(fingerprintProjectSkeletonPayload(payload)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashProjectSkeletonIdempotencyKey("11111111-1111-4111-8111-111111111111"))
      .toMatch(/^[a-f0-9]{64}$/);
    expect(fingerprintProjectSkeletonPayload(payload))
      .not.toBe(hashProjectSkeletonIdempotencyKey(JSON.stringify(payload)));
  });
});
