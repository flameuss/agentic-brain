---
name: agentic-brain
description: 3-layer Obsidian/Markdown Second Brain workflow for Antigravity (L0 index/lint, L1 bootstrap_project, L2 search/outline/section, guarded brain_write).
---

# Agentic-Brain (Antigravity Plugin)

- **Workflow:** L0 `brain_index` (`_INDEX.md` / `mode="lint"`) -> L1 `brain_read(bootstrap_project="<slug>")` -> L2 `brain_search` + `brain_read(outline/section/lines/[[wikilinks]])` -> `brain_write` (`expected_hash`, `touch_updated`, zero secrets).
- **No double wiring:** If enabling this plugin, remove any duplicate `agentic-brain` entry from `~/.gemini/config/mcp_config.json` and duplicate hooks from `~/.gemini/config/hooks.json`.
- **No local folders / no secrets:** Never create `agentic-brain/` inside project repos and never store tokens, passwords, or keys in the vault.
