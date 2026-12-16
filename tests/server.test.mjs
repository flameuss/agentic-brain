import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  safeResolve,
  shortHash,
  walkVaultFiles,
  parseFrontmatter,
  extractWikilinks,
  resolveWikilink,
  findBacklinks,
} from "../src/lib/vault.mjs";
import { handleRead } from "../src/lib/reader.mjs";
import { handleSearch } from "../src/lib/search.mjs";
import { SECRET_PATTERNS, detectSecret, handleWrite } from "../src/lib/writer.mjs";
import { handleIndex } from "../src/lib/lint.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_PATH = path.resolve(__dirname, "..", "src", "server.mjs");
const INIT_VAULT_SCRIPT = path.resolve(__dirname, "..", "scripts", "init-vault.mjs");
const ANTIGRAVITY_GUARD_HOOK = path.resolve(
  __dirname,
  "..",
  "templates",
  "hooks",
  "antigravity-read-guard.cjs"
);
const CLAUDE_GUARD_HOOK = path.resolve(
  __dirname,
  "..",
  "templates",
  "hooks",
  "claude-read-guard.cjs"
);

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeRel(root, relPath, content) {
  const full = path.join(root, ...relPath.split("/"));
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
  return full;
}

function localToday() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function daysAgoIso(days) {
  const d = new Date(Date.now() - days * 86_400_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Helper to manage a spawned MCP server over JSON-RPC stdio.
 */
class McpStdioClient {
  constructor(vaultDir) {
    this.proc = spawn(process.execPath, [SERVER_PATH, vaultDir], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, AGENTIC_BRAIN_VAULT: "" },
    });
    this.stderr = "";
    this.buffer = "";
    this.queue = [];
    this.waiters = [];

    this.proc.stderr.on("data", (chunk) => {
      this.stderr += chunk.toString("utf8");
    });

    this.proc.stdout.on("data", (chunk) => {
      this.buffer += chunk.toString("utf8");
      let nl;
      while ((nl = this.buffer.indexOf("\n")) !== -1) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1);
        if (!line) continue;
        const parsed = JSON.parse(line);
        if (this.waiters.length > 0) {
          const resolve = this.waiters.shift();
          resolve(parsed);
        } else {
          this.queue.push(parsed);
        }
      }
    });
  }

  sendRaw(line) {
    this.proc.stdin.write(line + "\n");
  }

  send(obj) {
    this.sendRaw(JSON.stringify(obj));
  }

  nextMessage(timeoutMs = 5000) {
    if (this.queue.length > 0) {
      return Promise.resolve(this.queue.shift());
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.indexOf(onMsg);
        if (idx !== -1) this.waiters.splice(idx, 1);
        reject(new Error(`Timed out waiting for MCP response. stderr=${this.stderr}`));
      }, timeoutMs);
      const onMsg = (msg) => {
        clearTimeout(timer);
        resolve(msg);
      };
      this.waiters.push(onMsg);
    });
  }

  async request(id, method, params) {
    const payload = { jsonrpc: "2.0", id, method };
    if (params !== undefined) payload.params = params;
    this.send(payload);
    return this.nextMessage();
  }

  async close() {
    if (this.proc.exitCode !== null) return;
    this.proc.stdin.end();
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        this.proc.kill();
        resolve();
      }, 2000);
      this.proc.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
}

/* =========================================================================
 * 1. src/lib/vault.mjs
 * ========================================================================= */
describe("src/lib/vault.mjs", () => {
  let tmpVault;
  let outsideDir;

  before(() => {
    tmpVault = makeTempDir("ab-vault-");
    outsideDir = makeTempDir("ab-outside-");
    writeRel(outsideDir, "secret.md", "outside secret");

    writeRel(tmpVault, "_INDEX.md", "---\ntitle: Index\n---\n[[Alpha]]\n");
    writeRel(tmpVault, "00-System/Templates/Note.md", "---\ntitle: Tpl\n---\n[[Alpha]]\n");
    writeRel(tmpVault, "01-Projects/alpha/00-MOC.md", "---\ntitle: Alpha MOC\n---\nSee [[Note]] and [[Deep|Alias]] and [[02-Knowledge/Shared\\|Pipe Label]].\n");
    writeRel(tmpVault, "01-Projects/alpha/Note.md", "---\ntitle: Active Note\n---\nBody\n");
    writeRel(tmpVault, "01-Projects/alpha/Deep.md", "---\ntitle: Deep Note\n---\nBack to [[01-Projects/alpha/00-MOC#Overview]].\n");
    writeRel(tmpVault, "02-Knowledge/Shared.md", "---\ntitle: Shared\n---\nLinks [[Alpha MOC]] and [[01-Projects/alpha/Note]].\n");
    writeRel(tmpVault, "03-Archive/Old.md", "---\ntitle: Old\n---\nLinks [[01-Projects/alpha/Note]].\n");
    writeRel(tmpVault, "03-Archive/Note.md", "---\ntitle: Archived Note\n---\nArchived copy\n");
    writeRel(tmpVault, ".obsidian/workspace.md", "ignored obsidian md");
    writeRel(tmpVault, ".git/HEAD.md", "ignored git md");
    writeRel(tmpVault, "node_modules/pkg/readme.md", "ignored node_modules");
    writeRel(tmpVault, "notes.txt", "plain text");
    writeRel(tmpVault, "image.png", "binary-ish");

    // Create junction / symlink escaping vault
    const linkType = process.platform === "win32" ? "junction" : "dir";
    fs.symlinkSync(outsideDir, path.join(tmpVault, "escape-link"), linkType);

    // Create internal junction / symlink staying inside vault
    fs.symlinkSync(
      path.join(tmpVault, "02-Knowledge"),
      path.join(tmpVault, "internal-link"),
      linkType
    );
  });

  after(() => {
    // Remove junctions/symlinks safely before recursive delete
    for (const name of ["escape-link", "internal-link"]) {
      const p = path.join(tmpVault, name);
      try {
        fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
    fs.rmSync(tmpVault, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  });

  it("safeResolve normalizes slashes and resolves paths inside vault", () => {
    const a = safeResolve(tmpVault, "01-Projects\\alpha/00-MOC.md");
    const b = safeResolve(tmpVault, "/01-Projects/alpha/00-MOC.md");
    assert.equal(a, path.join(tmpVault, "01-Projects", "alpha", "00-MOC.md"));
    assert.equal(b, a);
    assert.equal(safeResolve(tmpVault, ""), path.resolve(tmpVault));
  });

  it("safeResolve blocks traversal, drive paths, UNC paths, and null bytes", () => {
    assert.throws(() => safeResolve(tmpVault, "../outside.md"), /escapes/i);
    assert.throws(() => safeResolve(tmpVault, "01-Projects/../../outside.md"), /escapes/i);
    assert.throws(() => safeResolve(tmpVault, "C:\\Windows\\System32"), /escapes/i);
    assert.throws(() => safeResolve(tmpVault, "D:foo.md"), /escapes/i);
    assert.throws(() => safeResolve(tmpVault, "\\\\server\\share\\file.md"), /escapes/i);
    assert.throws(() => safeResolve(tmpVault, "//server/share/file.md"), /escapes/i);
    assert.throws(() => safeResolve(tmpVault, "good.md\0.txt"), /null byte/i);
  });

  it("safeResolve blocks NTFS junction/symlink escape while allowing internal link", () => {
    assert.throws(
      () => safeResolve(tmpVault, "escape-link"),
      /symlink\/junction/i
    );
    assert.throws(
      () => safeResolve(tmpVault, "escape-link/secret.md"),
      /symlink\/junction/i
    );
    assert.throws(
      () => safeResolve(tmpVault, "escape-link/nonexistent/new.md"),
      /symlink\/junction/i
    );

    // Internal link pointing inside the vault should succeed
    const internal = safeResolve(tmpVault, "internal-link/Shared.md");
    assert.ok(internal.endsWith(path.join("internal-link", "Shared.md")));
  });

  it("shortHash returns 8 lowercase hex chars of UTF-8 SHA-256", () => {
    const sample = "Agentic-Brain v2 — café";
    const expected = crypto.createHash("sha256").update(sample, "utf8").digest("hex").slice(0, 8);
    assert.equal(shortHash(sample), expected);
    assert.match(shortHash(sample), /^[0-9a-f]{8}$/);
  });

  it("walkVaultFiles skips .obsidian, .git, node_modules, 03-Archive and returns empty for subpath=.obsidian", () => {
    const defaultFiles = walkVaultFiles(tmpVault).map((f) => f.relPath);
    assert.ok(defaultFiles.includes("_INDEX.md"));
    assert.ok(defaultFiles.includes("notes.txt"));
    assert.ok(!defaultFiles.includes("image.png"));
    assert.ok(!defaultFiles.some((p) => p.startsWith(".obsidian/")));
    assert.ok(!defaultFiles.some((p) => p.startsWith(".git/")));
    assert.ok(!defaultFiles.some((p) => p.startsWith("node_modules/")));
    assert.ok(!defaultFiles.some((p) => p.startsWith("03-Archive/")));

    // Sorted order check
    const sorted = [...defaultFiles].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    assert.deepEqual(defaultFiles, sorted);

    // Explicit subpath=".obsidian" returns empty list (ignored)
    assert.deepEqual(walkVaultFiles(tmpVault, { subpath: ".obsidian" }), []);
    assert.deepEqual(walkVaultFiles(tmpVault, { subpath: ".git" }), []);

    // includeArchive: true includes 03-Archive
    const withArchive = walkVaultFiles(tmpVault, { includeArchive: true }).map((f) => f.relPath);
    assert.ok(withArchive.includes("03-Archive/Old.md"));

    // subpath starting with 03-Archive allows walking archive
    const archiveSub = walkVaultFiles(tmpVault, { subpath: "03-Archive" }).map((f) => f.relPath);
    assert.ok(archiveSub.includes("03-Archive/Old.md"));
  });

  it("parseFrontmatter supports LF, CRLF, inline tags, multiline tags, quoted strings, and no frontmatter", () => {
    const lfDoc = [
      "---",
      'title: "Quoted: Title"',
      "status: active # inline comment",
      'tags: [alpha, "beta, two", \'gamma\']',
      "updated: 2026-12-09",
      "---",
      "# Body LF",
    ].join("\n");
    const parsedLf = parseFrontmatter(lfDoc);
    assert.equal(parsedLf.hasFrontmatter, true);
    assert.equal(parsedLf.data.title, "Quoted: Title");
    assert.equal(parsedLf.data.status, "active");
    assert.deepEqual(parsedLf.data.tags, ["alpha", "beta, two", "gamma"]);
    assert.equal(parsedLf.data.updated, "2026-12-09");
    assert.equal(parsedLf.body, "# Body LF");

    const crlfDoc = [
      "\uFEFF---  ",
      "title: 'Single''s Quote'",
      "tags:",
      "  - backend",
      "  - nextjs",
      "---  ",
      "Line 1",
    ].join("\r\n");
    const parsedCrlf = parseFrontmatter(crlfDoc);
    assert.equal(parsedCrlf.hasFrontmatter, true);
    assert.equal(parsedCrlf.data.title, "Single's Quote");
    assert.deepEqual(parsedCrlf.data.tags, ["backend", "nextjs"]);
    assert.equal(parsedCrlf.body, "Line 1");

    const plain = "# No Frontmatter\nHello";
    const parsedPlain = parseFrontmatter(plain);
    assert.equal(parsedPlain.hasFrontmatter, false);
    assert.deepEqual(parsedPlain.data, {});
    assert.equal(parsedPlain.body, plain);
  });

  it("extractWikilinks ignores fenced/inline code and handles aliases, anchors, and escaped table pipes", () => {
    const md = [
      "Normal [[Alpha]], duplicate [[Alpha|Second Label]], anchor [[Beta#Section 1]].",
      "| Col | Link |",
      "| --- | --- |",
      "| 1 | [[02-Knowledge/Shared\\|Shared Label]] |",
      "Inline code `[[InlineIgnored]]` and double ``[[AlsoIgnored]]`` but [[AfterInline]].",
      "```markdown",
      "[[FencedIgnored]]",
      "```",
      "~~~",
      "[[TildeFencedIgnored]]",
      "~~~",
      "[[Final#Top|Pretty]]",
    ].join("\n");

    const links = extractWikilinks(md);
    assert.deepEqual(links, [
      "Alpha",
      "Beta",
      "02-Knowledge/Shared",
      "AfterInline",
      "Final",
    ]);
  });

  it("resolveWikilink resolves exact, case-insensitive, and basename prioritizing active notes over Templates/Archive", () => {
    assert.equal(
      resolveWikilink(tmpVault, "01-projects/alpha/00-moc"),
      "01-Projects/alpha/00-MOC.md"
    );
    assert.equal(
      resolveWikilink(tmpVault, "[[02-Knowledge/Shared\\|Label]]"),
      "02-Knowledge/Shared.md"
    );
    // "Note" exists in 01-Projects/alpha/Note.md, 00-System/Templates/Note.md, and 03-Archive/Note.md
    assert.equal(
      resolveWikilink(tmpVault, "Note"),
      "01-Projects/alpha/Note.md"
    );
    // Archive note still resolves by default
    assert.equal(resolveWikilink(tmpVault, "Old"), "03-Archive/Old.md");
    assert.equal(resolveWikilink(tmpVault, "Old", { includeArchive: false }), null);
    assert.equal(resolveWikilink(tmpVault, "DoesNotExist"), null);
  });

  it("findBacklinks finds active notes linking to target and excludes archive/self", () => {
    const backlinks = findBacklinks(tmpVault, "01-Projects/alpha/Note.md");
    assert.deepEqual(backlinks, [
      "01-Projects/alpha/00-MOC.md",
      "02-Knowledge/Shared.md",
    ]);
    // 03-Archive/Old.md links to Note.md, but must be excluded
    assert.ok(!backlinks.includes("03-Archive/Old.md"));
  });
});

/* =========================================================================
 * 2. src/lib/reader.mjs
 * ========================================================================= */
describe("src/lib/reader.mjs", () => {
  let tmpVault;

  before(() => {
    tmpVault = makeTempDir("ab-reader-");

    writeRel(
      tmpVault,
      "01-Projects/demo/00-MOC.md",
      "---\ntitle: Demo MOC\n---\n# Demo MOC\nSee [[01-Active-Context]] and [[MissingNote]].\n"
    );
    writeRel(
      tmpVault,
      "01-Projects/demo/01-Active-Context.md",
      "---\ntitle: Demo Active\nstatus: active\n---\n# Active Context\nCurrent focus.\n"
    );

    const longBodyLines = [];
    for (let i = 1; i <= 60; i++) {
      longBodyLines.push(`Paragraph line ${i}: ${"x".repeat(40)} linking [[00-MOC]].`);
    }

    const richNote = [
      "---",
      "title: Rich Note",
      "---",
      "# Main Heading",
      "Intro text linking [[01-Projects/demo/00-MOC]] and [[GhostLink]].",
      "```markdown",
      "# Fake Heading Inside Fence",
      "```",
      "## Architecture",
      "Arch line 1",
      "### Sub Architecture",
      "Sub arch detail",
      "## Operations",
      "Ops line 1",
      ...longBodyLines,
    ].join("\n");

    writeRel(tmpVault, "02-Knowledge/Rich-Note.md", richNote);
    writeRel(
      tmpVault,
      "02-Knowledge/Referrer.md",
      "---\ntitle: Referrer\n---\nPoints to [[Rich-Note]].\n"
    );
  });

  after(() => {
    fs.rmSync(tmpVault, { recursive: true, force: true });
  });

  it("bootstrap_project loads MOC + Active Context with hashes and rejects invalid slugs", () => {
    const out = handleRead(tmpVault, { bootstrap_project: "demo" });
    assert.match(out, /=== 01-Projects\/demo\/00-MOC\.md \[hash:[0-9a-f]{8}\] ===/);
    assert.match(out, /=== 01-Projects\/demo\/01-Active-Context\.md \[hash:[0-9a-f]{8}\] ===/);
    assert.ok(out.includes("Current focus."));

    assert.throws(() => handleRead(tmpVault, { bootstrap_project: "../etc" }), /Invalid project slug/);
    assert.throws(() => handleRead(tmpVault, { bootstrap_project: "a/b" }), /Invalid project slug/);
    assert.throws(() => handleRead(tmpVault, { bootstrap_project: "a\\b" }), /Invalid project slug/);
    assert.throws(() => handleRead(tmpVault, { bootstrap_project: "." }), /Invalid project slug/);
    assert.throws(() => handleRead(tmpVault, { bootstrap_project: "nonexistent" }), /Project not found/);
  });

  it("outline lists headings ignoring fences and is exempt from max_chars truncation", () => {
    const out = handleRead(tmpVault, {
      path: "02-Knowledge/Rich-Note.md",
      outline: true,
      max_chars: 500,
    });
    assert.match(out, /^\[Outline: 02-Knowledge\/Rich-Note\.md \| \d+ lines \| hash:[0-9a-f]{8}\]/);
    assert.ok(out.includes("L4: # Main Heading"));
    assert.ok(out.includes("L9: ## Architecture"));
    assert.ok(out.includes("L11: ### Sub Architecture"));
    assert.ok(out.includes("L13: ## Operations"));
    assert.ok(!out.includes("Fake Heading Inside Fence"));
    assert.ok(!out.includes("[Truncated"));
  });

  it("section extracts heading + subheadings until next sibling/parent heading and lists headings when missing", () => {
    const out = handleRead(tmpVault, {
      path: "02-Knowledge/Rich-Note.md",
      section: "architecture",
    });
    assert.match(out, /^\[Section "Architecture" Lines 9-12 of \d+ \| hash:[0-9a-f]{8}\]/);
    assert.ok(out.includes("9: ## Architecture"));
    assert.ok(out.includes("11: ### Sub Architecture"));
    assert.ok(out.includes("12: Sub arch detail"));
    assert.ok(!out.includes("## Operations"));

    assert.throws(
      () => handleRead(tmpVault, { path: "02-Knowledge/Rich-Note.md", section: "Nonexistent" }),
      (err) => {
        assert.match(err.message, /Section "Nonexistent" not found/);
        assert.match(err.message, /Available headings:/);
        assert.match(err.message, /## Architecture/);
        assert.match(err.message, /## Operations/);
        return true;
      }
    );
  });

  it("start_line/end_line returns inclusive numbered slice with short hash header", () => {
    const raw = fs.readFileSync(path.join(tmpVault, "02-Knowledge", "Rich-Note.md"), "utf8");
    const expectedHash = shortHash(raw);
    const out = handleRead(tmpVault, {
      path: "02-Knowledge/Rich-Note.md",
      start_line: 4,
      end_line: 6,
    });
    assert.ok(out.startsWith(`[Lines 4-6 of ${raw.split(/\r?\n/).length} | hash:${expectedHash}]`));
    assert.ok(out.includes("4: # Main Heading"));
    assert.ok(out.includes("6: ```markdown"));
    assert.ok(!out.includes("7: # Fake"));

    assert.throws(
      () => handleRead(tmpVault, { path: "02-Knowledge/Rich-Note.md", start_line: 9999 }),
      /exceeds file length/
    );
    assert.throws(
      () => handleRead(tmpVault, { path: "02-Knowledge/Rich-Note.md", start_line: 10, end_line: 5 }),
      /must be >= start_line/
    );
  });

  it("max_chars truncates at line boundary with notice, and with_links is preserved outside truncation", () => {
    const out = handleRead(tmpVault, {
      path: "[[Rich-Note]]",
      max_chars: 500,
      with_links: true,
    });

    assert.match(out, /^\[File: 02-Knowledge\/Rich-Note\.md \| \d+ lines \| hash:[0-9a-f]{8}\]/);
    assert.ok(out.includes("[Truncated at line boundary (max_chars=500,"));
    assert.ok(out.includes("Use outline=true, section, or start_line/end_line to read more.]"));

    // Links block must survive truncation completely
    const linksIdx = out.indexOf("--- Links ---");
    assert.ok(linksIdx > 0, "Expected --- Links --- block to be preserved");
    const linksSection = out.slice(linksIdx);
    assert.ok(linksSection.includes("Outgoing:"));
    assert.ok(linksSection.includes("01-Projects/demo/00-MOC.md"));
    assert.ok(linksSection.includes("GhostLink (broken)"));
    assert.ok(linksSection.includes("Backlinks: 02-Knowledge/Referrer.md"));
  });

  it("resolves [[wikilink]] paths and throws clearly on unresolved wikilink", () => {
    const out = handleRead(tmpVault, { path: "[[Referrer]]" });
    assert.match(out, /^\[File: 02-Knowledge\/Referrer\.md \| \d+ lines \| hash:[0-9a-f]{8}\]/);
    assert.throws(() => handleRead(tmpVault, { path: "[[NoSuchNote]]" }), /Wikilink not found/);
  });
});

/* =========================================================================
 * 3. src/lib/search.mjs
 * ========================================================================= */
describe("src/lib/search.mjs", () => {
  let tmpVault;

  before(() => {
    tmpVault = makeTempDir("ab-search-");

    // Doc 1: body-only mention of "quantum"
    writeRel(
      tmpVault,
      "02-Knowledge/body-only.md",
      "---\ntitle: Misc Notes\ntags: [general]\nupdated: 2026-10-01\n---\n# General\nThis mentions quantum once in body.\n"
    );

    // Doc 2: heading mention of "quantum"
    writeRel(
      tmpVault,
      "02-Knowledge/heading-hit.md",
      "---\ntitle: Notes\ntags: [general]\nupdated: 2026-10-02\n---\n## Quantum Pipeline\nDetails here.\n"
    );

    // Doc 3: title + tag + heading mention of "quantum" (should rank #1)
    writeRel(
      tmpVault,
      "02-Knowledge/quantum-guide.md",
      "---\ntitle: Quantum Architecture Guide\ntags: [quantum, architecture]\nupdated: 2026-12-08\n---\n# Quantum Architecture\nQuantum overview.\n"
    );

    // Doc 4: many matches for max_per_file cap + literal wikilink + CRLF endings
    const crlfLines = [
      "---",
      "title: CRLF Spec",
      "status: active",
      "tags: [architecture, ops]",
      "updated: 2026-12-09",
      "---",
      "## Section Alpha",
      "See [[00-MOC]] for overview.",
      "Line 1 repeatword",
      "Line 2 repeatword",
      "Line 3 repeatword",
      "Line 4 repeatword",
      "Line 5 repeatword",
      "Line 6 repeatword",
      "Literal [unclosed( bracket line",
    ].join("\r\n");
    writeRel(tmpVault, "01-Projects/crlf-proj/spec.md", crlfLines);

    // Doc 5: archive file
    writeRel(
      tmpVault,
      "03-Archive/legacy.md",
      "---\ntitle: Legacy Quantum\ntags: [legacy]\nupdated: 2025-01-01\n---\nLegacy archiveonlyterm note.\n"
    );
  });

  after(() => {
    fs.rmSync(tmpVault, { recursive: true, force: true });
  });

  it("ranks documents by BM25 with title/tag/heading bonuses over body-only matches", () => {
    const out = handleSearch(tmpVault, { query: "quantum", max_per_file: 1 });
    const lines = out.split("\n").slice(1);
    assert.equal(lines.length, 3);
    assert.ok(lines[0].startsWith("02-Knowledge/quantum-guide.md:"), `Expected quantum-guide first, got: ${lines[0]}`);
    assert.ok(lines[1].startsWith("02-Knowledge/heading-hit.md:"), `Expected heading-hit second, got: ${lines[1]}`);
    assert.ok(lines[2].startsWith("02-Knowledge/body-only.md:"), `Expected body-only third, got: ${lines[2]}`);
  });

  it("enforces max_per_file cap and max_matches cap", () => {
    const out = handleSearch(tmpVault, { query: "repeatword", max_per_file: 2 });
    const matchLines = out.split("\n").slice(1);
    assert.equal(matchLines.length, 2);
    assert.ok(out.startsWith("Matches (2 lines in 1 files, ranked):"));
  });

  it("supports tag-only listing sorted by updated descending", () => {
    const out = handleSearch(tmpVault, { tag: "#Architecture" });
    const rows = out.split("\n").slice(1);
    assert.equal(rows.length, 2);
    // 2026-12-09 (spec.md) before 2026-12-08 (quantum-guide.md)
    assert.ok(rows[0].startsWith("01-Projects/crlf-proj/spec.md |"));
    assert.ok(rows[1].startsWith("02-Knowledge/quantum-guide.md |"));
  });

  it("supports multiline regex ^##  and active$ on Windows CRLF files", () => {
    const headingRes = handleSearch(tmpVault, { query: "^## ", subpath: "01-Projects/crlf-proj" });
    assert.ok(headingRes.includes("01-Projects/crlf-proj/spec.md:7: ## Section Alpha"), headingRes);

    const endRes = handleSearch(tmpVault, { query: "active$", subpath: "01-Projects/crlf-proj" });
    assert.ok(endRes.includes("01-Projects/crlf-proj/spec.md:3: status: active"), endRes);
  });

  it("treats literal [[00-MOC]] as literal search (not regex character class)", () => {
    const out = handleSearch(tmpVault, { query: "[[00-MOC]]" });
    const rows = out.split("\n").slice(1);
    assert.equal(rows.length, 1);
    assert.ok(rows[0].includes("01-Projects/crlf-proj/spec.md:8: See [[00-MOC]] for overview."));
  });

  it("falls back to literal search on invalid regex without throwing", () => {
    const out = handleSearch(tmpVault, { query: "[unclosed(" });
    assert.ok(out.includes("01-Projects/crlf-proj/spec.md:15: Literal [unclosed( bracket line"));
  });

  it("excludes 03-Archive by default and includes when include_archive=true", () => {
    const without = handleSearch(tmpVault, { query: "archiveonlyterm" });
    assert.match(without, /^No matches for/);

    const withArch = handleSearch(tmpVault, { query: "archiveonlyterm", include_archive: true });
    assert.ok(withArch.includes("03-Archive/legacy.md:"));
  });

  it("throws when neither query nor tag is supplied", () => {
    assert.throws(() => handleSearch(tmpVault, {}), /Provide 'query' or 'tag'/);
  });
});

/* =========================================================================
 * 4. src/lib/writer.mjs
 * ========================================================================= */
describe("src/lib/writer.mjs", () => {
  let tmpVault;

  before(() => {
    tmpVault = makeTempDir("ab-writer-");
  });

  after(() => {
    fs.rmSync(tmpVault, { recursive: true, force: true });
  });

  it("blocks synthetic secrets (dynamically constructed) including env password, JWT, PEM, and connection string", () => {
    // All synthetic strings are built dynamically so no literal secret token exists in source
    const syntheticCases = [
      {
        label: "env_db_password",
        expected: "env_secret_assignment",
        value: ["DB_PASS", "WORD=", "p@ss#123456"].join(""),
      },
      {
        label: "jwt",
        expected: "jwt_token",
        value: [
          "eyJ", "hbGciOiJIUzI1NiJ9", ".",
          "eyJ", "zdWIiOiIxMjM0NTY3ODkwIn0", ".",
          "SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
        ].join(""),
      },
      {
        label: "pem",
        expected: "pem_private_key",
        value: ["-----BEGIN ", "RSA PRIVATE ", "KEY-----\nMIIEfake"].join(""),
      },
      {
        label: "conn_str",
        expected: "connection_string_password",
        value: ["postgres", "://", "admin", ":", "s3cr3tPass", "@db.local:5432/app"].join(""),
      },
      {
        label: "openai",
        expected: "openai_anthropic_key",
        value: ["sk", "-", "a1b2c3d4e5f6g7h8i9j0k1l2"].join(""),
      },
      {
        label: "context7",
        expected: "context7_key",
        value: ["ctx7", "sk-", "1234567890abcdef1234"].join(""),
      },
      {
        label: "github",
        expected: "github_token",
        value: ["ghp", "_", "A1b2C3d4E5f6G7h8I9j0K1l2"].join(""),
      },
      {
        label: "aws",
        expected: "aws_access_key",
        value: ["AKIA", "0123456789ABCDEF"].join(""),
      },
      {
        label: "google",
        expected: "google_api_key",
        value: ["AIza", "0123456789abcdef0123456789abcdef012"].join(""),
      },
      {
        label: "slack",
        expected: "slack_token",
        value: ["xoxb", "-", "1234567890-abcdef1234"].join(""),
      },
      {
        label: "stripe",
        expected: "stripe_live_key",
        value: ["sk_live", "_", "1234567890abcdef"].join(""),
      },
      {
        label: "supabase",
        expected: "supabase_token",
        value: ["sbp", "_", "1234567890abcdef1234"].join(""),
      },
    ];

    assert.ok(Array.isArray(SECRET_PATTERNS) && SECRET_PATTERNS.length >= 12);

    for (const tc of syntheticCases) {
      assert.equal(detectSecret(tc.value), tc.expected, `Failed secret detection for ${tc.label}`);
      assert.throws(
        () => handleWrite(tmpVault, { path: "blocked.md", content: `Note: ${tc.value}\n` }),
        /Blocked:.*secret/
      );
    }
    assert.equal(fs.existsSync(path.join(tmpVault, "blocked.md")), false);

    // Combined secret split across existing file + append must also be blocked
    const splitRel = "split-secret.md";
    handleWrite(tmpVault, { path: splitRel, content: "token: " + ["ghp", "_"].join("") });
    assert.throws(
      () =>
        handleWrite(tmpVault, {
          path: splitRel,
          mode: "append",
          content: "A1b2C3d4E5f6G7h8I9j0K1l2\n",
        }),
      /Blocked:.*resulting file appears to contain a secret/
    );

    // Unquoted YAML colon assignment with secret-like value must be blocked
    const yamlSecret = ["db_pass", "word: ", "p@ss#123456"].join("");
    assert.equal(detectSecret(yamlSecret), "env_secret_assignment");
  });

  it("allows safe Markdown prose and placeholders without false positives", () => {
    const safeDoc = [
      "---",
      "title: Auth Notes",
      "updated: 2026-01-01",
      "---",
      "## Secret: Architecture",
      "- Password: bcryptjs",
      "- Auth_Token: middleware",
      "API_KEY=<YOUR_KEY>",
      "DB_PASSWORD=changeme",
      "AUTH_TOKEN=${TOKEN}",
      "SECRET_KEY=your_secret_value",
      "ACCESS_KEY=placeholder_value",
      "PRIVATE_KEY=xxxxxxxxxxxx",
      "BEARER_TOKEN=redacted_token",
    ].join("\n");

    assert.equal(detectSecret(safeDoc), null);
    const res = handleWrite(tmpVault, { path: "safe-auth.md", content: safeDoc });
    assert.match(res, /^Wrote safe-auth\.md \(\d+ bytes \| hash:[0-9a-f]{8}\)\.$/);
  });

  it("enforces expected_hash match and rejects stale hash or missing file", () => {
    const rel = "hash-guard.md";
    const initial = "---\ntitle: Guard\nupdated: 2026-01-01\n---\nv1\n";
    handleWrite(tmpVault, { path: rel, content: initial });
    const h1 = shortHash(initial);

    // Non-existent file with expected_hash fails
    assert.throws(
      () => handleWrite(tmpVault, { path: "missing-guard.md", content: "x", expected_hash: "12345678" }),
      /does not exist/
    );

    // Wrong hash fails
    assert.throws(
      () => handleWrite(tmpVault, { path: rel, content: "v2", expected_hash: "00000000" }),
      /Hash mismatch/
    );

    // Matching hash succeeds
    const res = handleWrite(tmpVault, { path: rel, content: "v2\n", expected_hash: h1 });
    assert.ok(res.includes(`hash:${shortHash("v2\n")}`));
  });

  it("patch supports exact match, rejects missing target, and rejects ambiguous (>1) target", () => {
    const rel = "patch-test.md";
    handleWrite(tmpVault, {
      path: rel,
      content: "Alpha\nDUP\nBeta\nDUP\nUniqueTarget\n",
    });

    assert.throws(
      () => handleWrite(tmpVault, { path: rel, mode: "patch", target: "NotPresent", content: "X" }),
      /target text not found in file/
    );

    assert.throws(
      () => handleWrite(tmpVault, { path: rel, mode: "patch", target: "DUP", content: "X" }),
      /ambiguous patch: target occurs 2 times; include more surrounding context/
    );

    const res = handleWrite(tmpVault, {
      path: rel,
      mode: "patch",
      target: "UniqueTarget",
      content: "ReplacedTarget",
    });
    assert.match(res, /^Patched patch-test\.md/);
    assert.ok(fs.readFileSync(path.join(tmpVault, rel), "utf8").includes("ReplacedTarget"));
  });

  it("preserves CRLF on multi-line patch with LF target and on CRLF append", () => {
    const rel = "crlf-note.md";
    const initial = "Line A\r\nLine B\r\nLine C\r\n";
    writeRel(tmpVault, rel, initial);

    // Multi-line patch using LF target and LF replacement on CRLF file
    handleWrite(tmpVault, {
      path: rel,
      mode: "patch",
      target: "Line A\nLine B",
      content: "Line A1\nLine B1",
    });

    const afterPatch = fs.readFileSync(path.join(tmpVault, rel), "utf8");
    assert.equal(afterPatch, "Line A1\r\nLine B1\r\nLine C\r\n");

    // Append LF text to CRLF file -> converted to CRLF
    handleWrite(tmpVault, {
      path: rel,
      mode: "append",
      content: "Line D\nLine E\n",
    });
    const afterAppend = fs.readFileSync(path.join(tmpVault, rel), "utf8");
    assert.equal(afterAppend, "Line A1\r\nLine B1\r\nLine C\r\nLine D\r\nLine E\r\n");
  });

  it("touch_updated updates frontmatter date including trailing spaces on --- delimiters", () => {
    const today = localToday();

    // Existing updated with trailing spaces on ---
    const rel1 = "touch-trailing.md";
    const doc1 = "---   \r\ntitle: Trailing\r\nupdated: 2020-01-01\r\n---  \r\nBody\r\n";
    handleWrite(tmpVault, { path: rel1, content: doc1, touch_updated: true });
    const out1 = fs.readFileSync(path.join(tmpVault, rel1), "utf8");
    assert.ok(out1.includes(`updated: ${today}\r\n`), `Expected today's date in: ${JSON.stringify(out1)}`);
    assert.ok(!out1.includes("2020-01-01"));

    // Frontmatter without updated -> inserts updated
    const rel2 = "touch-insert.md";
    handleWrite(tmpVault, {
      path: rel2,
      content: "---\ntitle: NoUpdated\n---\nBody\n",
      touch_updated: true,
    });
    const out2 = fs.readFileSync(path.join(tmpVault, rel2), "utf8");
    assert.ok(out2.includes(`updated: ${today}\n`));

    // Empty frontmatter
    const rel3 = "touch-empty.md";
    handleWrite(tmpVault, {
      path: rel3,
      content: "---\n---\nBody\n",
      touch_updated: true,
    });
    const out3 = fs.readFileSync(path.join(tmpVault, rel3), "utf8");
    assert.ok(out3.includes(`---\nupdated: ${today}\n---\nBody\n`));
  });

  it("atomic write leaves zero .tmp-* files in directory", () => {
    const sub = "atomic-dir";
    handleWrite(tmpVault, { path: `${sub}/file.md`, content: "one\n" });
    handleWrite(tmpVault, { path: `${sub}/file.md`, mode: "append", content: "two\n" });
    handleWrite(tmpVault, { path: `${sub}/file.md`, mode: "patch", target: "one", content: "ONE" });

    const entries = fs.readdirSync(path.join(tmpVault, sub));
    assert.deepEqual(entries, ["file.md"]);
    assert.equal(entries.filter((n) => n.startsWith(".tmp-")).length, 0);
  });
});

/* =========================================================================
 * 5. src/lib/lint.mjs
 * ========================================================================= */
describe("src/lib/lint.mjs", () => {
  let cleanVault;
  let dirtyVault;

  before(() => {
    const today = localToday();
    cleanVault = makeTempDir("ab-lint-clean-");
    writeRel(
      cleanVault,
      "_INDEX.md",
      `---\ntitle: Index\nupdated: ${today}\n---\n# Index\n- [[01-Projects/alpha/00-MOC|alpha]]\n- [[02-Knowledge/Guide]]\n`
    );
    writeRel(
      cleanVault,
      "01-Projects/alpha/00-MOC.md",
      `---\ntitle: Alpha MOC\nupdated: ${today}\n---\n# Alpha\n- [[01-Projects/alpha/01-Active-Context]]\n- [[01-Projects/alpha/02-Architecture]]\n`
    );
    writeRel(
      cleanVault,
      "01-Projects/alpha/01-Active-Context.md",
      `---\ntitle: Active\nstatus: active\nupdated: ${today}\n---\n# Active\nWorking.\n`
    );
    writeRel(
      cleanVault,
      "01-Projects/alpha/02-Architecture.md",
      `---\ntitle: Arch\nupdated: ${today}\n---\n# Architecture\nClean.\n`
    );
    writeRel(
      cleanVault,
      "02-Knowledge/Guide.md",
      `---\ntitle: Guide\nupdated: ${today}\n---\n# Guide\nClean knowledge.\n`
    );
    writeRel(
      cleanVault,
      "02-Knowledge/Preferences.md",
      `---\ntitle: Preferences\nupdated: ${today}\n---\n# Prefs\nExcluded from orphan check.\n`
    );
    writeRel(
      cleanVault,
      "00-System/Templates/Tpl.md",
      "No frontmatter and [[BrokenTemplateLink]] ignored in templates.\n"
    );
    writeRel(cleanVault, ".obsidian/app.json", "{}");

    // Dirty vault triggering all 6 lint categories
    dirtyVault = makeTempDir("ab-lint-dirty-");
    const staleDate = daysAgoIso(45);
    writeRel(
      dirtyVault,
      "_INDEX.md",
      `---\ntitle: Index\nupdated: ${today}\n---\n- [[01-Projects/bigproj/00-MOC|bigproj]]\n`
    );

    // 1. line_budgets: 00-MOC.md > 60 lines
    const longMoc = [
      "---",
      "title: Big MOC",
      `updated: ${today}`,
      "---",
      "[[01-Projects/bigproj/01-Active-Context]]",
      "[[TotallyBrokenLink]]", // 2. broken_links
      ...Array.from({ length: 65 }, (_, i) => `Line ${i + 1}`),
    ].join("\n");
    writeRel(dirtyVault, "01-Projects/bigproj/00-MOC.md", longMoc);

    // 5. stale_projects: active & updated > 30 days ago + budget > 100
    const staleActiveLines = [
      "---",
      "title: Stale Active",
      "status: active",
      `updated: ${staleDate}`,
      "---",
      ...Array.from({ length: 102 }, (_, i) => `Active line ${i + 1}`),
    ].join("\n");
    writeRel(dirtyVault, "01-Projects/bigproj/01-Active-Context.md", staleActiveLines);

    // Budget > 150 on 02-Architecture.md
    const longArchLines = [
      "---",
      "title: Big Arch",
      `updated: ${today}`,
      "---",
      ...Array.from({ length: 152 }, (_, i) => `Arch line ${i + 1}`),
    ].join("\n");
    writeRel(dirtyVault, "01-Projects/bigproj/02-Architecture.md", longArchLines);

    // Paused project older than 30 days should NOT be flagged as stale
    writeRel(
      dirtyVault,
      "01-Projects/ghost-proj/01-Active-Context.md",
      `---\ntitle: Paused\nstatus: paused\nupdated: ${staleDate}\n---\nPaused work.\n`
    );

    // 3. unindexed_projects: 01-Projects/ghost-proj not in _INDEX.md
    writeRel(
      dirtyVault,
      "01-Projects/ghost-proj/00-MOC.md",
      `---\ntitle: Ghost\nupdated: ${today}\n---\nNot listed in _INDEX.\n`
    );

    // 4. missing_frontmatter + 6. orphan_notes
    writeRel(
      dirtyVault,
      "02-Knowledge/Orphan-No-FM.md",
      "# Orphan Without Frontmatter\nNobody links here.\n"
    );
    writeRel(dirtyVault, ".obsidian/secret.md", "hidden");
  });

  after(() => {
    fs.rmSync(cleanVault, { recursive: true, force: true });
    fs.rmSync(dirtyVault, { recursive: true, force: true });
  });

  it("clean vault returns Vault Lint: OK", () => {
    const out = handleIndex(cleanVault, { mode: "lint" });
    assert.match(out, /^Vault Lint: OK \(0 issues across \d+ markdown files\)\.$/);
  });

  it("dirty vault catches all 6 lint issue categories", () => {
    const out = handleIndex(dirtyVault, { mode: "lint" });
    assert.match(out, /^Vault Lint: \d+ issue\(s\) across \d+ markdown files:/);
    assert.ok(out.includes("[line_budgets]"), out);
    assert.ok(out.includes("01-Projects/bigproj/00-MOC.md:"), out);
    assert.ok(out.includes("01-Projects/bigproj/01-Active-Context.md:"), out);
    assert.ok(out.includes("01-Projects/bigproj/02-Architecture.md:"), out);
    assert.ok(out.includes("[broken_links]"), out);
    assert.ok(out.includes("[[TotallyBrokenLink]]"), out);
    assert.ok(out.includes("[unindexed_projects]"), out);
    assert.ok(out.includes("01-Projects/ghost-proj"), out);
    assert.ok(out.includes("[missing_frontmatter]"), out);
    assert.ok(out.includes("02-Knowledge/Orphan-No-FM.md"), out);
    assert.ok(out.includes("[stale_projects]"), out);
    assert.ok(out.includes("01-Projects/bigproj/01-Active-Context.md (updated:"), out);
    assert.ok(!out.includes("01-Projects/ghost-proj/01-Active-Context.md (updated:"), out);
    assert.ok(out.includes("[orphan_notes]"), out);
    assert.ok(out.includes("- 02-Knowledge/Orphan-No-FM.md"), out);
  });

  it("rejects explicit subpath='.obsidian' in both index and lint modes", () => {
    assert.throws(
      () => handleIndex(cleanVault, { mode: "index", subpath: ".obsidian" }),
      /Access denied: ignored directory/
    );
    assert.throws(
      () => handleIndex(cleanVault, { mode: "lint", subpath: ".obsidian" }),
      /Access denied: ignored directory/
    );
    assert.throws(
      () => handleIndex(dirtyVault, { mode: "lint", subpath: ".obsidian/secret.md" }),
      /Access denied: ignored directory/
    );
  });

  it("index mode returns _INDEX.md with hash and lists valid subpaths", () => {
    const idxOut = handleIndex(cleanVault, {});
    assert.match(idxOut, /\[hash:[0-9a-f]{8}\]/);
    assert.ok(idxOut.includes("# Index"));

    const subOut = handleIndex(cleanVault, { subpath: "02-Knowledge" });
    assert.ok(subOut.includes("02-Knowledge/Guide.md"));
    assert.ok(subOut.includes("02-Knowledge/Preferences.md"));
  });
});

/* =========================================================================
 * 6. Full MCP stdio E2E (child_process.spawn("node", ["src/server.mjs", tmpVault]))
 * ========================================================================= */
describe("MCP stdio E2E (src/server.mjs)", () => {
  let tmpVault;
  let client;

  before(() => {
    const today = localToday();
    tmpVault = makeTempDir("ab-e2e-");
    writeRel(
      tmpVault,
      "_INDEX.md",
      `---\ntitle: E2E Index\nupdated: ${today}\n---\n# Vault Index\n- [[01-Projects/demo/00-MOC|demo]]\n`
    );
    writeRel(
      tmpVault,
      "01-Projects/demo/00-MOC.md",
      `---\ntitle: Demo MOC\ntags: [demo, e2e]\nupdated: ${today}\n---\n# Demo MOC\n- [[01-Projects/demo/01-Active-Context]]\n`
    );
    writeRel(
      tmpVault,
      "01-Projects/demo/01-Active-Context.md",
      `---\ntitle: Demo Active\nstatus: active\ntags: [demo]\nupdated: ${today}\n---\n# Active Context\nE2E smoke line.\n`
    );
    client = new McpStdioClient(tmpVault);
  });

  after(async () => {
    await client.close();
    fs.rmSync(tmpVault, { recursive: true, force: true });
  });

  it("initialize returns version 2.0.0 and instructions.length <= 260", async () => {
    const resp = await client.request(1, "initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "qa-test", version: "1.0.0" },
    });
    assert.equal(resp.jsonrpc, "2.0");
    assert.equal(resp.id, 1);
    assert.equal(resp.result.protocolVersion, "2025-11-25");
    assert.deepEqual(resp.result.serverInfo, { name: "agentic-brain", version: "2.0.0" });
    assert.equal(typeof resp.result.instructions, "string");
    assert.ok(
      resp.result.instructions.length <= 260,
      `instructions.length=${resp.result.instructions.length} exceeds 260`
    );
  });

  it("ignores notifications (initialized, roots/list_changed) without replying", async () => {
    client.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    client.send({ jsonrpc: "2.0", method: "notifications/roots/list_changed" });
    // Immediately send ping; the very next message must be id=2 (proving notifications produced no output)
    const pingResp = await client.request(2, "ping");
    assert.equal(pingResp.id, 2);
    assert.deepEqual(pingResp.result, {});
  });

  it("tools/list returns 4 tools with exact ToolAnnotations, additionalProperties:false, and JSON <= 2800 chars", async () => {
    const resp = await client.request(3, "tools/list");
    const tools = resp.result.tools;
    assert.equal(tools.length, 4);
    assert.deepEqual(
      tools.map((t) => t.name),
      ["brain_index", "brain_read", "brain_search", "brain_write"]
    );

    const schemaJsonLen = JSON.stringify(tools).length;
    assert.ok(
      schemaJsonLen <= 2800,
      `JSON.stringify(TOOLS).length=${schemaJsonLen} exceeds 2800`
    );

    for (const tool of tools) {
      assert.equal(tool.inputSchema.additionalProperties, false, `${tool.name} missing additionalProperties:false`);
      assert.ok(tool.annotations, `${tool.name} missing annotations`);
      if (tool.name === "brain_write") {
        assert.deepEqual(tool.annotations, {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        });
      } else {
        assert.deepEqual(tool.annotations, {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        });
      }
    }
  });

  it("tools/call succeeds across all 4 tools (index, lint, read, search, write)", async () => {
    // 1. brain_index (index & lint)
    const idxResp = await client.request(4, "tools/call", {
      name: "brain_index",
      arguments: {},
    });
    assert.ok(!idxResp.result.isError);
    assert.ok(idxResp.result.content[0].text.includes("# Vault Index"));

    const lintResp = await client.request(5, "tools/call", {
      name: "brain_index",
      arguments: { mode: "lint" },
    });
    assert.ok(!lintResp.result.isError);
    assert.match(lintResp.result.content[0].text, /^Vault Lint: OK/);

    // 2. brain_read (bootstrap_project)
    const readResp = await client.request(6, "tools/call", {
      name: "brain_read",
      arguments: { bootstrap_project: "demo" },
    });
    assert.ok(!readResp.result.isError);
    const readText = readResp.result.content[0].text;
    assert.ok(readText.includes("E2E smoke line."));
    const hashMatch = readText.match(/01-Active-Context\.md \[hash:([0-9a-f]{8})\]/);
    assert.ok(hashMatch, "Expected hash header in bootstrap output");

    // 3. brain_search
    const searchResp = await client.request(7, "tools/call", {
      name: "brain_search",
      arguments: { query: "smoke", tag: "demo" },
    });
    assert.ok(!searchResp.result.isError);
    assert.ok(searchResp.result.content[0].text.includes("01-Projects/demo/01-Active-Context.md"));

    // 4. brain_write (patch with expected_hash + touch_updated)
    const writeResp = await client.request(8, "tools/call", {
      name: "brain_write",
      arguments: {
        path: "01-Projects/demo/01-Active-Context.md",
        mode: "patch",
        target: "E2E smoke line.",
        content: "E2E updated line.",
        expected_hash: hashMatch[1],
        touch_updated: true,
      },
    });
    assert.ok(!writeResp.result.isError);
    assert.match(writeResp.result.content[0].text, /^Patched 01-Projects\/demo\/01-Active-Context\.md/);
  });

  it("handles tool errors (isError:true), parse errors (-32700), and unknown methods (-32601)", async () => {
    // Tool error -> isError: true
    const errTool = await client.request(9, "tools/call", {
      name: "brain_read",
      arguments: { path: "does-not-exist.md" },
    });
    assert.equal(errTool.result.isError, true);
    assert.match(errTool.result.content[0].text, /^Error:/);

    // Unknown tool -> isError: true
    const unkTool = await client.request(10, "tools/call", {
      name: "no_such_tool",
      arguments: {},
    });
    assert.equal(unkTool.result.isError, true);
    assert.match(unkTool.result.content[0].text, /Unknown tool/);

    // Invalid JSON -> -32700
    client.sendRaw("{not valid json");
    const parseErr = await client.nextMessage();
    assert.equal(parseErr.id, null);
    assert.equal(parseErr.error.code, -32700);

    // Unknown JSON-RPC method -> -32601
    const methodErr = await client.request(11, "resources/list");
    assert.equal(methodErr.id, 11);
    assert.equal(methodErr.error.code, -32601);

    // Non-object JSON -> -32600
    client.sendRaw("[]");
    const invalidReq = await client.nextMessage();
    assert.equal(invalidReq.id, null);
    assert.equal(invalidReq.error.code, -32600);

    // Unsupported protocolVersion falls back to 2025-03-26
    const fallbackInit = await client.request(12, "initialize", {
      protocolVersion: "1999-01-01",
      capabilities: {},
    });
    assert.equal(fallbackInit.result.protocolVersion, "2025-03-26");
  });
});

/* =========================================================================
 * 7. scripts/init-vault.mjs
 * ========================================================================= */
describe("scripts/init-vault.mjs", () => {
  let tmpVault;

  before(() => {
    tmpVault = makeTempDir("ab-init-");
  });

  after(() => {
    fs.rmSync(tmpVault, { recursive: true, force: true });
  });

  it("initializes a starter vault that replaces {{DATE}} and passes handleIndex lint with Vault Lint: OK", () => {
    const today = localToday();
    const res = spawnSync(process.execPath, [INIT_VAULT_SCRIPT, tmpVault], {
      encoding: "utf8",
      env: { ...process.env, AGENTIC_BRAIN_VAULT: "" },
    });

    assert.equal(res.status, 0, `init-vault exited with ${res.status}: ${res.stderr}`);
    assert.ok(res.stdout.includes("Agentic-Brain vault initialized at:"), res.stdout);

    const expectedFiles = [
      "_INDEX.md",
      "llms.txt",
      "00-System/Protocol.md",
      "00-System/Templates/00-MOC.md",
      "00-System/Templates/01-Active-Context.md",
      "00-System/Templates/02-Architecture.md",
      "00-System/Templates/03-Decisions.md",
      "00-System/Templates/04-Progress.md",
      "00-System/Templates/session-handoff.md",
      "00-System/Templates/knowledge-note.md",
      "01-Projects/_README.md",
      "02-Knowledge/Preferences.md",
      "02-Knowledge/Patterns/_README.md",
      "02-Knowledge/Stack/_README.md",
      "03-Archive/_README.md",
    ];

    for (const rel of expectedFiles) {
      const full = path.join(tmpVault, ...rel.split("/"));
      assert.ok(fs.existsSync(full), `Expected template file missing: ${rel}`);
      const content = fs.readFileSync(full, "utf8");
      assert.ok(!content.includes("{{DATE}}"), `Unreplaced {{DATE}} in ${rel}`);
    }

    const indexText = fs.readFileSync(path.join(tmpVault, "_INDEX.md"), "utf8");
    assert.ok(indexText.includes(`updated: ${today}`), `Expected today's date in _INDEX.md`);

    // Must pass lint with 0 issues!
    const lintOut = handleIndex(tmpVault, { mode: "lint" });
    assert.match(
      lintOut,
      /^Vault Lint: OK \(0 issues across \d+ markdown files\)\.$/,
      `Starter vault failed lint:\n${lintOut}`
    );

    // Re-running without --force must skip existing files
    const customMarker = "\n<!-- custom user note -->\n";
    fs.appendFileSync(path.join(tmpVault, "_INDEX.md"), customMarker, "utf8");

    const rerunSkip = spawnSync(process.execPath, [INIT_VAULT_SCRIPT, tmpVault], {
      encoding: "utf8",
      env: { ...process.env, AGENTIC_BRAIN_VAULT: "" },
    });
    assert.equal(rerunSkip.status, 0);
    assert.ok(
      fs.readFileSync(path.join(tmpVault, "_INDEX.md"), "utf8").includes(customMarker),
      "Expected existing file to be preserved without --force"
    );

    // Re-running with --force must overwrite existing files
    const rerunForce = spawnSync(process.execPath, [INIT_VAULT_SCRIPT, tmpVault, "--force"], {
      encoding: "utf8",
      env: { ...process.env, AGENTIC_BRAIN_VAULT: "" },
    });
    assert.equal(rerunForce.status, 0);
    assert.ok(
      !fs.readFileSync(path.join(tmpVault, "_INDEX.md"), "utf8").includes(customMarker),
      "Expected existing file to be overwritten with --force"
    );
  });
});

describe("templates/hooks (PreToolUse token guard)", () => {
  let tmpRoot;
  let outsideFile;
  let smallVaultFile;
  let bigVaultFile;
  let customVaultDir;
  let customBigFile;

  before(() => {
    tmpRoot = makeTempDir("ab-hooks-");
    outsideFile = writeRel(tmpRoot, "outside/big-note.md", "x".repeat(20 * 1024));
    smallVaultFile = writeRel(tmpRoot, "Agentic-Brain/01-Projects/demo/small.md", "# Small\n");
    bigVaultFile = writeRel(
      tmpRoot,
      "Agentic-Brain/01-Projects/demo/big.md",
      "line\n".repeat(4000) // ~20 KB
    );
    customVaultDir = path.join(tmpRoot, "CustomKnowledgeBase");
    customBigFile = writeRel(
      tmpRoot,
      "CustomKnowledgeBase/01-Projects/demo/big.md",
      "line\n".repeat(4000)
    );
  });

  after(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  function runHook(hookPath, payload, extraEnv = {}) {
    const input = typeof payload === "string" ? payload : JSON.stringify(payload);
    return spawnSync(process.execPath, [hookPath], {
      input,
      encoding: "utf8",
      env: { ...process.env, AGENTIC_BRAIN_VAULT: "", ...extraEnv },
    });
  }

  it("antigravity-read-guard emits explicit allow outside vault and on small/bounded vault reads", () => {
    const outsideRes = runHook(ANTIGRAVITY_GUARD_HOOK, {
      toolCall: { name: "read_file", args: { Path: outsideFile } },
    });
    assert.equal(outsideRes.status, 0);
    assert.deepEqual(JSON.parse(outsideRes.stdout.trim()), { decision: "allow" });

    const smallRes = runHook(ANTIGRAVITY_GUARD_HOOK, {
      toolCall: { name: "read_file", args: { Path: smallVaultFile } },
    });
    assert.equal(smallRes.status, 0);
    assert.deepEqual(JSON.parse(smallRes.stdout.trim()), { decision: "allow" });

    const boundedRes = runHook(ANTIGRAVITY_GUARD_HOOK, {
      toolCall: {
        name: "view_file",
        args: { AbsolutePath: bigVaultFile, StartLine: 1, EndLine: 150 },
      },
    });
    assert.equal(boundedRes.status, 0);
    assert.deepEqual(JSON.parse(boundedRes.stdout.trim()), { decision: "allow" });
  });

  it("antigravity-read-guard denies unbounded or oversized-range reads on >15 KB vault notes", () => {
    const unboundedRes = runHook(ANTIGRAVITY_GUARD_HOOK, {
      toolCall: { name: "read_file", args: { Path: bigVaultFile } },
    });
    assert.equal(unboundedRes.status, 0);
    const out = JSON.parse(unboundedRes.stdout.trim());
    assert.equal(out.decision, "deny");
    assert.match(out.reason, /Token Guard/);

    const overBoundRes = runHook(ANTIGRAVITY_GUARD_HOOK, {
      toolCall: {
        name: "read_file",
        args: { Path: bigVaultFile, StartLine: 1, EndLine: 200 },
      },
    });
    assert.equal(overBoundRes.status, 0);
    assert.equal(JSON.parse(overBoundRes.stdout.trim()).decision, "deny");
  });

  it("antigravity-read-guard honors AGENTIC_BRAIN_VAULT and fails open with explicit allow", () => {
    const customDeny = runHook(
      ANTIGRAVITY_GUARD_HOOK,
      { toolCall: { name: "read_file", args: { Path: customBigFile } } },
      { AGENTIC_BRAIN_VAULT: customVaultDir }
    );
    assert.equal(customDeny.status, 0);
    assert.equal(JSON.parse(customDeny.stdout.trim()).decision, "deny");

    const malformedRes = runHook(ANTIGRAVITY_GUARD_HOOK, "{bad-json");
    assert.equal(malformedRes.status, 0);
    assert.deepEqual(JSON.parse(malformedRes.stdout.trim()), { decision: "allow" });

    const emptyRes = runHook(ANTIGRAVITY_GUARD_HOOK, "");
    assert.equal(emptyRes.status, 0);
    assert.deepEqual(JSON.parse(emptyRes.stdout.trim()), { decision: "allow" });
  });

  it("claude-read-guard denies >15 KB unbounded vault reads and allows outside/bounded reads", () => {
    const outsideRes = runHook(CLAUDE_GUARD_HOOK, {
      tool_name: "Read",
      tool_input: { file_path: outsideFile },
    });
    assert.equal(outsideRes.status, 0);
    assert.equal(outsideRes.stdout.trim(), "");

    const boundedRes = runHook(CLAUDE_GUARD_HOOK, {
      tool_name: "Read",
      tool_input: { file_path: bigVaultFile, limit: 100 },
    });
    assert.equal(boundedRes.status, 0);
    assert.equal(boundedRes.stdout.trim(), "");

    const denyRes = runHook(CLAUDE_GUARD_HOOK, {
      tool_name: "Read",
      tool_input: { file_path: bigVaultFile },
    });
    assert.equal(denyRes.status, 0);
    const parsed = JSON.parse(denyRes.stdout.trim());
    assert.equal(parsed.hookSpecificOutput.hookEventName, "PreToolUse");
    assert.equal(parsed.hookSpecificOutput.permissionDecision, "deny");
    assert.match(parsed.hookSpecificOutput.permissionDecisionReason, /Token Guard/);
  });
});
