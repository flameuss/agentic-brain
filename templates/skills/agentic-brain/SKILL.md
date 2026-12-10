---
name: agentic-brain
description: Use whenever creating, resuming, or managing any project, or when the user asks to save, load, compact, or organize project context in the centralized Obsidian Second Brain vault at <VAULT_PATH>. Enforces 3-layer progressive disclosure for token efficiency.
---

# Agentic-Brain (Multi-Project Obsidian Second Brain)

- **Central vault:** `<VAULT_PATH>`
- **Dedicated MCP server:** `agentic-brain` v2 (4 tools, compact schema, zero dependencies, immune to `roots/list` overrides, locked to the vault, atomic writes, and automatic secret blocking).
- **External Git (outside cloud sync):** `<EXTERNAL_GIT_DIR>` via `brain-snapshot.ps1` / `brain-snapshot.sh` (`init|status|diff|log|commit`).

## 1. Load Context (3-Layer Progressive Disclosure)

Always follow 3-layer loading (never scan the entire vault):

1. **Layer 0 (Discovery & Health):** Call `brain_index` (reads `_INDEX.md`) to locate the project `<slug>`. Run `brain_index(mode="lint")` to audit line budgets, broken wikilinks, unindexed projects, missing frontmatter, stale projects (`> 30d`), and orphan notes.
2. **Layer 1 (Bootstrap):** Call `brain_read(bootstrap_project="<slug>")` to read `00-MOC.md` + `01-Active-Context.md` in a single call (includes `hash:<8chars>`).
3. **Layer 2 (On Demand — only when needed):**
   - Search surgically first: call **`brain_search`** (BM25 ranking with title/tags/headings boosts, frontmatter `tag` filter, explicit regex or tokenized queries) before opening long notes in `05-Sessions/`.
   - Read economically with **`brain_read`**: supports `[[wikilinks]]` in `path`, **`outline=true`** (headings + line numbers), **`section`** (specific heading), `start_line`/`end_line`, **`max_chars`** budget (default `12000`), and **`with_links=true`** (compact outgoing + backlinks).
   - Architecture / stack / commands -> `02-Architecture.md`
   - Decisions / ADRs -> `03-Decisions.md`
   - Milestones / bugs timeline -> `04-Progress.md`
   - Cross-project knowledge -> `02-Knowledge/Preferences.md`, `02-Knowledge/Patterns/`, `02-Knowledge/Stack/`

*(Fallback: if the `agentic-brain` MCP server is not loaded in this session, operate directly inside `<VAULT_PATH>` with file read/write tools.)*

## 2. Create a New Project in the Brain

1. Choose a `kebab-case` `<slug>` (e.g., `my-app`). **NEVER** create a local `agentic-brain/` directory inside the project repository.
2. Create `01-Projects/<slug>/` from the templates in `00-System/Templates/`:
   - `00-MOC.md` (`<= 60` lines)
   - `01-Active-Context.md` (`<= 100` lines)
   - `02-Architecture.md` (`<= 150` lines)
   - `03-Decisions.md`
   - `04-Progress.md`
   - `05-Sessions/` (optional, for long investigations or handoffs)
3. Register the project row in the Active Projects table of `_INDEX.md`.

## 3. Save & Compact Context (End of Session)

1. **Replace** stale state in `01-Active-Context.md` (`<= 100` lines; never grow an unbounded log). Use `brain_write` with `expected_hash` (optimistic concurrency) and `touch_updated=true`.
2. Move completed deliverables into 1 dated line (`YYYY-MM-DD`) at the top of `04-Progress.md`.
3. Record meaningful technical choices as `ADR-NNN` in `03-Decisions.md`.
4. Update `02-Architecture.md` only when stack, directory layout, or essential commands change.
5. Put deep debugging or research logs in `05-Sessions/YYYY-MM-DD-topic.md` and link them from `01-Active-Context.md`.
6. Promote reusable patterns to `02-Knowledge/Patterns/` or `02-Knowledge/Stack/`.
7. Update the `Last Updated` column in `_INDEX.md`.
8. Optionally run `brain-snapshot.ps1 commit -Message "..."` (or `brain-snapshot.sh commit "..."`) to snapshot the vault in external Git.

## 4. Non-Negotiable Rules

- **ZERO SECRETS:** never store passwords, tokens, API keys, JWTs, private keys, cookies, or `.env` values in the vault (document variable names only).
- **Single vault & no `.git` inside cloud sync:** never create a local `agentic-brain/` folder in project repos and never create `.git/` inside `<VAULT_PATH>`.
- **Obsidian-native:** keep valid YAML frontmatter and `[[wikilinks]]` (verify with `brain_index(mode="lint")`).
