/** Tree creation is fail-closed unless the runtime value is exactly `true`. */
export function isCreateTaskTreeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.OMNIFOCUS_CREATE_TASK_TREE_ENABLED === "true";
}
