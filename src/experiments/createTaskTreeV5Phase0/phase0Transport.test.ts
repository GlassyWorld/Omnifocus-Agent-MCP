import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it } from "vitest";
import {
  DeterministicFakePrimitive,
  DeterministicFakeVerifier,
  Phase0SharedLedger,
  Phase0TreeEngine,
  type Phase0PlanNode,
  type PrimitiveOutcome,
} from "./phase0Harness.js";
import {
  makePhase0Success,
  phase0OutputSchema,
  phase0RelationAwareInputSchema,
  phase0WireInputSchema,
} from "./phase0Schemas.js";

const key = "123e4567-e89b-42d3-a456-426614174000";
const input = {
  name: "Root",
  destination: { kind: "inbox" as const },
  idempotencyKey: key,
  tree: {
    rootNodeId: "n0",
    nodes: [{ nodeId: "n1", parentNodeId: "n0", name: "Child" }],
  },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(resolve_ => { resolve = resolve_; });
  return { promise, resolve };
}

class DeferredFakePrimitive extends DeterministicFakePrimitive {
  readonly started = deferred<void>();
  readonly release = deferred<void>();
  private first = true;

  override async create(node: Phase0PlanNode): Promise<PrimitiveOutcome> {
    if (this.first) {
      this.first = false;
      this.started.resolve();
      await this.release.promise;
    }
    return super.create(node);
  }
}

async function createTransportHarness() {
  const ledger = new Phase0SharedLedger();
  const primitive = new DeferredFakePrimitive();
  const engine = new Phase0TreeEngine(ledger, primitive, new DeterministicFakeVerifier());
  const handlerCompleted = deferred<void>();
  let handlerSignalAborted = false;
  const server = new McpServer({ name: "phase0-transport-server", version: "0.0.0" });
  server.registerTool(
    "phase0_create_task_tree_v5",
    {
      inputSchema: phase0WireInputSchema,
      outputSchema: phase0OutputSchema,
    },
    async (raw, extra) => {
      const parsed = phase0RelationAwareInputSchema.parse(raw);
      const plan = {
        nodes: [
          {
            nodeId: parsed.tree!.rootNodeId,
            expectedChildren: parsed.tree!.nodes
              .filter(node => node.parentNodeId === parsed.tree!.rootNodeId)
              .map(node => node.nodeId),
          },
          ...parsed.tree!.nodes.map(node => ({
            nodeId: node.nodeId,
            parentNodeId: node.parentNodeId,
            expectedChildren: parsed.tree!.nodes
              .filter(candidate => candidate.parentNodeId === node.nodeId)
              .map(candidate => candidate.nodeId),
          })),
        ],
      };
      try {
        await engine.execute(parsed.idempotencyKey, plan);
        handlerSignalAborted = extra.signal.aborted;
        const output = makePhase0Success(parsed);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output) }],
          structuredContent: output,
        };
      } finally {
        handlerCompleted.resolve();
      }
    },
  );
  const client = new Client({ name: "phase0-transport-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return {
    client,
    server,
    ledger,
    primitive,
    handlerCompleted,
    signalWasAborted: () => handlerSignalAborted,
  };
}

describe("create_task Tree V5 Phase 0 timeout/disconnect protocol", () => {
  it("records a complete local batch after an SDK request timeout without duplicate dispatch", async () => {
    const harness = await createTransportHarness();
    try {
      const observed = harness.client.callTool(
        { name: "phase0_create_task_tree_v5", arguments: input },
        undefined,
        { timeout: 40 },
      ).then(
        value => ({ status: "fulfilled" as const, value }),
        error => ({ status: "rejected" as const, error }),
      );
      await harness.primitive.started.promise;
      const clientResult = await observed;
      expect(clientResult.status).toBe("rejected");

      harness.primitive.release.resolve();
      await harness.handlerCompleted.promise;
      const record = [...harness.ledger.treeRecords.values()][0];
      expect(record.batchState).toBe("verified");
      expect(record.nodes.every(node => node.taskId !== undefined)).toBe(true);
      expect(harness.primitive.calls).toEqual(["n0", "n1"]);
      expect(harness.signalWasAborted()).toBe(true);
    } finally {
      await harness.client.close().catch(() => undefined);
      await harness.server.close();
    }
  });

  it("keeps the server-side deterministic batch coherent after client disconnect", async () => {
    const harness = await createTransportHarness();
    try {
      const observed = harness.client.callTool({
        name: "phase0_create_task_tree_v5",
        arguments: input,
      }).then(
        value => ({ status: "fulfilled" as const, value }),
        error => ({ status: "rejected" as const, error }),
      );
      await harness.primitive.started.promise;
      await harness.client.close();
      harness.primitive.release.resolve();
      await harness.handlerCompleted.promise;

      const clientResult = await observed;
      expect(clientResult.status).toBe("rejected");
      const record = [...harness.ledger.treeRecords.values()][0];
      expect(record.batchState).toBe("verified");
      expect(record.nodes).toHaveLength(2);
      expect(harness.primitive.calls).toEqual(["n0", "n1"]);
      expect(harness.signalWasAborted()).toBe(true);
    } finally {
      await harness.server.close();
    }
  });
});
