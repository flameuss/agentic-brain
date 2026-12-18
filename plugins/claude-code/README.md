# Agentic-Brain — Claude Code plugin (thin)

Bundles: MCP server (`brain_index/read/search/write`), `SessionStart` reminder (silent unless the cwd matches an active project in `_INDEX.md`), `PreToolUse` Read token guard, `PreCompact` persistence nudge and a lean skill. No `Stop` hook; zero npm dependencies.

## Install
```sh
claude plugin marketplace add <path-or-url-to-a-marketplace-listing-this-dir>   # or: claude --plugin-dir plugins/claude-code
claude plugin install agentic-brain
```
The launcher (`bin/server.mjs`) finds the server at `$AGENTIC_BRAIN_SERVER`, then `../../../src/server.mjs` (repo checkout), then the npm package `agent-brain-mcp`. When installed from a copied cache outside the repo, set `AGENTIC_BRAIN_SERVER` to the absolute path of `src/server.mjs`.

## Vault configuration
Resolution order (shared by server and hooks): `AGENTIC_BRAIN_VAULT` > CLI arg > `config.json` > `~/Agentic-Brain`.

`config.json` (`%APPDATA%\agentic-brain\config.json` on Windows, `$XDG_CONFIG_HOME` or `~/.config/agentic-brain/config.json` elsewhere):
```json
{ "vaultPath": "/path/to/Agentic-Brain", "externalGitDir": "/path/to/git-dir", "repos": { "my-app": "/path/to/repo" } }
```
Create it with `node scripts/setup.mjs --apply --vault <path>` (dry-run by default).

## Tool namespacing caveat
Inside a plugin, Claude Code namespaces MCP tools as `mcp__plugin_<plugin>_<server>__<tool>` (expected `mcp__plugin_agentic-brain_agentic-brain__brain_read`). Agents/skills/permissions that hardcode `mcp__agentic-brain__*` will not match. Verify with `/mcp` after install (not yet validated on a real install).

## Avoid duplication with global config
If `agentic-brain` is already in `~/.claude.json` (`mcpServers`) or its hooks are in `~/.claude/settings.json`, remove them before enabling the plugin (or skip the plugin). `node scripts/setup.mjs doctor` reports double wiring, vault origin, guard alignment and external-git status.

## Maintenance
`hooks/*.cjs|js` are byte-identical copies of `templates/hooks/*` (enforced by tests).
