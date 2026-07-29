export const CREATE_PROJECT_SKELETON_FEATURE_FLAG =
  "OMNIFOCUS_CREATE_PROJECT_SKELETON_ENABLED";

export function isCreateProjectSkeletonEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env[CREATE_PROJECT_SKELETON_FEATURE_FLAG] === "true";
}
