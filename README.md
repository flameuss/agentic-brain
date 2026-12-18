<div align="center">

# 🧠 Agentic-Brain

**Zero-dependency MCP server & Obsidian-compatible Markdown Second Brain for multi-project AI coding agents.**

*Give Claude, Gemini, Codex, Grok, Cursor, and Orca persistent, human-readable memory across sessions — cutting bootstrap token usage by **85–95%** with 3-layer progressive disclosure.*

[![Node.js >= 18](https://img.shields.io/badge/Node.js-%3E%3D18-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-0ea5e9)](#-architecture--security-highlights)
[![MCP 2025-11-25](https://img.shields.io/badge/MCP-2025--11--25-8b5cf6)](https://modelcontextprotocol.io/)
[![Tests: 76/76](https://img.shields.io/badge/Tests-76%2F76%20Passing-22c55e)](#-testing--development)
[![Version: 2.5.0](https://img.shields.io/badge/Version-2.5.0-6366f1)](#-whats-new-in-v25)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b)](LICENSE)

🇺🇸 **English** *(this page)* · 🇧🇷 **[Português (PT-BR)](docs/README.pt-BR.md)**

[Quick Start](#-quick-start-60-seconds) · [Plugins & Any LLM](#-plugins--universal-multi-llm-setup) · [What's New in v2.5](#-whats-new-in-v25) · [MCP Tools](#️-exposed-mcp-tools-4-tools--667-tokens) · [Benchmarks](#-real-world-benchmarks) · [Why No Vector DB?](#-why-no-vector-database-by-design) · [Installation](docs/INSTALLATION.md) · [Architecture](docs/ARCHITECTURE.md)

</div>

---

## 🧭 What Is Agentic-Brain?

AI coding agents start every new session with amnesia — wasting **30,000 to 80,000+ tokens** re-exploring repositories from scratch, or scattering temporary memory files inside your git repos.

**Agentic-Brain** solves this with a single, **project-segregated Markdown vault** (100% Obsidian-compatible, yet requires neither Obsidian installed nor open) served by an ultra-lean **Model Context Protocol (MCP) v2** server:

- **One centralized vault, zero repo pollution:** Architecture, active context, ADRs, progress logs, and cross-project patterns live in one vault — never inside your source repositories.
- **3-Layer Progressive Disclosure:** Agents load only what they need (~2k tokens at session bootstrap) and drill down surgically via BM25 search, heading outlines, section slices, or `[[wikilinks]]`.
- **Local-first, Cloud-ready, Multi-Vault:** Works on pure local folders (`~/Agentic-Brain`), synced drives (**Google Drive, OneDrive, iCloud, Syncthing, Obsidian Sync**), or multiple separate vaults (e.g., personal vs. work) via `AGENTIC_BRAIN_VAULT`.
- **Zero external dependencies (`node:*` only):** Boots in `< 40 ms`, uses `~20 MB RAM`, runs natively on Windows/macOS/Linux, and is immune to the MCP `roots/list` client override bug.
- **Safe by default:** Strict path confinement (`realpathSync` symlink & NTFS junction guard), 12-rule secret blocker with placeholder exemptions, atomic writes, and SHA-256 optimistic concurrency (`expected_hash`).

---

## 📊 Real-World Benchmarks

Measured on a **real multi-repository corporate project (3 repos: .NET 8 + Next.js 14 + Vite/React 19)** with a 23-note Markdown vault including a **43.6 KB (43,214-char)** technical catalog:

| Measured Metric | Baseline (No Agentic-Brain / Generic MCP) | With Agentic-Brain v2 | Measured Gain |
| :--- | :--- | :--- | :---: |
| **Multi-repo session bootstrap** | ~30,000 – 80,000 tokens (cold exploration) | **~1,994 tokens** (L0 ~284 + L1 ~1,710) | **-85% to -95%** |
| **Exploring a large note (43.6 KB)** | 43,214 chars (~10,804 tokens) | **1,483 chars (~371 tokens)** via `outline=true` | **-96.57% (29.1× smaller)** |
| **Fixed MCP schema overhead / turn** | ~3,510 tokens (`server-filesystem`, 16 tools) | **~667 tokens** (4 tools, 2,668 chars) | **-81%** *(up to -90% vs duplicated)* |
| **Vault health-check `mode="lint"`** | ~11,000 ms ($O(N^2)$ pass on Google Drive) | **641 ms** (single-pass $O(N)$) | **~17× faster** |
| **Wasted `roots/list` fallback turns** | 1+ wasted turns per session | **0 turns** (locked to vault) | **100% eliminated** |

> Full methodology, Orca deduplication impact (`-50%` per turn), and monthly token projections: [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

---

## 🚀 Quick Start (60 Seconds)

### Prerequisites
- **Node.js >= 18** (no `npm install` needed; pure ESM built-ins).
- **Obsidian** is optional — great for visual graph inspection, never required at runtime.

### 1. Clone the repository

```bash
git clone https://github.com/flameuss/agentic-brain.git ~/agentic-brain
```

### 2. Initialize your vault (local or cloud-synced)

**Linux / macOS:**
```bash
node ~/agentic-brain/scripts/init-vault.mjs ~/Agentic-Brain
```

**Windows (PowerShell):**
```powershell
node C:\Users\<your-user>\agentic-brain\scripts\init-vault.mjs C:\Users\<your-user>\Agentic-Brain
```

### 3. Connect your AI client (1 command or native plugin)

**Option A — 1-command installer for ANY supported LLM client (`setup.mjs --client`):**
```bash
# Dry-run preview first (--plan), then apply idempotently with automatic backup (--apply)
node scripts/setup.mjs setup --client cursor --vault "/path/to/Agentic-Brain" --apply
```
Supported `--client` targets: `claude-code`, `claude-desktop`, `antigravity`, `gemini-cli`, `codex`, `grok`, `cursor`, `windsurf`, `vscode`, `opencode`.

**Option B — Native Plugin (Claude Code, Codex, Antigravity):**
```bash
# Claude Code marketplace
claude plugin marketplace add flameuss/agentic-brain
claude plugin install agentic-brain@agentic-brain

# OpenAI Codex marketplace
codex plugin marketplace add flameuss/agentic-brain
codex plugin add agentic-brain@agentic-brain

# Antigravity (copy/symlink plugins/antigravity/ into ~/.gemini/config/plugins/agentic-brain/)
```

**Option C — Manual MCP config (any JSON or TOML MCP client):**
```json
{
  "mcpServers": {
    "agentic-brain": {
      "command": "node",
      "args": ["/path/to/agentic-brain/src/server.mjs"],
      "env": {
        "AGENTIC_BRAIN_VAULT": "/path/to/Agentic-Brain"
      }
    }
  }
}
```

```toml
[mcp_servers.agentic-brain]
command = "node"
args = ["/path/to/agentic-brain/src/server.mjs"]
env = { AGENTIC_BRAIN_VAULT = "/path/to/Agentic-Brain" }
```

> **Orca Multi-Bot Rule of Thumb:** To make `agentic-brain` available globally across **all bots and workers without duplicating tool schemas**, configure it in the underlying agent's global config (`~/.claude.json`, `~/.gemini/config/mcp_config.json`, `~/.codex/config.toml`) and do **not** add a duplicate entry via `orca bot tools add` (or enable a plugin alongside a global MCP entry — run `node scripts/setup.mjs doctor` to check). See [docs/INSTALLATION.md](docs/INSTALLATION.md) for all 12 clients, ChatGPT Web HTTP/SSE bridging, hooks, and weekly lint automations.

### 4. Verify your installation

```bash
cd ~/agentic-brain && npm test
# Expected: 76/76 tests passing, 0 failed (v2.5)
node scripts/setup.mjs doctor
```

---

## 🧩 Plugins & Universal Multi-LLM Setup

No single plugin file format works across every AI vendor — each harness defines its own manifest (and many MCP clients have no plugin system). **Agentic-Brain** keeps **one zero-dependency MCP core (`src/server.mjs`)** and packages it for every ecosystem:

| Client / Ecosystem | Install Method | Transport | Notes |
| :--- | :--- | :---: | :--- |
| **Claude Code** | **Native Plugin** ([`plugins/claude-code/`](plugins/claude-code/README.md) + marketplace) or `setup.mjs --client claude-code` | `stdio` | MCP + `SessionStart` + `PreToolUse` read-guard + `PreCompact` + Skill |
| **OpenAI Codex** | **Native Plugin** ([`plugins/codex/`](plugins/codex/README.md) + marketplace) or `setup.mjs --client codex` | `stdio` | MCP + `SessionStart` + `PreCompact` + Skill (trust hooks in `/hooks`) |
| **Antigravity (App / IDE / CLI)** | **Native Plugin** ([`plugins/antigravity/`](plugins/antigravity/README.md)) or `setup.mjs --client antigravity` | `stdio` | Root `plugin.json` + `mcp_config.json` + `hooks.json` + Rule + Skill |
| **Claude Desktop** | `setup.mjs --client claude-desktop` | `stdio` | `claude_desktop_config.json` |
| **Gemini CLI** | `setup.mjs --client gemini-cli` | `stdio` | `~/.gemini/settings.json` + `~/.gemini/GEMINI.md` |
| **Grok CLI / Grok Build** | `setup.mjs --client grok` | `stdio` | `~/.grok/config.toml` |
| **Cursor** | `setup.mjs --client cursor` | `stdio` | `~/.cursor/mcp.json` |
| **Windsurf** | `setup.mjs --client windsurf` | `stdio` | `~/.codeium/windsurf/mcp_config.json` |
| **VS Code (Copilot / Cline / Roo)** | `setup.mjs --client vscode` | `stdio` | `.vscode/mcp.json` (`servers`) |
| **OpenCode** | `setup.mjs --client opencode` | `stdio` | `~/.config/opencode/opencode.json` (`mcp`) |
| **ChatGPT Web / Business / Enterprise** | HTTP / SSE bridge | HTTP / SSE | `supergateway` (`streamableHttp` + `--apiKey`) or `mcp-proxy` + HTTPS tunnel |
| **Orca (Multi-Bot)** | Global agent inheritance | `stdio` | Shares 1 MCP server + 1 vault across Claude, Gemini/Antigravity, and Codex |

> All 3 native plugins and marketplace catalogs are rendered from one source of truth via `npm run render-plugins` and drift-checked by `npm run check-plugins` (and `npm test`). See [`plugins/README.md`](plugins/README.md).

---

## 🛠️ Exposed MCP Tools (4 Tools · ~667 Tokens)

The entire server exposes **only 4 tightly scoped tools** (`2,668 chars` / `~667 tokens` total JSON Schema), with MCP `2025-11-25` `ToolAnnotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), `additionalProperties: false`, and compact `initialize.instructions` (`245 chars` / `~62 tokens`):

| Tool | Annotations | Purpose & Key Arguments |
| :--- | :--- | :--- |
| **`brain_index`** | `readOnly` · `idempotent` | **Layer 0 Discovery & Vault Lint.** Reads `_INDEX.md` with `hash`, lists files under `subpath`, or runs single-pass $O(N)$ `mode="lint"` (line budgets, broken `[[wikilinks]]`, unindexed projects, missing frontmatter, stale active projects >30d, orphan notes, `expired_notes`, `stale_notes`, and `code_stale` / `source_unknown` via `source_files`). |
| **`brain_read`** | `readOnly` · `idempotent` | **Layer 1 & 2 Surgical Reading.** `bootstrap_project` (loads `00-MOC.md` + `01-Active-Context.md` in 1 call), `path` (supports relative paths & `[[wikilinks]]`), `outline=true` (headings + line numbers only), `section` (extracts 1 heading block), `start_line`/`end_line`, `max_chars` read budget (default `12000`), and `with_links=true` (outgoing + backlinks). |
| **`brain_search`** | `readOnly` · `idempotent` | **Layer 2 Ranked Lookup.** Pure-Node **BM25** ($k_1=1.5, b=0.75$) with title/tag/heading/body boosts, YAML frontmatter `tag` filter, automatic multiline regex detection (`^`, `$`, `\|`), stale/expired demotion (`×0.6`) with `[stale]`/`[expired]` markers, `subpath` scoping, `include_archive`, `max_matches`, and `max_per_file`. |
| **`brain_write`** | `write` · `closedWorld` | **Guarded Persistence.** `mode`: `overwrite`, `append`, or strict unambiguous `patch` (rejects 0 or >1 matches + automatic LF/CRLF normalization), atomic `.tmp` write with Windows retries, `expected_hash` optimistic lock, `touch_updated=true`, 12-rule secret blocking, and up to 3 `similar_existing_pages` anti-duplication hints when creating a new note. |

---

## 🏗️ How It Works — 3-Layer Progressive Disclosure

```mermaid
flowchart LR
    A["AI Agent Session"] --> L0["Layer 0: Discovery & Health<br/>brain_index (~284 tokens)<br/>_INDEX.md / mode='lint'"]
    L0 --> L1["Layer 1: Project Bootstrap<br/>brain_read(bootstrap_project)<br/>00-MOC + 01-Active-Context (~1,710 tokens)"]
    L1 -->|"On demand only"| L2["Layer 2: Surgical Drill-Down<br/>brain_search (BM25 / tag / regex)<br/>brain_read (outline / section / lines / [[wikilinks]])"]
    L2 --> W["Guarded Persistence<br/>brain_write (atomic + expected_hash + secret guard)"]
```

```text
Agentic-Brain/
├── llms.txt                          # Global agent manifesto
├── _INDEX.md                         # Layer 0: catalog of all active projects
├── 00-System/
│   ├── Protocol.md                   # Reading, compaction & security rules
│   └── Templates/                    # 7 standardized Markdown + YAML templates
├── 01-Projects/
│   └── <project-slug>/               # Isolated per-project memory
│       ├── 00-MOC.md                 # Layer 1 (<= 60 lines): map + executive brief
│       ├── 01-Active-Context.md      # Layer 1 (<= 100 lines): live working state
│       ├── 02-Architecture.md        # Layer 2 (<= 150 lines): stack, layout, commands
│       ├── 03-Decisions.md           # Layer 2: numbered ADRs
│       ├── 04-Progress.md            # Layer 2: dated milestones (YYYY-MM-DD)
│       └── 05-Sessions/              # Layer 2: long investigations & catalogs
├── 02-Knowledge/                     # Layer 2: cross-project Preferences, Patterns & Stack
└── 03-Archive/                       # Closed projects (excluded from default search)
```

---

## 🧠 Why No Vector Database? (By Design)

A common question is: *"Should we add a vector database to make retrieval faster and smarter?"*  
**Not out of the box — and that is a deliberate, research-backed architectural decision.**

### 1. Project Segregation Already Solves ~90% of Scaling
Because every project is isolated under `01-Projects/<slug>/` and closed projects move to `03-Archive/` (skipped by default), day-to-day agent calls stay bounded even if your vault grows to **30+ projects (500+ notes)**:
- **Layer 0 (`_INDEX.md`)** grows by only 1 line per project (~500 tokens even with 30 projects).
- **Layer 1 (`00-MOC.md` + `01-Active-Context.md`)** remains **$O(1)$ constant** (<= 160 lines total).
- **Layer 2** searches can be scoped directly with `subpath: "01-Projects/<slug>"`.

### 2. What Modern Memory Benchmarks (LoCoMo, LongMemEval, BEIR) Show
- **Pure Vector RAG fails on chronological/coding memory:** On LoCoMo and LongMemEval, raw cosine-similarity pipelines drop **25–30% accuracy** on temporal updates and multi-hop reasoning (knowing *which* ADR superseded an older decision) and miss exact identifiers, error codes, slugs, and tags.
- **Markdown + `[[wikilinks]]` must always remain the Source of Truth:** Leading production coding-agent memory stacks (`basic-memory`, `qmd`, `engram`, Claude Code workflows) decouple storage from indexing — human-readable, Git-diffable Markdown is the permanent record, and any database (SQLite FTS5 or vector) is strictly a **disposable, rebuildable cache**.
- **Speed vs. Recall trade-off:** On small-to-medium vaults (`< 80–100 notes`), local embeddings add **50–200 ms per query** (plus **1–4 s cold start** and **~200 MB RAM** for in-process ONNX), making the server *heavier and slower* rather than faster.

### 3. Scaling Matrix & Objective Upgrade Triggers

Rather than adding premature complexity, Agentic-Brain defines **3 clear scaling tiers** with objective thresholds:

| Tier / Architecture | Latency (Large Cloud Vault) | Retrieval Recall | Footprint & Deps | Recommended When |
| :--- | :--- | :--- | :--- | :--- |
| **Tier 1 — Current v2.5** *(3-Layer Markdown + BM25 + `outline`/`section` + `[[wikilinks]]` + freshness lint)* | Fast inside 1 project; tens of ms up to ~100–500 notes | **Very high** for segregated projects & technical terms | **Zero deps** (Node >= 18), `< 40 ms` boot, `~20 MB RAM` | **Default (< ~2,000 notes / < 20 MB)** — optimal cost/benefit today |
| **Tier 2 — Future (Opt-in)** *(Local `node:sqlite` `FTS5` incremental cache outside cloud sync)* | **< 10 ms** *(avoids repeated Drive I/O at scale)* | High (adds FTS5 stemming, phrases & prefix matching) | **Still zero npm deps** (Node 22.5+/24 built-in), `~25 MB RAM` | **Trigger 1:** Vault > ~2,000 notes / 20 MB or measured `brain_search` > 200 ms |
| **Tier 3 — Planned v3 (Opt-in)** *(Hybrid `FTS5` + Vector + RRF via Ollama / ONNX / API)* | **20–150 ms** (bounded by embedding generation) | **Maximum (~88–92%)** across synonyms & bilingual PT/EN notes | Optional pluggable embedder (`AGENTIC_BRAIN_EMBEDDER`) | **Trigger 2:** > 150–200+ notes with large `05-Sessions/` or `02-Knowledge/` where synonym lookups miss older notes |

> **Zero-code tip for maximum accuracy right now:** Add **3–5 consistent YAML frontmatter `tags`** to every note and scope searches with `subpath: "01-Projects/<slug>"`. That alone extends Tier 1 remarkably far with zero added complexity.

---

## ⚙️ Configuration & Environment Variables

| Variable / Argument | Default | Description |
| :--- | :--- | :--- |
| `AGENTIC_BRAIN_VAULT` | — | Vault path (highest priority; **1st**). |
| CLI arg `argv[2]` | — | Optional positional vault path (**2nd**). |
| `config.json` | — | `vaultPath`, `externalGitDir`, `repos` (slug → local repo) in `%APPDATA%\agentic-brain\` (Windows) or `$XDG_CONFIG_HOME` / `~/.config/agentic-brain/` (**3rd**). `AGENTIC_BRAIN_CONFIG` overrides the file path. |
| Fallback | `~/Agentic-Brain` | Used when none of the above is set (**4th**). Server and hooks share the same resolution. |
| `AGENTIC_BRAIN_GIT_DIR` | `~/.agentic-brain-git` | External Git metadata directory used by `scripts/brain-snapshot.{ps1,sh}` (keeps `.git/` out of Google Drive / OneDrive). |

## ✨ What's New in v2.5

- **Portable config + `scripts/setup.mjs`**: shared `resolveVault()` (`AGENTIC_BRAIN_VAULT` → `argv[2]` → `config.json` → `~/Agentic-Brain`) across server and hooks; `node scripts/setup.mjs doctor` checks vault origin, Node version, double MCP wiring, read-guard alignment, external Git, and `.git/` inside cloud vaults; `--plan` previews and `--apply` updates idempotently with timestamped backups.
- **Anti-duplication (`similar_existing_pages`)**: when `brain_write` creates a *new* note, it appends up to 3 BM25-ranked similar pages (`path`, `title`, `score`) from the same project or `02-Knowledge/`.
- **Freshness & code-drift checks**: frontmatter `expires_at: YYYY-MM-DD` and `status: stale` report `expired_notes` / `stale_notes` in `lint` and rank down (`×0.6`) with `[stale]` / `[expired]` tags in `brain_search`; `source_files` (`path` + `commit`) checks git drift in `lint`-only `code_stale` (unresolvable repos report `source_unknown`, never false positives).
- **Conditional `SessionStart` hook**: `templates/hooks/agentic-brain-session-start.cjs` injects a 2–3 line L1 bootstrap hint *only* when `cwd` matches an active project in `_INDEX.md` (**0 tokens** in unrelated repos).
- **3 native plugins + universal `--client` installer**: [`plugins/claude-code/`](plugins/claude-code/README.md) + marketplace, [`plugins/codex/`](plugins/codex/README.md) + marketplace, [`plugins/antigravity/`](plugins/antigravity/README.md), synced via `scripts/render-plugins.mjs --check`, plus `scripts/setup.mjs setup --client <name>` for 10 MCP clients — while keeping the MCP schema untouched (**4 tools, 2,668 chars / ~667 tokens**).

---

## 🔒 Architecture & Security Highlights

- **Strict vault confinement:** `safeResolve()` normalizes `/` and `\`, blocks traversal (`..`), Windows drive/UNC escapes, null bytes, and resolves symlinks/NTFS junctions via `fs.realpathSync()` (including dangling symlinks).
- **12-rule secret guard:** Blocks PEM private keys, OpenAI/Anthropic/GitHub/AWS/Google/Slack/Stripe/Supabase keys, 3-part JWTs, database URLs with embedded passwords, and `.env`/YAML/JSON secret assignments — while safely allowing Markdown prose (`## Secret: Architecture`) and placeholders (`<YOUR_KEY>`, `changeme`, `${TOKEN}`).
- **Crash-safe & multi-agent writes:** Atomic `.tmp` → `renameSync` (with Windows/Google Drive lock retries) + `expected_hash` optimistic locking + unambiguous `patch` with LF/CRLF preservation.
- **Cloud-safe Git versioning:** External `--git-dir` + `--work-tree` helper scripts (`scripts/brain-snapshot.ps1` and `scripts/brain-snapshot.sh`) with a built-in guard refusing to run if `.git/` exists inside a synced vault.

---

## 📚 Documentation

| Document | Language | What's Inside |
| :--- | :---: | :--- |
| **[plugins/README.md](plugins/README.md)** | 🇺🇸 EN | Native plugins for Claude Code, Codex, and Antigravity + 1-command `setup.mjs --client` matrix and drift check. |
| **[README.pt-BR.md](docs/README.pt-BR.md)** | 🇧🇷 PT-BR | Complete Portuguese companion README (appendix). |
| **[INSTALLATION.md](docs/INSTALLATION.md)** | 🇧🇷 PT-BR | Copy-paste setup for all 12 clients (Claude, Gemini, Antigravity, Codex, ChatGPT HTTP/SSE, Grok, Cursor, Windsurf, VS Code, OpenCode, and **Orca Global vs. Per-Bot** + weekly lint automation). |
| **[USAGE_EXAMPLES.md](docs/USAGE_EXAMPLES.md)** | 🇧🇷 PT-BR | 8 end-to-end workflows (user prompt → MCP JSON call → expected response). |
| **[BENCHMARKS.md](docs/BENCHMARKS.md)** | 🇧🇷 PT-BR | Detailed token & latency measurements, Orca deduplication impact, and monthly savings projections. |
| **[ARCHITECTURE.md](docs/ARCHITECTURE.md)** | 🇧🇷 PT-BR | Deep dive into `src/server.mjs` + `src/lib/*`, MCP 2025-11-25 compliance, BM25 ranking, security layers, and external Git design. |

---

## 🧪 Testing & Development

```bash
# Run the full automated suite (isolated temp vaults, never mutates your real vault)
npm test

# Inspect local environment, vault resolution, hooks & double-wiring (read-only)
node scripts/setup.mjs doctor

# Preview portable config or wire any supported client without modifying files (add --apply to write)
node scripts/setup.mjs --plan
node scripts/setup.mjs setup --client cursor --vault ~/Agentic-Brain --plan

# Verify all 3 plugin bundles and marketplace catalogs are in sync
npm run check-plugins

# Create a fresh local vault
node scripts/init-vault.mjs ~/Agentic-Brain

# External Git snapshot (Windows PowerShell / Linux & macOS Bash)
./scripts/brain-snapshot.ps1 status
./scripts/brain-snapshot.sh status
```

**Troubleshooting tips:**
- **New MCP config not showing up?** Restart open agent sessions (Claude Code, Codex, Antigravity, Cursor) so they reload `tools/list`.
- **Google Drive / OneDrive sync conflicts?** Keep `.git/` outside the synced folder using `scripts/brain-snapshot.{ps1,sh}`, and avoid editing the exact same note manually in Obsidian while an agent is writing to it.

---

## 📄 License

Released under the **[MIT License](LICENSE)**. Contributions, issues, and PRs are welcome!
