# Agentic-Brain — Antigravity Plugin

Native Antigravity plugin (`plugin.json`, `mcp_config.json`, `hooks.json` at plugin root, `rules/AGENTS.md`, and `skills/`) bundling the **Agentic-Brain** MCP server (4 tools, ~667 tokens), conditional `SessionStart` (strict protojson `injectSteps` / `{}`), and `PreToolUse` read-guard (>15 KB).

## Configure the vault (no hardcoded paths)

```bash
node scripts/setup.mjs setup --vault "/path/to/Agentic-Brain" --apply
```

## Install

Copy or symlink `plugins/antigravity/` into `~/.gemini/config/plugins/agentic-brain/` (global) or `.agents/plugins/agentic-brain/` (workspace), or register it in `plugins.json`.

> **Note:** Set `AGENTIC_BRAIN_SERVER` to the path of `src/server.mjs` if you copy the plugin folder outside the repository checkout. Remove any duplicate `agentic-brain` entry from `~/.gemini/config/mcp_config.json` and `~/.gemini/config/hooks.json` to avoid double wiring.
