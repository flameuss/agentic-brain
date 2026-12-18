import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const COMMIT_RE = /^[0-9a-f]{7,40}$/i;

function stripCell(s) {
  return String(s || "").replace(/`/g, "").trim();
}

function splitRow(line) {
  // Split on unescaped pipes (wikilink aliases use "\|").
  return line
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());
}

/**
 * Parse the "Active Projects" table of _INDEX.md.
 * Columns are matched by header name (EN or PT-BR: "Local Path" / "Caminho Local").
 * Returns [{ slug, status, localPaths }].
 */
export function parseIndexProjects(indexText) {
  const out = [];
  const lines = String(indexText || "").split(/\r?\n/);
  let cols = null;
  for (const line of lines) {
    if (!/^\s*\|/.test(line)) {
      cols = null;
      continue;
    }
    const cells = splitRow(line);
    if (!cols) {
      const lower = cells.map((c) => stripCell(c).toLowerCase());
      const slugIdx = lower.findIndex((c) => c.includes("slug") || c.includes("folder") || c.includes("pasta"));
      const pathIdx = lower.findIndex((c) => c.includes("local path") || c.includes("caminho local"));
      if (slugIdx >= 0 && pathIdx >= 0) {
        cols = {
          slugIdx,
          pathIdx,
          statusIdx: lower.findIndex((c) => c === "status"),
        };
      }
      continue;
    }
    if (/^[\s|:-]+$/.test(line)) continue; // separator row
    const slugMatch = stripCell(cells[cols.slugIdx]).match(/01-Projects\/([^/\s]+)/i);
    if (!slugMatch) continue;
    const status = cols.statusIdx >= 0 ? stripCell(cells[cols.statusIdx]).toLowerCase() : "active";
    const localPaths = stripCell(cells[cols.pathIdx])
      .split(/<br\s*\/?>|;/i)
      .map((p) => p.replace(/^\[\[|\]\]$/g, "").trim())
      .filter((p) => p && (path.isAbsolute(p) || /^[A-Za-z]:[\\/]/.test(p)));
    out.push({ slug: slugMatch[1], status, localPaths });
  }
  return out;
}

function git(repo, args, timeoutMs) {
  return execFileSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    timeout: timeoutMs,
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
  }).trim();
}

/**
 * Classify one source_files entry: "fresh" | "stale" | "unknown".
 * Never reports "stale" unless git positively proves the file changed after the recorded commit.
 */
export function checkSourceFile(repo, entry, { timeoutMs = 3000 } = {}) {
  const relPath = typeof entry === "string" ? entry : entry?.path;
  const commit = typeof entry === "string" ? "" : String(entry?.commit || "").trim();
  if (!relPath || typeof relPath !== "string") return { state: "unknown", reason: "entry without path" };
  const rel = relPath.replace(/\\/g, "/");
  if (path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || rel.split("/").includes("..") || rel.includes("\0")) {
    return { state: "unknown", reason: "unsafe path" };
  }
  if (!commit) return { state: "unknown", reason: "no commit recorded" };
  if (!COMMIT_RE.test(commit)) return { state: "unknown", reason: "invalid commit" };
  if (!repo) return { state: "unknown", reason: "repo not resolved" };
  try {
    if (!fs.statSync(repo).isDirectory()) return { state: "unknown", reason: "repo not found" };
  } catch {
    return { state: "unknown", reason: "repo not found" };
  }
  try {
    const last = git(repo, ["log", "-1", "--format=%H", "--", rel], timeoutMs);
    if (!last) return { state: "unknown", reason: "path has no history" };
    let recorded = "";
    try {
      recorded = git(repo, ["rev-parse", "--verify", "--quiet", `${commit}^{commit}`], timeoutMs);
    } catch (err) {
      if (err && err.status === 1) return { state: "unknown", reason: "commit not in repo" };
      throw err;
    }
    if (!recorded) return { state: "unknown", reason: "commit not in repo" };
    if (last === recorded) return { state: "fresh" };
    try {
      // last change is an ancestor of the recorded commit => file unchanged since the note was written
      git(repo, ["merge-base", "--is-ancestor", last, recorded], timeoutMs);
      return { state: "fresh" };
    } catch (err) {
      if (err && err.status === 1) return { state: "stale", reason: `last change ${last.slice(0, 7)}` };
      return { state: "unknown", reason: "git error" };
    }
  } catch {
    return { state: "unknown", reason: "git unavailable or failed" };
  }
}
