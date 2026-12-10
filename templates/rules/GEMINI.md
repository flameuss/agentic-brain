# Global Guidelines — Agentic-Brain

## Centralized Obsidian Vault
- **Single vault for ALL projects:** `<VAULT_PATH>`
- **NEVER** create a local `agentic-brain/` folder inside project repos and **NEVER** create `.git/` inside a cloud-synced vault (keep Git external via `brain-snapshot`).
- Prefer the dedicated `agentic-brain` v2 MCP (`brain_index`, `brain_read`, `brain_search`, `brain_write`), immune to `roots/list`; if absent, operate directly in `<VAULT_PATH>` with `read_file`/`write_file`/`edit_file`.
- Enforce **3-layer progressive disclosure** (`00-System/Protocol.md`):
  - **L0:** `brain_index` (`_INDEX.md`, `mode="lint"`)
  - **L1:** `brain_read(bootstrap_project="<slug>")`
  - **L2 (on demand):** `brain_search` (BM25/`tag`) + `brain_read` (`[[wikilinks]]`, `outline`, `section`, `start_line`/`end_line`, `with_links`)
- Write via `brain_write` (`expected_hash`, `touch_updated=true`), keep `01-Active-Context.md` `<= 100` lines, preserve YAML frontmatter, and **store zero secrets**.
