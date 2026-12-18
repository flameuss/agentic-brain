# Agentic-Brain Plugins & Universal Multi-LLM Setup

Every AI harness defines its own plugin format (and many MCP clients do not have a plugin system at all). **Agentic-Brain** solves this with a **single zero-dependency MCP core (`src/server.mjs`)** packaged two ways:

## 1. Native Plugins (generated from one source of truth)

| Harness | Plugin Directory | Marketplace / Install | Included |
| :--- | :--- | :--- | :--- |
| **Claude Code** | [`plugins/claude-code/`](claude-code/README.md) | `claude plugin marketplace add flameuss/agentic-brain && claude plugin install agentic-brain@agentic-brain` | MCP + `SessionStart` + `PreToolUse` read-guard + `PreCompact` + Skill |
| **OpenAI Codex** | [`plugins/codex/`](codex/README.md) | `codex plugin marketplace add flameuss/agentic-brain && codex plugin add agentic-brain@agentic-brain` | MCP + `SessionStart` + `PreCompact` + Skill |
| **Antigravity (App / IDE / CLI)** | [`plugins/antigravity/`](antigravity/README.md) | Place/link in `~/.gemini/config/plugins/agentic-brain/` or `.agents/plugins/agentic-brain/` | MCP + `SessionStart` + `PreToolUse` read-guard + Rule + Skill |

## 2. Any Other LLM / MCP Client (1-command setup CLI)

Clients without a native plugin format (**Cursor, Windsurf, VS Code, Gemini CLI, Grok CLI, OpenCode, Claude Desktop**) — as well as global non-plugin setups for **Claude Code, Codex, Antigravity, and Orca** — connect to the exact same MCP server and shared vault via:

```bash
# Preview changes (dry-run)
node scripts/setup.mjs setup --client cursor --vault "/path/to/Agentic-Brain" --plan

# Apply idempotently (creates timestamped backup first)
node scripts/setup.mjs setup --client cursor --vault "/path/to/Agentic-Brain" --apply

# Check health & double wiring across clients
node scripts/setup.mjs doctor
```

Supported `--client` values: `claude-code`, `claude-desktop`, `antigravity`, `gemini-cli`, `codex`, `grok`, `cursor`, `windsurf`, `vscode`, `opencode`.

## Regenerate & verify plugin bundles

```bash
node scripts/render-plugins.mjs          # sync all 3 plugins + marketplace catalogs
node scripts/render-plugins.mjs --check  # verify zero drift (also run by npm test)
```
