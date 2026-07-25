import { describe, expect, it } from "vitest";
import {
  canonicalizeCreateTaskTreeInput,
  fingerprintCreateTaskTreePlan,
} from "./createTaskTreeCanonicalizer.js";
import { createTaskTreeInputSchema } from "./createTaskTreeSchemas.js";
import {
  mapTreeEvidenceToOrdinalReport,
  mapTreeEvidenceToPublicReport,
} from "./createTaskTreePublicReport.js";
import { buildTreeExecutionPlan } from "./createTaskTreeTopology.js";

const input = createTaskTreeInputSchema.parse({
  name: "Private root",
  destination: { kind: "inbox" },
  idempotencyKey: "123e4567-e89b-42d3-a456-426614174000",
  tree: {
    rootNodeId: "public-root",
    nodes: [{ nodeId: "public-child", parentNodeId: "public-root", name: "Private child" }],
  },
});
const plan = buildTreeExecutionPlan(canonicalizeCreateTaskTreeInput(input));
const evidence = {
  payloadHash: fingerprintCreateTaskTreePlan(plan),
  nodes: [{ ordinal: 0, state: "structure_verified" as const, taskId: "task-0" }],
  notAttemptedOrdinals: [1],
  failedOrdinal: 1,
  failureScope: "node" as const,
};

describe("Tree public evidence mapping boundary", () => {
  it("maps only fingerprint-matched ordinal evidence", () => {
    expect(mapTreeEvidenceToPublicReport({ plan, evidence })).toEqual({
      knownNodes: [{ nodeId: "public-root", state: "structure_verified", taskId: "task-0" }],
      notAttemptedNodeIds: ["public-child"],
      failedNodeId: "public-child",
      failureScope: "node",
    });
    expect(() => mapTreeEvidenceToPublicReport({
      plan,
      evidence: { ...evidence, payloadHash: "wrong" },
    })).toThrow("payload identity is not proven");
  });

  it("keeps expired replay evidence ordinal-only", () => {
    const report = mapTreeEvidenceToOrdinalReport(evidence);
    expect(report).toEqual({
      knownOrdinals: [{ ordinal: 0, state: "structure_verified" }],
      notAttemptedOrdinals: [1],
      failedOrdinal: 1,
      failureScope: "node",
    });
    expect(JSON.stringify(report)).not.toContain("public-root");
    expect(JSON.stringify(report)).not.toContain("task-0");
  });
});
