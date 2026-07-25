#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createPhase3rSchemaProbeServer, phase3rProbeStartedEvent } from "./server.js";
import type { Phase3rProbeMode } from "./schemas.js";

function parseMode(arguments_: string[]): Phase3rProbeMode {
  const mode = arguments_[0]?.toUpperCase();
  if (mode === "A" || mode === "B" || mode === "C" || mode === "D") return mode;
  throw new Error("usage: phase3rSchemaProbe <A|B|C|D>");
}

const mode = parseMode(process.argv.slice(2));
const { server } = createPhase3rSchemaProbeServer(mode, event => {
  console.error(JSON.stringify(event));
});
const transport = new StdioServerTransport();

async function shutdown(): Promise<void> {
  console.error(JSON.stringify({ mode, event: "stopped" }));
  await server.close();
}

try {
  await server.connect(transport);
  console.error(JSON.stringify(phase3rProbeStartedEvent(mode)));
} catch {
  console.error(JSON.stringify({ mode, event: "startup_failed" }));
  process.exitCode = 1;
}

process.stdin.on("end", () => void shutdown());
process.stdin.on("close", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
process.on("SIGHUP", () => void shutdown());
process.on("SIGINT", () => void shutdown());
