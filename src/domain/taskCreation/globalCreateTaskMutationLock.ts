import { chmod, mkdir, open, readFile, stat, unlink } from "fs/promises";
import { join } from "path";
import { AsyncLocalStorage } from "node:async_hooks";
import { CreateTaskOperationError } from "./createTaskErrors.js";

interface HeldMutationLockContext {
  stateDirectory: string;
  active: boolean;
}

const heldMutationLock = new AsyncLocalStorage<HeldMutationLockContext>();

export interface GlobalCreateTaskMutationLockOptions {
  stateDirectory: string;
  lockTimeoutMs?: number;
  staleLockMs?: number;
  pollIntervalMs?: number;
  now?: () => Date;
}

function writeDisabled(message: string): never {
  throw new CreateTaskOperationError({
    code: "write_disabled",
    message,
    mayHaveWritten: false,
    retrySafe: false,
  });
}

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

/**
 * The one filesystem lock shared by V4 records and V5 tree-records.
 * Its path, permissions, timeout, stale recovery and errors are extracted
 * unchanged from the V4 CreateTaskLedger.
 */
export class GlobalCreateTaskMutationLock {
  private readonly lockPath: string;
  private readonly lockTimeoutMs: number;
  private readonly staleLockMs: number;
  private readonly pollIntervalMs: number;
  private readonly now: () => Date;

  constructor(private readonly options: GlobalCreateTaskMutationLockOptions) {
    this.lockPath = join(options.stateDirectory, "mutation.lock");
    this.lockTimeoutMs = options.lockTimeoutMs ?? 2_000;
    this.staleLockMs = options.staleLockMs ?? 30_000;
    this.pollIntervalMs = options.pollIntervalMs ?? 25;
    this.now = options.now ?? (() => new Date());
  }

  async initialize(): Promise<void> {
    await mkdir(this.options.stateDirectory, { recursive: true, mode: 0o700 });
    await chmod(this.options.stateDirectory, 0o700);
  }

  async withLock<T>(operation: () => Promise<T>): Promise<T> {
    await this.initialize();
    const lockHandle = await this.acquire();
    const context: HeldMutationLockContext = {
      stateDirectory: this.options.stateDirectory,
      active: true,
    };
    try {
      return await heldMutationLock.run(context, operation);
    } finally {
      context.active = false;
      await lockHandle.close().catch(() => undefined);
      await unlink(this.lockPath).catch(() => undefined);
    }
  }

  assertHeld(): void {
    const context = heldMutationLock.getStore();
    if (context?.stateDirectory !== this.options.stateDirectory || !context.active) {
      throw new CreateTaskOperationError({
        code: "ledger_invariant_failed",
        message: "The create_task namespace claim requires the shared mutation lock.",
        mayHaveWritten: true,
        retrySafe: false,
        reason: "mutation_lock_not_held",
      });
    }
  }

  private async acquire() {
    const deadline = Date.now() + this.lockTimeoutMs;
    while (true) {
      try {
        const handle = await open(this.lockPath, "wx", 0o600);
        await handle.writeFile(
          JSON.stringify({ pid: process.pid, createdAt: this.now().toISOString() }),
          "utf8",
        );
        await handle.sync();
        return handle;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
          writeDisabled("The create_task global mutation lock could not be acquired.");
        }
        await this.recoverStaleLock();
        if (Date.now() >= deadline) {
          throw new CreateTaskOperationError({
            code: "duplicate_request",
            message: "Another create_task mutation is currently in progress.",
            mayHaveWritten: false,
            retrySafe: false,
            reason: "in_progress",
          });
        }
        await delay(this.pollIntervalMs);
      }
    }
  }

  private async recoverStaleLock(): Promise<void> {
    try {
      const lockStat = await stat(this.lockPath);
      if (Date.now() - lockStat.mtimeMs < this.staleLockMs) return;
      const raw = await readFile(this.lockPath, "utf8");
      const parsed = JSON.parse(raw) as { pid?: unknown };
      if (typeof parsed.pid !== "number" || this.processExists(parsed.pid)) return;
      await unlink(this.lockPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return;
    }
  }

  private processExists(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "EPERM";
    }
  }
}
