---
name: agentic-brain
description: Use when starting, resuming or saving project context in the Agentic-Brain vault (centralized Obsidian memory), or when a SessionStart reminder names a project slug.
---

# Agentic-Brain (plugin)

Global rules (3-layer protocol, zero secrets, no local `agentic-brain/` folder) live in the user's global instructions and in the vault's `00-System/Protocol.md`. They are not repeated here.

## Minimal flow
1. L0: `brain_index` (add `mode="lint"` to audit: `expired_notes`, `stale_notes`, `code_stale`, `source_unknown`).
2. L1: `brain_read(bootstrap_project="<slug>")` (use the slug from the SessionStart reminder).
3. L2 on demand: `brain_search` + `brain_read` (`outline` / `section`). Never raw-`Read` big vault notes (the guard blocks > 15 KB).
4. Persist with `brain_write`. If the result lists `similar_existing_pages`, prefer updating one of them over keeping a duplicate.

## Optional frontmatter
- `expires_at: YYYY-MM-DD` and `status: stale` are flagged by lint and ranked down in search.
- `source_files:` list of `path` + `commit` (repo-relative) enables the `code_stale` check (lint only; unresolvable repos are `source_unknown`, never a false positive).

## Tool names (namespacing)
Plugin MCP tools are exposed by Claude Code as `mcp__plugin_<plugin>_<server>__brain_*` (expected: `mcp__plugin_agentic-brain_agentic-brain__brain_read`), not `mcp__agentic-brain__brain_*`. Check with `/mcp`; update any `allowed-tools`/agent definitions that hardcode the old prefix.

## Avoid double wiring
Do not keep the `agentic-brain` MCP server (or the guard/PreCompact hooks) in `~/.claude.json` / `~/.claude/settings.json` while this plugin is enabled. Run `node scripts/setup.mjs doctor` from the repo to detect duplicates and misaligned guards.
