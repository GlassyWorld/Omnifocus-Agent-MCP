import { createHash, randomUUID } from "crypto";
import { constants } from "fs";
import { chmod, mkdir, open, readFile, rename } from "fs/promises";
import { join } from "path";
import { z } from "zod";
import { ProjectSkeletonLedgerError } from "./createProjectSkeletonErrors.js";

export type SkeletonOperationState =
  | "reserved"
  | "running"
  | "partial"
  | "verified"
  | "failed"
  | "uncertain";
export type SkeletonObjectState = "pending" | "written" | "verified" | "failed" | "uncertain";
export type SkeletonGroupState = "pending" | "candidate_written" | "verified_as_group" | "failed" | "uncertain";

export type SkeletonProjectSlot = {
  state: SkeletonObjectState;
  dispatchStarted: boolean;
  projectId?: string;
};

export type SkeletonStarterSlot = {
  state: SkeletonObjectState;
  dispatchStarted: boolean;
  taskId?: string;
};

export type SkeletonGroupSlot = {
  index: number;
  state: SkeletonGroupState;
  candidateDispatchStarted: boolean;
  candidateVerified: boolean;
  candidateTaskId?: string;
  starter: SkeletonStarterSlot;
};

export type ProjectSkeletonLedgerRecord = {
  keyHash: string;
  payloadHash: string;
  state: SkeletonOperationState;
  project: SkeletonProjectSlot;
  groups: SkeletonGroupSlot[];
  resultCode?: string;
  createdAt: string;
  updatedAt: string;
};

type PersistedSkeletonRecord = {
  version: 1;
  record: ProjectSkeletonLedgerRecord;
  checksum: string;
};

export type ProjectSkeletonLedgerOptions = {
  stateDirectory: string;
  now?: () => Date;
};

const hashSchema = z.string().regex(/^[a-f0-9]{64}$/);
const canonicalIdSchema = z.string().min(1).max(512)
  .refine(value => value.trim() === value);
const starterSlotSchema = z.object({
  state: z.enum(["pending", "written", "verified", "failed", "uncertain"]),
  dispatchStarted: z.boolean(),
  taskId: canonicalIdSchema.optional(),
}).strict();
const groupSlotSchema = z.object({
  index: z.number().int().min(0).max(4),
  state: z.enum(["pending", "candidate_written", "verified_as_group", "failed", "uncertain"]),
  candidateDispatchStarted: z.boolean(),
  candidateVerified: z.boolean(),
  candidateTaskId: canonicalIdSchema.optional(),
  starter: starterSlotSchema,
}).strict();
const recordSchema = z.object({
  keyHash: hashSchema,
  payloadHash: hashSchema,
  state: z.enum(["reserved", "running", "partial", "verified", "failed", "uncertain"]),
  project: z.object({
    state: z.enum(["pending", "written", "verified", "failed", "uncertain"]),
    dispatchStarted: z.boolean(),
    projectId: canonicalIdSchema.optional(),
  }).strict(),
  groups: z.array(groupSlotSchema).min(1).max(5),
  resultCode: z.string().min(1).optional(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
}).strict();

function checksum(record: ProjectSkeletonLedgerRecord): string {
  return createHash("sha256").update(JSON.stringify(record)).digest("hex");
}

export class ProjectSkeletonLedger {
  private readonly recordsDirectory: string;
  private readonly now: () => Date;

  constructor(private readonly options: ProjectSkeletonLedgerOptions) {
    this.recordsDirectory = join(options.stateDirectory, "skeleton-records");
    this.now = options.now ?? (() => new Date());
  }

  async initialize(): Promise<void> {
    await mkdir(this.options.stateDirectory, { recursive: true, mode: 0o700 });
    await chmod(this.options.stateDirectory, 0o700);
    await mkdir(this.recordsDirectory, { recursive: true, mode: 0o700 });
    await chmod(this.recordsDirectory, 0o700);
  }

  async read(keyHash: string): Promise<ProjectSkeletonLedgerRecord | null> {
    this.validateHash(keyHash);
    try {
      const raw = await readFile(this.recordPath(keyHash), "utf8");
      const persisted = JSON.parse(raw) as Partial<PersistedSkeletonRecord>;
      const parsed = recordSchema.safeParse(persisted.record);
      if (
        persisted.version !== 1
        || !parsed.success
        || parsed.data.keyHash !== keyHash
        || persisted.checksum !== checksum(parsed.data)
        || !this.invariantsHold(parsed.data)
      ) {
        throw new ProjectSkeletonLedgerError("Skeleton Ledger integrity validation failed.");
      }
      return structuredClone(parsed.data);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      if (error instanceof ProjectSkeletonLedgerError) throw error;
      throw new ProjectSkeletonLedgerError("Skeleton Ledger could not be read safely.");
    }
  }

  async reserve(
    keyHash: string,
    payloadHash: string,
    groupCount: number,
  ): Promise<ProjectSkeletonLedgerRecord> {
    this.validateHash(keyHash);
    this.validateHash(payloadHash);
    if (!Number.isInteger(groupCount) || groupCount < 1 || groupCount > 5) {
      throw new ProjectSkeletonLedgerError("Invalid fixed Skeleton slot count.");
    }
    const existing = await this.read(keyHash);
    if (existing !== null) return existing;
    const timestamp = this.now().toISOString();
    const record: ProjectSkeletonLedgerRecord = {
      keyHash,
      payloadHash,
      state: "reserved",
      project: { state: "pending", dispatchStarted: false },
      groups: Array.from({ length: groupCount }, (_, index) => ({
        index,
        state: "pending" as const,
        candidateDispatchStarted: false,
        candidateVerified: false,
        starter: { state: "pending" as const, dispatchStarted: false },
      })),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.write(record);
    return structuredClone(record);
  }

  async update(
    keyHash: string,
    updater: (current: ProjectSkeletonLedgerRecord) => ProjectSkeletonLedgerRecord,
  ): Promise<ProjectSkeletonLedgerRecord> {
    const current = await this.read(keyHash);
    if (current === null) throw new ProjectSkeletonLedgerError("Skeleton Ledger record is missing.");
    const next = updater(structuredClone(current));
    if (
      next.keyHash !== current.keyHash
      || next.payloadHash !== current.payloadHash
      || next.createdAt !== current.createdAt
      || next.groups.length !== current.groups.length
      || next.groups.some((slot, index) => slot.index !== current.groups[index]?.index)
    ) {
      throw new ProjectSkeletonLedgerError("Skeleton Ledger immutable identity changed.");
    }
    next.updatedAt = this.now().toISOString();
    const parsed = recordSchema.safeParse(next);
    if (!parsed.success || !this.invariantsHold(parsed.data)) {
      throw new ProjectSkeletonLedgerError("Skeleton Ledger update violates fixed-slot invariants.");
    }
    await this.write(parsed.data);
    return structuredClone(parsed.data);
  }

  private invariantsHold(record: ProjectSkeletonLedgerRecord): boolean {
    if (record.project.state === "pending" && record.project.projectId !== undefined) return false;
    if (["written", "verified"].includes(record.project.state) && record.project.projectId === undefined) return false;
    for (const group of record.groups) {
      if (group.state === "pending" && group.candidateTaskId !== undefined) return false;
      if (["candidate_written", "verified_as_group"].includes(group.state) && group.candidateTaskId === undefined) return false;
      if (group.candidateVerified && group.candidateTaskId === undefined) return false;
      if (group.state === "verified_as_group" && (!group.candidateVerified || group.starter.state !== "verified")) return false;
      if (group.starter.state === "pending" && group.starter.taskId !== undefined) return false;
      if (["written", "verified"].includes(group.starter.state) && group.starter.taskId === undefined) return false;
    }
    if (record.state === "verified") {
      return record.project.state === "verified"
        && record.groups.every(group => group.state === "verified_as_group");
    }
    return true;
  }

  private async write(record: ProjectSkeletonLedgerRecord): Promise<void> {
    await this.initialize();
    const target = this.recordPath(record.keyHash);
    const temporary = `${target}.${randomUUID()}.tmp`;
    const persisted: PersistedSkeletonRecord = { version: 1, record, checksum: checksum(record) };
    const handle = await open(temporary, "wx", 0o600);
    try {
      await handle.writeFile(JSON.stringify(persisted), "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, target);
    await chmod(target, 0o600);
    const directory = await open(this.recordsDirectory, constants.O_RDONLY);
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
  }

  private recordPath(keyHash: string): string {
    return join(this.recordsDirectory, `${keyHash}.json`);
  }

  private validateHash(value: string): void {
    if (!hashSchema.safeParse(value).success) {
      throw new ProjectSkeletonLedgerError("Invalid Skeleton Ledger hash.");
    }
  }
}

export const _testExports = { checksum, recordSchema };
