# Agentic-Brain — Claude Code Plugin

Thin Claude Code plugin bundling the **Agentic-Brain** MCP server (4 tools, ~667 tokens), `SessionStart` (conditional), `PreToolUse` read-guard (>15 KB), `PreCompact` reminder, and a compact skill.

## Configure the vault (no hardcoded paths)

```bash
node scripts/setup.mjs setup --vault "/path/to/Agentic-Brain" --apply
```

Or set `AGENTIC_BRAIN_VAULT` in your environment. Precedence: `AGENTIC_BRAIN_VAULT` > CLI arg > `config.json` (`%APPDATA%\agentic-brain\config.json` on Windows; `$XDG_CONFIG_HOME` / `~/.config/agentic-brain/config.json` on Linux/macOS) > `~/Agentic-Brain`.

## Install

```bash
# Via marketplace
claude plugin marketplace add flameuss/agentic-brain
claude plugin install agentic-brain@agentic-brain

# Or directly from a local clone
claude --plugin-dir /path/to/agentic-brain/plugins/claude-code
```

> **Note when copied to Claude's plugin cache:** `bin/server.mjs` locates `src/server.mjs` via `AGENTIC_BRAIN_SERVER` (set it if Claude copies the plugin outside the repo), then `../../../src/server.mjs`, then an installed `agent-brain-mcp` package.

## Tool namespacing & double wiring

- Claude Code namespaces plugin MCP tools as `mcp__plugin_agentic-brain_agentic-brain__brain_*` (unlike manual `~/.claude.json` installs, which expose `mcp__agentic-brain__brain_*`). Update any custom agent allowlists if you migrate.
- **Avoid double wiring:** remove any manual `agentic-brain` entry from `~/.claude.json` and duplicate hooks from `~/.claude/settings.json` before enabling the plugin. Run `node scripts/setup.mjs doctor` to detect duplicates.
