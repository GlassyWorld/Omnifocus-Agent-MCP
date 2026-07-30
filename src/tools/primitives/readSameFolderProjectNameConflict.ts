import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { SafeJxaExecutor } from "../../utils/safeJxaExecutor.js";
import type { JxaJsonExecutor } from "./createInboxTask.js";
import type { ProjectNameConflictReadInput } from "../../domain/folder/sameFolderProjectNameConflict.js";

export async function readSameFolderProjectNameConflictRaw(
  input: ProjectNameConflictReadInput,
  executor: JxaJsonExecutor = new SafeJxaExecutor(),
): Promise<unknown> {
  return executor.execute(resolveScriptPath(), input);
}

function resolveScriptPath(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "..", "utils", "omnifocusScripts", "readSameFolderProjectNameConflict.js");
}

export const _testExports = { resolveScriptPath };
