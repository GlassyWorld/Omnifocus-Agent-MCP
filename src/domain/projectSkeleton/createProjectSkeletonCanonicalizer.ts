import { createHash } from "crypto";
import type { CreateProjectSkeletonInput } from "./createProjectSkeletonSchemas.js";

export const PROJECT_SKELETON_FINGERPRINT_NAMESPACE = "create_project_skeleton:v1";
export const PROJECT_SKELETON_KEY_NAMESPACE = "create_project_skeleton:key:v1";

export type CanonicalProjectSkeletonPayload = {
  name: string;
  destination: { kind: "folder"; folderId: string };
  projectType: "parallel" | "sequential";
  groups: Array<{
    name: string;
    starterAction: { name: string };
  }>;
};

export function canonicalizeProjectSkeletonInput(
  input: CreateProjectSkeletonInput,
): CanonicalProjectSkeletonPayload {
  return {
    name: input.name.trim(),
    destination: { kind: "folder", folderId: input.destination.folderId },
    projectType: input.projectType,
    groups: input.groups.map(group => ({
      name: group.name.trim(),
      starterAction: { name: group.starterAction.name.trim() },
    })),
  };
}

export function fingerprintProjectSkeletonPayload(
  payload: CanonicalProjectSkeletonPayload,
): string {
  return createHash("sha256")
    .update(PROJECT_SKELETON_FINGERPRINT_NAMESPACE)
    .update("\0")
    .update(JSON.stringify(payload))
    .digest("hex");
}

export function hashProjectSkeletonIdempotencyKey(key: string): string {
  return createHash("sha256")
    .update(PROJECT_SKELETON_KEY_NAMESPACE)
    .update("\0")
    .update(key)
    .digest("hex");
}
