---
name: agentic-brain
description: 3-layer Obsidian/Markdown Second Brain workflow (L0 index/lint, L1 bootstrap_project, L2 search/outline/section, guarded brain_write).
---

# Agentic-Brain (Plugin)

- **Workflow:** L0 `brain_index` (`_INDEX.md` / `mode="lint"`) -> L1 `brain_read(bootstrap_project="<slug>")` -> L2 `brain_search` + `brain_read(outline/section/lines/[[wikilinks]])` -> `brain_write` (`expected_hash`, `touch_updated`, zero secrets).
- **Tool namespacing:** When loaded as a Claude Code plugin, tools are exposed under `mcp__plugin_agentic-brain_agentic-brain__brain_*` instead of `mcp__agentic-brain__brain_*`. Use whichever prefix is present in this session.
- **No double wiring:** Do not enable this plugin at the same time as a manual `agentic-brain` entry in `~/.claude.json` or manual hooks in `~/.claude/settings.json`. Run `node scripts/setup.mjs doctor` to verify.
- **No local folders / no secrets:** Never create `agentic-brain/` inside project repos and never store tokens, passwords, or keys in the vault.
