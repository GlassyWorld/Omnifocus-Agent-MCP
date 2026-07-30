import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { SafeJxaExecutor } from "../../utils/safeJxaExecutor.js";
import type { JxaJsonExecutor } from "./createInboxTask.js";

export async function readFolderFactsRaw(
  folderId: string,
  executor: JxaJsonExecutor = new SafeJxaExecutor(),
): Promise<unknown> {
  return executor.execute(resolveFolderFactsScriptPath(), { folderId });
}

function resolveFolderFactsScriptPath(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "..", "utils", "omnifocusScripts", "readFolderFacts.js");
}

export const _testExports = { resolveFolderFactsScriptPath };
