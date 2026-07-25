import { describe, expect, it } from "vitest";
import {
  canonicalizeCreateTaskInput,
  canonicalizeTaggedCreateTaskInput,
  fingerprintCreateTaskPayload,
  fingerprintTaggedCreateTaskPayload,
} from "./createTaskCanonicalizer.js";
import {
  canonicalizeParentCreateTaskInput,
  fingerprintParentCreateTaskPayload,
} from "./createParentTaskCanonicalizer.js";
import { hashIdempotencyKey } from "./createTaskLedger.js";

const base = {
  name: "Task",
  note: "Note",
  plannedDate: "2026-07-25T08:00:00+08:00",
  destination: { kind: "inbox" as const },
};

describe("create_task V4 compatibility snapshots after shared-lock extraction", () => {
  it("keeps the version 1 idempotency key hash algorithm byte-for-byte stable", () => {
    expect(hashIdempotencyKey("stable-key")).toBe(
      "3fe56b39a93b16e408959a611dfca7559924c0b80ad036375486c49cea848f39",
    );
  });

  it("keeps all current semantic fingerprint namespaces byte-for-byte stable", () => {
    expect(fingerprintCreateTaskPayload(canonicalizeCreateTaskInput(base))).toBe(
      "c7061b2ddff2452aa6bae12b6437aaf9e1ef8f1413ea5b5744fdc55f49c75458",
    );
    expect(fingerprintTaggedCreateTaskPayload(canonicalizeTaggedCreateTaskInput({
      ...base,
      tagIds: ["tag-b", "tag-a"],
    }))).toBe(
      "d7f5148b2ff8aecc02202e2811c7e4c22d972344e719e13a171df4918909157e",
    );
    const parent = {
      ...base,
      destination: { kind: "parentTask" as const, parentTaskId: "parent-1" },
      tagIds: [] as string[],
    };
    expect(fingerprintParentCreateTaskPayload(canonicalizeParentCreateTaskInput(parent))).toBe(
      "a1b2788504c7b680145dd4868e86a14cb653f6eb533f83e57de2802617d3967a",
    );
    expect(fingerprintParentCreateTaskPayload(canonicalizeParentCreateTaskInput({
      ...parent,
      tagIds: ["tag-b", "tag-a"],
    }))).toBe(
      "1866d00c48feaafd7fb12476cf7e67fa49489f7efe39534f06ca7339f54ae13f",
    );
  });
});
