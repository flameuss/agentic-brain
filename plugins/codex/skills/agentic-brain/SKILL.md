---
name: agentic-brain
description: 3-layer Obsidian/Markdown Second Brain workflow for Codex (L0 index/lint, L1 bootstrap_project, L2 search/outline/section, guarded brain_write).
---

# Agentic-Brain (Codex Plugin)

- **Workflow:** L0 `brain_index` (`_INDEX.md` / `mode="lint"`) -> L1 `brain_read(bootstrap_project="<slug>")` -> L2 `brain_search` + `brain_read(outline/section/lines/[[wikilinks]])` -> `brain_write` (`expected_hash`, `touch_updated`, zero secrets).
- **No double wiring:** Do not enable this plugin alongside a duplicate `[mcp_servers.agentic-brain]` entry in `~/.codex/config.toml`. Run `node scripts/setup.mjs doctor` to verify.
- **No local folders / no secrets:** Never create `agentic-brain/` inside project repos and never store tokens, passwords, or keys in the vault.
