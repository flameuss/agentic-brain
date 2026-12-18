#!/usr/bin/env node
// Thin launcher: locates the agentic-brain MCP server and runs it (stdio).
// Order: $AGENTIC_BRAIN_SERVER -> repo checkout (../../../src/server.mjs) -> npm package `agent-brain-mcp`.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const candidates = [
  process.env.AGENTIC_BRAIN_SERVER,
  path.resolve(here, "..", "..", "..", "src", "server.mjs"),
];
try {
  candidates.push(createRequire(import.meta.url).resolve("agent-brain-mcp/src/server.mjs"));
} catch {
  // package not installed locally
}
const server = candidates.find((c) => c && fs.existsSync(c));
if (!server) {
  console.error("agentic-brain: server not found. Set AGENTIC_BRAIN_SERVER to the path of src/server.mjs.");
  process.exit(1);
}
await import(pathToFileURL(server).href);
