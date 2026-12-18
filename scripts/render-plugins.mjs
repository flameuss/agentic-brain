#!/usr/bin/env node
// Renders and verifies all native plugin bundles (Claude Code, Codex, Antigravity)
// plus marketplace catalogs from a single source of truth. Zero dependencies.
//   node scripts/render-plugins.mjs          # write / sync all plugin files
//   node scripts/render-plugins.mjs --check  # exit 1 if any plugin file drifted
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, "..");
const REPO_URL = "https://github.com/flameuss/agentic-brain";
const REPO_GIT_URL = `${REPO_URL}.git`;

function readPkg(root) {
  return JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
}

function readNorm(file) {
  return fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
}

function launcherSource() {
  return `#!/usr/bin/env node
// Thin launcher: locates the agentic-brain MCP server and runs it (stdio).
// Order: $AGENTIC_BRAIN_SERVER -> repo checkout (../../../src/server.mjs) -> npm package \`agent-brain-mcp\`.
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
`;
}

function buildFiles(root = REPO_ROOT) {
  const pkg = readPkg(root);
  const version = pkg.version;
  const ref = "main";
  const tHooks = (name) => readNorm(path.join(root, "templates", "hooks", name));
  const launcher = launcherSource();

  const files = new Map();
  const put = (rel, content) => files.set(rel.replace(/\\/g, "/"), content.replace(/\r\n/g, "\n"));
  const putJson = (rel, obj) => put(rel, JSON.stringify(obj, null, 2) + "\n");

  // --- Marketplace catalogs ---
  putJson(".claude-plugin/marketplace.json", {
    name: "agentic-brain",
    owner: { name: "flameuss", url: "https://github.com/flameuss" },
    description: "Zero-dependency MCP server & Obsidian Markdown Second Brain plugins for coding agents.",
    plugins: [
      {
        name: "agentic-brain",
        description: "3-layer Markdown Second Brain (4 MCP tools, ~667 tokens) with SessionStart, read-guard, and PreCompact hooks.",
        version,
        source: {
          source: "git-subdir",
          url: REPO_GIT_URL,
          path: "plugins/claude-code",
          ref,
        },
      },
    ],
  });

  putJson(".agents/plugins/marketplace.json", {
    name: "agentic-brain",
    interface: { displayName: "Agentic-Brain" },
    plugins: [
      {
        name: "agentic-brain",
        source: {
          source: "git-subdir",
          url: REPO_GIT_URL,
          path: "plugins/codex",
          ref,
        },
        policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
        category: "Productivity",
      },
    ],
  });

  // --- 1. Claude Code plugin ---
  putJson("plugins/claude-code/.claude-plugin/plugin.json", {
    name: "agentic-brain",
    version,
    description: "Zero-dependency 3-layer Markdown Second Brain MCP server (4 tools, ~667 tokens) with SessionStart, Read guard and PreCompact hooks.",
    author: { name: "flameuss", url: "https://github.com/flameuss" },
    homepage: REPO_URL,
    repository: REPO_URL,
    license: "MIT",
  });

  putJson("plugins/claude-code/.mcp.json", {
    mcpServers: {
      "agentic-brain": {
        command: "node",
        args: ["${CLAUDE_PLUGIN_ROOT}/bin/server.mjs"],
      },
    },
  });

  putJson("plugins/claude-code/hooks/hooks.json", {
    hooks: {
      SessionStart: [
        {
          hooks: [
            { type: "command", command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/agentic-brain-session-start.cjs"', timeout: 3 },
          ],
        },
      ],
      PreToolUse: [
        {
          matcher: "Read",
          hooks: [
            { type: "command", command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/claude-read-guard.cjs"', timeout: 5 },
          ],
        },
      ],
      PreCompact: [
        {
          hooks: [
            { type: "command", command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/agentic-brain-precompact.js"', timeout: 3 },
          ],
        },
      ],
    },
  });

  put("plugins/claude-code/bin/server.mjs", launcher);
  put("plugins/claude-code/hooks/agentic-brain-session-start.cjs", tHooks("agentic-brain-session-start.cjs"));
  put("plugins/claude-code/hooks/claude-read-guard.cjs", tHooks("claude-read-guard.cjs"));
  put("plugins/claude-code/hooks/agentic-brain-precompact.js", tHooks("agentic-brain-precompact.js"));

  put(
    "plugins/claude-code/skills/agentic-brain/SKILL.md",
    `---
name: agentic-brain
description: 3-layer Obsidian/Markdown Second Brain workflow (L0 index/lint, L1 bootstrap_project, L2 search/outline/section, guarded brain_write).
---

# Agentic-Brain (Plugin)

- **Workflow:** L0 \`brain_index\` (\`_INDEX.md\` / \`mode="lint"\`) -> L1 \`brain_read(bootstrap_project="<slug>")\` -> L2 \`brain_search\` + \`brain_read(outline/section/lines/[[wikilinks]])\` -> \`brain_write\` (\`expected_hash\`, \`touch_updated\`, zero secrets).
- **Tool namespacing:** When loaded as a Claude Code plugin, tools are exposed under \`mcp__plugin_agentic-brain_agentic-brain__brain_*\` instead of \`mcp__agentic-brain__brain_*\`. Use whichever prefix is present in this session.
- **No double wiring:** Do not enable this plugin at the same time as a manual \`agentic-brain\` entry in \`~/.claude.json\` or manual hooks in \`~/.claude/settings.json\`. Run \`node scripts/setup.mjs doctor\` to verify.
- **No local folders / no secrets:** Never create \`agentic-brain/\` inside project repos and never store tokens, passwords, or keys in the vault.
`
  );

  put(
    "plugins/claude-code/README.md",
    `# Agentic-Brain — Claude Code Plugin

Thin Claude Code plugin bundling the **Agentic-Brain** MCP server (4 tools, ~667 tokens), \`SessionStart\` (conditional), \`PreToolUse\` read-guard (>15 KB), \`PreCompact\` reminder, and a compact skill.

## Configure the vault (no hardcoded paths)

\`\`\`bash
node scripts/setup.mjs setup --vault "/path/to/Agentic-Brain" --apply
\`\`\`

Or set \`AGENTIC_BRAIN_VAULT\` in your environment. Precedence: \`AGENTIC_BRAIN_VAULT\` > CLI arg > \`config.json\` (\`%APPDATA%\\agentic-brain\\config.json\` on Windows; \`$XDG_CONFIG_HOME\` / \`~/.config/agentic-brain/config.json\` on Linux/macOS) > \`~/Agentic-Brain\`.

## Install

\`\`\`bash
# Via marketplace
claude plugin marketplace add flameuss/agentic-brain
claude plugin install agentic-brain@agentic-brain

# Or directly from a local clone
claude --plugin-dir /path/to/agentic-brain/plugins/claude-code
\`\`\`

> **Note when copied to Claude's plugin cache:** \`bin/server.mjs\` locates \`src/server.mjs\` via \`AGENTIC_BRAIN_SERVER\` (set it if Claude copies the plugin outside the repo), then \`../../../src/server.mjs\`, then an installed \`agent-brain-mcp\` package.

## Tool namespacing & double wiring

- Claude Code namespaces plugin MCP tools as \`mcp__plugin_agentic-brain_agentic-brain__brain_*\` (unlike manual \`~/.claude.json\` installs, which expose \`mcp__agentic-brain__brain_*\`). Update any custom agent allowlists if you migrate.
- **Avoid double wiring:** remove any manual \`agentic-brain\` entry from \`~/.claude.json\` and duplicate hooks from \`~/.claude/settings.json\` before enabling the plugin. Run \`node scripts/setup.mjs doctor\` to detect duplicates.
`
  );

  // --- 2. OpenAI Codex plugin ---
  putJson("plugins/codex/.codex-plugin/plugin.json", {
    name: "agentic-brain",
    version,
    description: "Zero-dependency 3-layer Markdown Second Brain MCP server (4 tools, ~667 tokens) with SessionStart and PreCompact hooks.",
    author: { name: "flameuss", url: "https://github.com/flameuss" },
    homepage: REPO_URL,
    repository: REPO_URL,
    license: "MIT",
    mcpServers: "./mcp.json",
  });

  putJson("plugins/codex/mcp.json", {
    mcpServers: {
      "agentic-brain": {
        type: "stdio",
        command: "node",
        args: ["${PLUGIN_ROOT}/bin/server.mjs"],
      },
    },
  });

  putJson("plugins/codex/hooks/hooks.json", {
    hooks: {
      SessionStart: [
        {
          hooks: [
            {
              type: "command",
              command: 'node "${PLUGIN_ROOT}/hooks/agentic-brain-session-start.cjs"',
              commandWindows: 'node "${PLUGIN_ROOT}\\hooks\\agentic-brain-session-start.cjs"',
              timeout: 3,
            },
          ],
        },
      ],
      PreCompact: [
        {
          hooks: [
            {
              type: "command",
              command: 'node "${PLUGIN_ROOT}/hooks/agentic-brain-precompact.js"',
              commandWindows: 'node "${PLUGIN_ROOT}\\hooks\\agentic-brain-precompact.js"',
              timeout: 3,
            },
          ],
        },
      ],
    },
  });

  put("plugins/codex/bin/server.mjs", launcher);
  put("plugins/codex/hooks/agentic-brain-session-start.cjs", tHooks("agentic-brain-session-start.cjs"));
  put("plugins/codex/hooks/agentic-brain-precompact.js", tHooks("agentic-brain-precompact.js"));

  put(
    "plugins/codex/skills/agentic-brain/SKILL.md",
    `---
name: agentic-brain
description: 3-layer Obsidian/Markdown Second Brain workflow for Codex (L0 index/lint, L1 bootstrap_project, L2 search/outline/section, guarded brain_write).
---

# Agentic-Brain (Codex Plugin)

- **Workflow:** L0 \`brain_index\` (\`_INDEX.md\` / \`mode="lint"\`) -> L1 \`brain_read(bootstrap_project="<slug>")\` -> L2 \`brain_search\` + \`brain_read(outline/section/lines/[[wikilinks]])\` -> \`brain_write\` (\`expected_hash\`, \`touch_updated\`, zero secrets).
- **No double wiring:** Do not enable this plugin alongside a duplicate \`[mcp_servers.agentic-brain]\` entry in \`~/.codex/config.toml\`. Run \`node scripts/setup.mjs doctor\` to verify.
- **No local folders / no secrets:** Never create \`agentic-brain/\` inside project repos and never store tokens, passwords, or keys in the vault.
`
  );

  put(
    "plugins/codex/README.md",
    `# Agentic-Brain — OpenAI Codex Plugin

Thin Codex plugin bundling the **Agentic-Brain** MCP server (4 tools, ~667 tokens), conditional \`SessionStart\` hook, \`PreCompact\` reminder, and skill.

## Configure the vault (no hardcoded paths)

\`\`\`bash
node scripts/setup.mjs setup --vault "/path/to/Agentic-Brain" --apply
\`\`\`

## Install

\`\`\`bash
codex plugin marketplace add flameuss/agentic-brain
codex plugin add agentic-brain@agentic-brain
# Then trust hooks inside Codex with /hooks
\`\`\`

> **Note:** Set \`AGENTIC_BRAIN_SERVER\` to the path of \`src/server.mjs\` if Codex stages the plugin outside the repository checkout. Remove any duplicate \`[mcp_servers.agentic-brain]\` entry from \`~/.codex/config.toml\` to avoid double wiring.
`
  );

  // --- 3. Antigravity plugin (native format: plugin.json, mcp_config.json, hooks.json at plugin root) ---
  putJson("plugins/antigravity/plugin.json", {
    name: "agentic-brain",
    author: { name: "flameuss", url: "https://github.com/flameuss" },
    homepage: REPO_URL,
    repository: REPO_URL,
  });

  putJson("plugins/antigravity/mcp_config.json", {
    mcpServers: {
      "agentic-brain": {
        command: "node",
        args: ["./bin/server.mjs"],
      },
    },
  });

  putJson("plugins/antigravity/hooks.json", {
    "agentic-brain-session-start": {
      SessionStart: [
        {
          type: "command",
          command: "node ./hooks/antigravity-session-start.cjs",
          timeout: 5,
        },
      ],
    },
    "agentic-brain-token-guard": {
      PreToolUse: [
        {
          matcher: "read_file|view_file",
          hooks: [
            {
              type: "command",
              command: "node ./hooks/antigravity-read-guard.cjs",
              timeout: 5,
            },
          ],
        },
      ],
    },
  });

  put("plugins/antigravity/bin/server.mjs", launcher);
  put("plugins/antigravity/hooks/antigravity-session-start.cjs", tHooks("antigravity-session-start.cjs"));
  put("plugins/antigravity/hooks/antigravity-read-guard.cjs", tHooks("antigravity-read-guard.cjs"));

  put(
    "plugins/antigravity/rules/AGENTS.md",
    `# Agentic-Brain (Plugin Rule)

- Follow the 3-layer vault protocol: L0 \`brain_index\`, L1 \`brain_read(bootstrap_project="<slug>")\`, L2 \`brain_search\` + \`brain_read(outline/section/lines/[[wikilinks]])\`, and persist via \`brain_write\` (\`expected_hash\`, \`touch_updated\`).
- Never use unbounded \`read_file\` on vault notes > 15 KB (enforced by \`agentic-brain-token-guard\`).
- Never store secrets in the vault and never create local \`agentic-brain/\` directories inside project repos.
`
  );

  put(
    "plugins/antigravity/skills/agentic-brain/SKILL.md",
    `---
name: agentic-brain
description: 3-layer Obsidian/Markdown Second Brain workflow for Antigravity (L0 index/lint, L1 bootstrap_project, L2 search/outline/section, guarded brain_write).
---

# Agentic-Brain (Antigravity Plugin)

- **Workflow:** L0 \`brain_index\` (\`_INDEX.md\` / \`mode="lint"\`) -> L1 \`brain_read(bootstrap_project="<slug>")\` -> L2 \`brain_search\` + \`brain_read(outline/section/lines/[[wikilinks]])\` -> \`brain_write\` (\`expected_hash\`, \`touch_updated\`, zero secrets).
- **No double wiring:** If enabling this plugin, remove any duplicate \`agentic-brain\` entry from \`~/.gemini/config/mcp_config.json\` and duplicate hooks from \`~/.gemini/config/hooks.json\`.
- **No local folders / no secrets:** Never create \`agentic-brain/\` inside project repos and never store tokens, passwords, or keys in the vault.
`
  );

  put(
    "plugins/antigravity/README.md",
    `# Agentic-Brain — Antigravity Plugin

Native Antigravity plugin (\`plugin.json\`, \`mcp_config.json\`, \`hooks.json\` at plugin root, \`rules/AGENTS.md\`, and \`skills/\`) bundling the **Agentic-Brain** MCP server (4 tools, ~667 tokens), conditional \`SessionStart\` (strict protojson \`injectSteps\` / \`{}\`), and \`PreToolUse\` read-guard (>15 KB).

## Configure the vault (no hardcoded paths)

\`\`\`bash
node scripts/setup.mjs setup --vault "/path/to/Agentic-Brain" --apply
\`\`\`

## Install

Copy or symlink \`plugins/antigravity/\` into \`~/.gemini/config/plugins/agentic-brain/\` (global) or \`.agents/plugins/agentic-brain/\` (workspace), or register it in \`plugins.json\`.

> **Note:** Set \`AGENTIC_BRAIN_SERVER\` to the path of \`src/server.mjs\` if you copy the plugin folder outside the repository checkout. Remove any duplicate \`agentic-brain\` entry from \`~/.gemini/config/mcp_config.json\` and \`~/.gemini/config/hooks.json\` to avoid double wiring.
`
  );

  // --- Shared Plugins overview ---
  put(
    "plugins/README.md",
    `# Agentic-Brain Plugins & Universal Multi-LLM Setup

Every AI harness defines its own plugin format (and many MCP clients do not have a plugin system at all). **Agentic-Brain** solves this with a **single zero-dependency MCP core (\`src/server.mjs\`)** packaged two ways:

## 1. Native Plugins (generated from one source of truth)

| Harness | Plugin Directory | Marketplace / Install | Included |
| :--- | :--- | :--- | :--- |
| **Claude Code** | [\`plugins/claude-code/\`](claude-code/README.md) | \`claude plugin marketplace add flameuss/agentic-brain && claude plugin install agentic-brain@agentic-brain\` | MCP + \`SessionStart\` + \`PreToolUse\` read-guard + \`PreCompact\` + Skill |
| **OpenAI Codex** | [\`plugins/codex/\`](codex/README.md) | \`codex plugin marketplace add flameuss/agentic-brain && codex plugin add agentic-brain@agentic-brain\` | MCP + \`SessionStart\` + \`PreCompact\` + Skill |
| **Antigravity (App / IDE / CLI)** | [\`plugins/antigravity/\`](antigravity/README.md) | Place/link in \`~/.gemini/config/plugins/agentic-brain/\` or \`.agents/plugins/agentic-brain/\` | MCP + \`SessionStart\` + \`PreToolUse\` read-guard + Rule + Skill |

## 2. Any Other LLM / MCP Client (1-command setup CLI)

Clients without a native plugin format (**Cursor, Windsurf, VS Code, Gemini CLI, Grok CLI, OpenCode, Claude Desktop**) — as well as global non-plugin setups for **Claude Code, Codex, Antigravity, and Orca** — connect to the exact same MCP server and shared vault via:

\`\`\`bash
# Preview changes (dry-run)
node scripts/setup.mjs setup --client cursor --vault "/path/to/Agentic-Brain" --plan

# Apply idempotently (creates timestamped backup first)
node scripts/setup.mjs setup --client cursor --vault "/path/to/Agentic-Brain" --apply

# Check health & double wiring across clients
node scripts/setup.mjs doctor
\`\`\`

Supported \`--client\` values: \`claude-code\`, \`claude-desktop\`, \`antigravity\`, \`gemini-cli\`, \`codex\`, \`grok\`, \`cursor\`, \`windsurf\`, \`vscode\`, \`opencode\`.

## Regenerate & verify plugin bundles

\`\`\`bash
node scripts/render-plugins.mjs          # sync all 3 plugins + marketplace catalogs
node scripts/render-plugins.mjs --check  # verify zero drift (also run by npm test)
\`\`\`
`
  );

  return files;
}

export function renderPlugins({ root = REPO_ROOT, check = false } = {}) {
  const files = buildFiles(root);
  const drifted = [];
  const written = [];

  for (const [rel, expected] of files.entries()) {
    const full = path.join(root, rel);
    const current = fs.existsSync(full) ? readNorm(full) : null;
    if (current !== expected) {
      if (check) {
        drifted.push(rel);
      } else {
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, expected, "utf8");
        written.push(rel);
      }
    }
  }
  return { ok: drifted.length === 0, drifted, written, total: files.size };
}

function main() {
  const check = process.argv.includes("--check");
  const res = renderPlugins({ check });
  if (check) {
    if (!res.ok) {
      console.error(`render-plugins --check FAILED (${res.drifted.length} drifted):\n` + res.drifted.map((f) => `  - ${f}`).join("\n"));
      process.exit(1);
    }
    console.log(`render-plugins --check OK (${res.total} files in sync)`);
  } else {
    console.log(`render-plugins: ${res.written.length} updated, ${res.total} total`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
