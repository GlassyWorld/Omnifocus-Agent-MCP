import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import { ProjectSkeletonLedger, _testExports } from "./createProjectSkeletonLedger.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "skeleton-ledger-test-"));
  roots.push(root);
  const ledger = new ProjectSkeletonLedger({ stateDirectory: root, now: () => new Date("2026-07-29T00:00:00Z") });
  return { root, ledger };
}

describe("dedicated fixed-slot Skeleton Ledger", () => {
  it("reserves one operation with Project, Group candidate, and starter slots", async () => {
    const { root, ledger } = await fixture();
    const record = await ledger.reserve("a".repeat(64), "b".repeat(64), 1);
    expect(record).toMatchObject({
      state: "reserved",
      project: { state: "pending", dispatchStarted: false },
      groups: [{ index: 0, state: "pending", candidateDispatchStarted: false,
        candidateVerified: false, starter: { state: "pending", dispatchStarted: false } }],
    });
    const recordPath = join(root, "skeleton-records", `${"a".repeat(64)}.json`);
    expect((await stat(recordPath)).mode & 0o777).toBe(0o600);
    expect(await ledger.read("a".repeat(64))).toEqual(record);
  });

  it("persists canonical IDs needed for recovery and enforces verified Group ordering", async () => {
    const { ledger } = await fixture();
    const key = "a".repeat(64);
    await ledger.reserve(key, "b".repeat(64), 1);
    await expect(ledger.update(key, current => {
      current.groups[0]!.state = "verified_as_group";
      return current;
    })).rejects.toThrow("fixed-slot invariants");

    const updated = await ledger.update(key, current => {
      current.project = { state: "verified", dispatchStarted: true, projectId: "project-1" };
      current.groups[0] = {
        index: 0,
        state: "verified_as_group",
        candidateDispatchStarted: true,
        candidateVerified: true,
        candidateTaskId: "group-1",
        starter: { state: "verified", dispatchStarted: true, taskId: "starter-1" },
      };
      current.state = "verified";
      return current;
    });
    expect(updated.project.projectId).toBe("project-1");
    expect(updated.groups[0]?.candidateTaskId).toBe("group-1");
    expect(updated.groups[0]?.starter.taskId).toBe("starter-1");
  });

  it("preserves independent fixed slots when the second Group is only partial", async () => {
    const { ledger } = await fixture();
    const key = "c".repeat(64);
    await ledger.reserve(key, "d".repeat(64), 2);
    const updated = await ledger.update(key, current => {
      current.project = { state: "verified", dispatchStarted: true, projectId: "project-1" };
      current.groups[0] = {
        index: 0,
        state: "verified_as_group",
        candidateDispatchStarted: true,
        candidateVerified: true,
        candidateTaskId: "group-1",
        starter: { state: "verified", dispatchStarted: true, taskId: "starter-1" },
      };
      current.groups[1] = {
        index: 1,
        state: "candidate_written",
        candidateDispatchStarted: true,
        candidateVerified: true,
        candidateTaskId: "group-2",
        starter: { state: "failed", dispatchStarted: false },
      };
      current.state = "partial";
      return current;
    });
    expect(updated.groups).toMatchObject([
      { index: 0, state: "verified_as_group", candidateTaskId: "group-1", starter: { taskId: "starter-1" } },
      { index: 1, state: "candidate_written", candidateTaskId: "group-2", starter: { state: "failed" } },
    ]);
  });

  it("reserves exactly five ordered slots at the final capacity", async () => {
    const { ledger } = await fixture();
    const record = await ledger.reserve("e".repeat(64), "f".repeat(64), 5);
    expect(record.groups).toHaveLength(5);
    expect(record.groups.map(group => ({
      index: group.index,
      state: group.state,
      starterState: group.starter.state,
    }))).toEqual(Array.from({ length: 5 }, (_, index) => ({
      index,
      state: "pending",
      starterState: "pending",
    })));
  });

  it("fails closed for checksum tampering", async () => {
    const { root, ledger } = await fixture();
    const key = "a".repeat(64);
    await ledger.reserve(key, "b".repeat(64), 1);
    const path = join(root, "skeleton-records", `${key}.json`);
    const raw = JSON.parse(await readFile(path, "utf8")) as { record: { state: string } };
    raw.record.state = "verified";
    await chmod(path, 0o600);
    await writeFile(path, JSON.stringify(raw), { mode: 0o600 });
    await expect(ledger.read(key)).rejects.toThrow("integrity validation");
  });

  it("rejects invalid hashes and immutable identity changes", async () => {
    const { ledger } = await fixture();
    await expect(ledger.reserve("bad", "b".repeat(64), 1)).rejects.toThrow("Invalid Skeleton Ledger hash");
    const key = "a".repeat(64);
    await ledger.reserve(key, "b".repeat(64), 1);
    await expect(ledger.update(key, current => ({ ...current, payloadHash: "c".repeat(64) })))
      .rejects.toThrow("immutable identity");
    expect(_testExports.recordSchema.safeParse({}).success).toBe(false);
  });
});
