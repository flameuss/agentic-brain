#!/usr/bin/env node
import fs from "node:fs";
import { createRequire } from "node:module";
import readline from "node:readline";
import { handleIndex } from "./lib/lint.mjs";
import { handleRead } from "./lib/reader.mjs";
import { handleSearch } from "./lib/search.mjs";
import { handleWrite } from "./lib/writer.mjs";

const { resolveVault } = createRequire(import.meta.url)("./lib/resolve-vault.cjs");
const RESOLVED = resolveVault({ cliArg: process.argv[2] });
const VAULT_ROOT = RESOLVED.vault;

const SUPPORTED_VERSIONS = new Set([
  "2024-11-05",
  "2025-03-26",
  "2025-06-18",
  "2025-11-25",
]);

const INSTRUCTIONS =
  "3-layer vault workflow: L0 brain_index (_INDEX.md/lint), L1 brain_read(bootstrap_project), L2 brain_search (BM25/tag) + brain_read (outline/section/lines/[[wikilinks]]). Persist via brain_write (expected_hash/touch_updated). Never store secrets.";

const READ_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const WRITE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

const TOOLS = [
  {
    name: "brain_index",
    description: "L0: read _INDEX.md, list subpath, or lint vault.",
    annotations: READ_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        subpath: { type: "string", description: "Folder scope." },
        mode: {
          type: "string",
          enum: ["index", "lint"],
          description: "'index' (default) or 'lint'.",
        },
      },
    },
  },
  {
    name: "brain_read",
    description: "Read note/[[wikilink]], outline, section, lines, or L1 bootstrap.",
    annotations: READ_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        path: { type: "string", description: "Vault path or [[wikilink]]." },
        bootstrap_project: { type: "string", description: "Slug for L1 (MOC+Active)." },
        outline: { type: "boolean", description: "Headings only." },
        section: { type: "string", description: "Heading to extract." },
        start_line: { type: "integer", description: "1-based start line." },
        end_line: { type: "integer", description: "1-based end line." },
        max_chars: { type: "integer", description: "Char cap (def 12000)." },
        with_links: { type: "boolean", description: "Add outgoing/backlinks." },
      },
    },
  },
  {
    name: "brain_search",
    description: "BM25/regex search or tag lookup across vault.",
    annotations: READ_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", description: "Terms/regex (optional w/ tag)." },
        tag: { type: "string", description: "Frontmatter tag." },
        subpath: { type: "string", description: "Folder scope." },
        include_archive: { type: "boolean", description: "Include 03-Archive." },
        max_matches: { type: "integer", description: "Max lines (1-100, def 30)." },
        max_per_file: { type: "integer", description: "Per file (1-10, def 3)." },
      },
    },
  },
  {
    name: "brain_write",
    description: "Atomic overwrite/append/patch note. Blocks secrets.",
    annotations: WRITE_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        path: { type: "string", description: "Vault path." },
        content: { type: "string", description: "Content or replacement." },
        mode: {
          type: "string",
          enum: ["overwrite", "append", "patch"],
          description: "Write mode (def overwrite).",
        },
        target: { type: "string", description: "Unique text (patch)." },
        expected_hash: { type: "string", description: "8-char hash guard." },
        touch_updated: { type: "boolean", description: "Update frontmatter date." },
      },
      required: ["path", "content"],
    },
  },
];

function handleTool(name, args = {}) {
  if (!fs.existsSync(VAULT_ROOT)) {
    throw new Error(`Vault root not accessible: ${VAULT_ROOT}`);
  }

  switch (name) {
    case "brain_index":
      return handleIndex(VAULT_ROOT, args, { repoOverrides: RESOLVED.config.repos });
    case "brain_read":
      return handleRead(VAULT_ROOT, args);
    case "brain_search":
      return handleSearch(VAULT_ROOT, args);
    case "brain_write":
      return handleWrite(VAULT_ROOT, args);
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let req;
  try {
    req = JSON.parse(trimmed);
  } catch (err) {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: String(err) } });
    return;
  }

  if (!req || typeof req !== "object" || Array.isArray(req)) {
    send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } });
    return;
  }

  const hasId = Object.prototype.hasOwnProperty.call(req, "id") && req.id !== undefined;
  const { id, method, params } = req;

  if (!hasId) return; // Ignore notifications (e.g. notifications/initialized, notifications/roots/list_changed)

  try {
    if (method === "initialize") {
      const clientVer = params?.protocolVersion;
      const protocolVersion = SUPPORTED_VERSIONS.has(clientVer) ? clientVer : "2025-03-26";
      send({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "agentic-brain", version: "2.5.0" },
          instructions: INSTRUCTIONS,
        },
      });
    } else if (method === "ping") {
      send({ jsonrpc: "2.0", id, result: {} });
    } else if (method === "tools/list") {
      send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    } else if (method === "tools/call") {
      try {
        const toolArgs =
          params?.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
            ? params.arguments
            : {};
        const text = handleTool(params?.name, toolArgs);
        send({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text }] },
        });
      } catch (toolErr) {
        send({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: `Error: ${toolErr?.message || String(toolErr)}` }],
            isError: true,
          },
        });
      }
    } else {
      send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    send({ jsonrpc: "2.0", id, error: { code: -32603, message: String(err) } });
  }
});
