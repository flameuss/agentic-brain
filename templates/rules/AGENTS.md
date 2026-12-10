# Agent Memory Guidelines — Agentic-Brain

## Centralized Obsidian Vault
- **Single source of truth for ALL projects:** `<VAULT_PATH>`
- **NEVER** create a local `agentic-brain/` folder in project repositories and **NEVER** create `.git/` inside a cloud-synced vault (use external Git via `brain-snapshot`).
- Use the `agentic-brain` v2 MCP server (`brain_index`, `brain_read`, `brain_search`, `brain_write`) first; if not loaded, read/write `<VAULT_PATH>` directly.
- Follow the **3-layer progressive disclosure protocol** (`00-System/Protocol.md`):
  - **L0:** `brain_index` (`_INDEX.md`, `mode="lint"`)
  - **L1:** `brain_read(bootstrap_project="<slug>")`
  - **L2 (on demand):** `brain_search` (BM25/`tag`) + `brain_read` (`[[wikilinks]]`, `outline`, `section`, `start_line`/`end_line`, `with_links`)
- Persist with `brain_write` (`expected_hash`, `touch_updated=true`), keep `01-Active-Context.md` `<= 100` lines, keep YAML frontmatter valid, and **never store secrets**.
