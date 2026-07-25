import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as net from "node:net";
import { describe, expect, it, vi } from "vitest";
import { ALL_TOOL_NAMES, PERSONAL_PRODUCTION_TOOL_NAMES } from "../../serverRegistration.js";
import { createPhase3rSchemaProbeServer } from "./server.js";

const runtimeFiles = ["cli.ts", "hashes.ts", "normalize.ts", "schemas.ts", "server.ts"];
const allowedExternalImports = [
  "@modelcontextprotocol/sdk/",
  "zod",
  "node:crypto",
];
const forbiddenRuntimeText = [
  /serverRegistration/,
  /serverInstructions/,
  /domain\/taskCreation/,
  /TreeService/,
  /createTaskService/,
  /Ledger/,
  /mutationLock/,
  /omnifocusScripts/,
  /node:child_process/,
  /node:(?:fs|net|http|https|tls|dgram|dns)/,
  /process\.env/,
  /\b(?:fetch|WebSocket)\s*\(/,
  /\b(?:osascript|AppleScript|JXA|Keychain)\b/,
  /\baudit\b/i,
  /\bhomedir\b/,
  /(?:tree-records|mutation\.lock|records\/)/,
  /(?:Application\s*\(\s*["']OmniFocus|com\.omnigroup)/,
  /Application Support/,
  /import\s*\(/,
];

function importSpecifiers(source: string): string[] {
  const matches = source.matchAll(
    /\b(?:import|export)\s+(?:type\s+)?(?:[^"'()]*?\s+from\s+)?["']([^"']+)["']/g,
  );
  return [...matches].map(match => match[1]);
}

describe("Phase 3R Schema Probe isolation", () => {
  it("limits every runtime source import to SDK, Zod, Node crypto, or its own directory", () => {
    for (const file of runtimeFiles) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      for (const specifier of importSpecifiers(source)) {
        const allowed = specifier.startsWith("./")
          || allowedExternalImports.some(prefix => specifier === prefix || specifier.startsWith(prefix));
        expect(allowed, `${file} imports forbidden dependency ${specifier}`).toBe(true);
      }
      for (const forbidden of forbiddenRuntimeText) {
        expect(source, `${file} contains forbidden runtime reachability ${forbidden}`).not.toMatch(forbidden);
      }
    }
  });

  it.each(["A", "B", "C", "D"] as const)(
    "loads only the isolated Probe application modules at runtime in mode %s",
    mode => {
      const directory = mkdtempSync(join(tmpdir(), `phase3r-probe-${mode.toLowerCase()}-`));
      const before = readdirSync(directory);
      const entry = new URL(`../../../dist/experiments/phase3rSchemaProbe/cli.js`, import.meta.url);
      const loader = new URL("test-support/phase3rImportLoader.mjs", import.meta.url);
      const result = spawnSync(
        process.execPath,
        ["--no-warnings", `--experimental-loader=${loader.href}`, entry.pathname, mode],
        {
          cwd: directory,
          input: "",
          encoding: "utf8",
          timeout: 10_000,
          env: { NODE_NO_WARNINGS: "1" },
        },
      );
      expect(result.status).toBe(0);
      expect(result.stdout).toBe("");
      const loaded = result.stderr
        .split("\n")
        .filter(line => line.startsWith("[phase3r-loaded-module]"))
        .map(line => line.replace("[phase3r-loaded-module]", ""));
      expect(loaded.length).toBeGreaterThan(0);
      expect(new Set(loaded)).toEqual(new Set([
        entry.href,
        new URL("../../../dist/experiments/phase3rSchemaProbe/hashes.js", import.meta.url).href,
        new URL("../../../dist/experiments/phase3rSchemaProbe/schemas.js", import.meta.url).href,
        new URL("../../../dist/experiments/phase3rSchemaProbe/server.js", import.meta.url).href,
      ]));
      expect(result.stderr).toContain(`\"mode\":\"${mode}\",\"event\":\"started\"`);
      expect(result.stderr).toContain("toolsListSha256");
      expect(readdirSync(directory)).toEqual(before);
      rmdirSync(directory);
    },
  );

  it("performs no network operation during an in-memory list/call roundtrip", async () => {
    const socketConnect = vi.spyOn(net.Socket.prototype, "connect");
    const originalFetch = globalThis.fetch;
    const fetchSpy = vi.fn(() => {
      throw new Error("network disabled in isolation test");
    });
    globalThis.fetch = fetchSpy as typeof fetch;

    const { server, definition } = createPhase3rSchemaProbeServer("D");
    const client = new Client({ name: "phase3r-isolation-client", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      await client.listTools();
      const result = await client.callTool({
        name: definition.toolName,
        arguments: {
          name: "Root",
          destination: { kind: "inbox" },
          idempotencyKey: "123e4567-e89b-42d3-a456-426614174000",
          tree: {
            rootNodeId: "root",
            nodes: [{ nodeId: "child", parentNodeId: "root", name: "Child" }],
          },
        },
      });
      expect(result.isError).not.toBe(true);
      expect(socketConnect).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
      socketConnect.mockRestore();
      await client.close();
      await server.close();
    }
  });

  it("does not alter or join the production Tool registry", () => {
    expect(ALL_TOOL_NAMES).not.toContain("phase3r_create_task_tree_schema_probe");
    expect(PERSONAL_PRODUCTION_TOOL_NAMES.slice().sort()).toEqual([
      "create_task",
      "get_completed_since",
      "get_lean_snapshot",
      "get_project",
      "get_task",
      "search_tags",
    ]);
  });
});
