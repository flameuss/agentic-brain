# Global Agent Rules — Agentic-Brain

## Centralized Obsidian Vault
- **Single vault for ALL projects:** `<VAULT_PATH>`
- **NEVER** create a local `agentic-brain/` folder inside repositories and **NEVER** create `.git/` inside a cloud-synced vault (use external Git via `brain-snapshot`).
- Use the dedicated `agentic-brain` v2 MCP server (`brain_index`, `brain_read`, `brain_search`, `brain_write`), immune to `roots/list` overrides; if unavailable in the session, fall back to direct file tools on `<VAULT_PATH>`.
- Follow the **3-layer protocol** (`00-System/Protocol.md`):
  - **L0:** `brain_index` (`_INDEX.md`, `mode="lint"`)
  - **L1:** `brain_read(bootstrap_project="<slug>")`
  - **L2 (on demand):** `brain_search` (BM25/`tag`) + `brain_read` (`[[wikilinks]]`, `outline`, `section`, `start_line`/`end_line`, `with_links`)
- Persist updates via `brain_write` (`expected_hash`, `touch_updated=true`), keep `01-Active-Context.md` `<= 100` lines, maintain YAML frontmatter, and **NEVER store secrets**.
