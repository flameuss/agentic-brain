# Agentic-Brain — OpenAI Codex Plugin

Thin Codex plugin bundling the **Agentic-Brain** MCP server (4 tools, ~667 tokens), conditional `SessionStart` hook, `PreCompact` reminder, and skill.

## Configure the vault (no hardcoded paths)

```bash
node scripts/setup.mjs setup --vault "/path/to/Agentic-Brain" --apply
```

## Install

```bash
codex plugin marketplace add flameuss/agentic-brain
codex plugin add agentic-brain@agentic-brain
# Then trust hooks inside Codex with /hooks
```

> **Note:** Set `AGENTIC_BRAIN_SERVER` to the path of `src/server.mjs` if Codex stages the plugin outside the repository checkout. Remove any duplicate `[mcp_servers.agentic-brain]` entry from `~/.codex/config.toml` to avoid double wiring.
