---
title: "Agentic-Brain Protocol"
type: system-protocol
status: active
updated: {{DATE}}
tags: [system, protocol, token-efficiency]
---

# Agentic-Brain Protocol

Built on **Memory Bank + LLM Wiki + Progressive Disclosure** best practices for AI coding agents (Claude Code, Gemini CLI, Antigravity, Codex, and Orca).

---

## 1. 3-Layer Progressive Disclosure (Token Efficiency)

1. **Layer 0 — Discovery (~150 tokens):**
   - Call `brain_index` (reads [[_INDEX]]) to discover the project `<slug>`.
   - Run `brain_index(mode="lint")` periodically to audit vault health.
2. **Layer 1 — Project Bootstrap (~500–900 tokens):**
   - Call `brain_read(bootstrap_project="<slug>")` to read only `01-Projects/<slug>/00-MOC.md` and `01-Projects/<slug>/01-Active-Context.md` (returned with `hash:<8chars>`).
   - Do not open deeper files unless the current task actually requires them.
3. **Layer 2 — On-Demand Detail:**
   - Navigating a long note? Use `brain_read(path="...", outline=true)` followed by `brain_read(path="...", section="<heading>")` or `start_line`/`end_line`.
   - Searching across notes/projects? Use `brain_search(query="...", tag="...")` (BM25 ranking + frontmatter `tag` filter) **before** opening long logs in `05-Sessions/`.
   - Following note connections? Use `brain_read(path="[[note-name]]", with_links=true)` to resolve wikilinks and list compact outgoing/backlinks.
   - Architecture, folders, or stack -> `02-Architecture.md`
   - Why a decision was made -> `03-Decisions.md`
   - Delivery / bug timeline -> `04-Progress.md`
   - Deep context from a past session -> `05-Sessions/<file>.md`
   - Cross-project patterns -> `02-Knowledge/`

> **Static vs. Dynamic Separation:** `02-Architecture.md` and `03-Decisions.md` change infrequently (prompt-cache friendly). `01-Active-Context.md` changes often and must stay short and compacted.

---

## 2. Standard Project Layout

When starting a project, create `01-Projects/<slug>/` (in `kebab-case`, e.g., `01-Projects/my-app/`) using the templates in `00-System/Templates/`:

```text
01-Projects/<slug>/
├── 00-MOC.md              # Project map + 5-line brief (<= 60 lines)
├── 01-Active-Context.md   # Current focus, recent changes, next steps (<= 100 lines)
├── 02-Architecture.md     # Stack, directory map, patterns, and commands (<= 150 lines)
├── 03-Decisions.md        # Numbered ADRs: decision, rationale, rejected options
├── 04-Progress.md         # Concise log (1 dated YYYY-MM-DD line per milestone)
└── 05-Sessions/           # Long dated handoffs (YYYY-MM-DD-topic.md), read on demand
```

Then register the project in the Active Projects table of [[_INDEX]].

---

## 3. Writing & Compaction Rules

- **When saving context or ending a session:**
  1. Update `01-Active-Context.md` by **replacing** stale state rather than appending an unbounded log. Keep it `<= 100` lines.
  2. Move completed deliverables into a single dated (`YYYY-MM-DD`) line at the top of `04-Progress.md`.
  3. Record significant technical choices as `ADR-NNN` in `03-Decisions.md`.
  4. Update `02-Architecture.md` only when stack, structure, or core commands change.
  5. Put lengthy debugging or research notes in `05-Sessions/YYYY-MM-DD-topic.md` and link ``[[05-Sessions/YYYY-MM-DD-topic]]`` from `01-Active-Context.md`.
  6. Promote reusable lessons to `02-Knowledge/Patterns/` or `02-Knowledge/Stack/`.
  7. Update the *Last Updated* date (and status, if changed) in [[_INDEX]] (pass `touch_updated=true` to `brain_write` to refresh `updated: YYYY-MM-DD` in frontmatter).
  8. Pass `expected_hash` (from `brain_read`) when updating shared or synced notes to prevent silent overwrite conflicts.
- **Formatting:**
  - Always include standardized **YAML frontmatter** (`title`, `project`, `type`, `status`, `updated`, `tags`).
  - Use Obsidian ``[[wikilinks]]`` to connect notes without duplicating content.
  - Prefer concise bullets, tables, and exact file paths over long prose.

---

## 4. Dedicated MCP Server (v2), External Git, and Security

- **Single source of truth:** **NEVER** create a local `agentic-brain/` directory inside project repos — keep all projects centralized in `<VAULT_PATH>/01-Projects/<slug>/`.
- **Dedicated `agentic-brain` v2 MCP server:** zero external dependencies, immune to client `roots/list` overrides, locked to `<VAULT_PATH>`, providing 4 compact tools:
  - `brain_index`: reads `_INDEX.md` (Layer 0), lists `subpath`, or runs `mode="lint"` (line budgets, broken wikilinks, unindexed projects, missing frontmatter, stale projects > 30d, and orphan notes).
  - `brain_read`: Layer 1 `bootstrap_project`, `[[wikilink]]` resolution, `outline=true`, `section`, `start_line`/`end_line`, `max_chars` budget (default 12000), `with_links=true`, and `hash:<8chars>`.
  - `brain_search`: BM25-ranked search (title/tags/headings boosts), frontmatter `tag` filter, explicit regex or tokenized queries, `subpath`, `include_archive`, `max_matches`, and `max_per_file`.
  - `brain_write`: atomic `overwrite`, `append`, or `patch` (with ambiguity check), `expected_hash` optimistic concurrency, `touch_updated=true`, and automatic secret blocking.
- **External Git versioning (safe for cloud sync):**
  - **NEVER** create `.git/` inside `<VAULT_PATH>` if it is synced via Google Drive, Dropbox, OneDrive, or iCloud.
  - Store Git metadata outside sync at `<EXTERNAL_GIT_DIR>` (`--work-tree="<VAULT_PATH>"`) via `brain-snapshot.ps1` / `brain-snapshot.sh` (`init|status|diff|log|commit`).
- **ZERO SECRETS:** never save API keys, tokens, passwords, private keys, cookies, or `.env` values. Document only environment variable *names* (e.g., `OPENAI_API_KEY`).
- **Archiving:** when a project finishes or pauses indefinitely, move `01-Projects/<slug>/` to `03-Archive/<slug>/` and update [[_INDEX]] so default searches stay fast and clean.
