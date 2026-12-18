import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const IGNORED_DIRS = new Set([".obsidian", ".git", "node_modules"]);

function isOutsideRoot(base, target) {
  const relBack = path.relative(base, target);
  return (
    relBack === ".." ||
    relBack.startsWith(".." + path.sep) ||
    relBack.startsWith("../") ||
    path.isAbsolute(relBack)
  );
}

/**
 * Safely resolve a relative path inside vaultRoot.
 * Normalizes `/` and `\`, rejects null bytes, drive/UNC paths, lexical traversal,
 * and symlink/NTFS junction escapes outside vaultRoot.
 */
export function safeResolve(vaultRoot, rel = "") {
  if (!vaultRoot || typeof vaultRoot !== "string") {
    throw new Error("vaultRoot is required");
  }
  const root = path.resolve(vaultRoot);
  const raw = String(rel ?? "");
  if (raw.includes("\0")) {
    throw new Error(`Invalid path (null byte): ${raw}`);
  }
  if (/^[A-Za-z]:/.test(raw) || raw.startsWith("\\\\") || raw.startsWith("//")) {
    throw new Error(`Path escapes Agentic-Brain vault: ${raw}`);
  }
  const normalizedRel = raw.replace(/\\/g, "/").replace(/^\/+/, "");
  const full = path.resolve(root, normalizedRel);
  if (isOutsideRoot(root, full)) {
    throw new Error(`Path escapes Agentic-Brain vault: ${raw}`);
  }

  // Symlink / NTFS junction escape check against realRoot
  let realRoot = root;
  let rootExists = false;
  try {
    realRoot = fs.realpathSync(root);
    rootExists = true;
  } catch {
    // Fallback to lexical root only when vaultRoot itself does not exist yet
  }

  if (rootExists) {
    let probe = full;
    while (true) {
      let stat;
      try {
        stat = fs.lstatSync(probe);
      } catch (err) {
        if (err && err.code === "ENOENT") {
          if (probe === root) break;
          const parent = path.dirname(probe);
          if (parent === probe || isOutsideRoot(root, parent)) break;
          probe = parent;
          continue;
        }
        throw err;
      }

      let realProbe;
      try {
        realProbe = fs.realpathSync(probe);
      } catch {
        if (stat.isSymbolicLink()) {
          const linkTarget = fs.readlinkSync(probe);
          const resolvedLink = path.resolve(path.dirname(probe), linkTarget);
          if (isOutsideRoot(realRoot, resolvedLink)) {
            throw new Error(`Path escapes Agentic-Brain vault (symlink/junction): ${raw}`);
          }
          break;
        }
        throw new Error(`Path escapes Agentic-Brain vault (unresolvable path): ${raw}`);
      }

      if (isOutsideRoot(realRoot, realProbe)) {
        throw new Error(`Path escapes Agentic-Brain vault (symlink/junction): ${raw}`);
      }
      break;
    }
  }

  return full;
}

/**
 * Return the first 8 lowercase hex characters of the UTF-8 SHA-256 digest of text.
 */
export function shortHash(text) {
  return crypto
    .createHash("sha256")
    .update(String(text ?? ""), "utf8")
    .digest("hex")
    .slice(0, 8);
}

/**
 * Recursively list vault files sorted by POSIX relPath.
 * Ignores .obsidian, .git, node_modules, and 03-Archive (unless includeArchive=true
 * or subpath starts with 03-Archive).
 */
export function walkVaultFiles(
  vaultRoot,
  { subpath = "", includeArchive = false, extensions = [".md", ".txt"] } = {}
) {
  const root = path.resolve(vaultRoot);
  const normalizedSub = String(subpath || "")
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  const startPath = normalizedSub ? safeResolve(root, normalizedSub) : root;
  const resolvedSubRel = path.relative(root, startPath).replace(/\\/g, "/");
  const subSegments = resolvedSubRel ? resolvedSubRel.split("/").filter(Boolean) : [];
  if (subSegments.some((seg) => IGNORED_DIRS.has(seg.toLowerCase()))) {
    return [];
  }
  const allowArchive = Boolean(includeArchive) || /^03-archive(\/|$)/i.test(resolvedSubRel);

  const extSet =
    Array.isArray(extensions) && extensions.length > 0
      ? new Set(
          extensions.map((ext) => {
            const s = String(ext).toLowerCase();
            return s.startsWith(".") ? s : `.${s}`;
          })
        )
      : null;

  const results = [];

  function matchesExt(fileName) {
    if (!extSet) return true;
    const ext = path.extname(fileName).toLowerCase();
    return extSet.has(ext);
  }

  const startStat = fs.statSync(startPath);
  if (startStat.isFile()) {
    const relPath = path.relative(root, startPath).replace(/\\/g, "/");
    if (matchesExt(path.basename(startPath))) {
      results.push({
        fullPath: startPath,
        relPath,
        size: startStat.size,
        mtimeMs: startStat.mtimeMs,
      });
    }
    return results;
  }

  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relPath = path.relative(root, fullPath).replace(/\\/g, "/");

      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name.toLowerCase())) continue;
        if (!allowArchive && /^03-archive(\/|$)/i.test(relPath)) continue;
        walk(fullPath);
      } else if (entry.isFile()) {
        if (!matchesExt(entry.name)) continue;
        const st = fs.statSync(fullPath);
        results.push({
          fullPath,
          relPath,
          size: st.size,
          mtimeMs: st.mtimeMs,
        });
      }
    }
  }

  walk(startPath);
  results.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0));
  return results;
}

function unquoteYamlScalar(raw) {
  const s = String(raw ?? "").trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s
      .slice(1, -1)
      .replace(/\\n/g, "\n")
      .replace(/\\t/g, "\t")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s.replace(/\s+#.*$/, "").trim();
}

function parseInlineYamlList(inner) {
  const items = [];
  let cur = "";
  let quote = null;
  let escape = false;

  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (escape) {
      cur += ch;
      escape = false;
      continue;
    }
    if (quote === '"' && ch === "\\") {
      cur += ch;
      escape = true;
      continue;
    }
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === ",") {
      const trimmed = cur.trim();
      if (trimmed !== "") items.push(unquoteYamlScalar(trimmed));
      cur = "";
      continue;
    }
    cur += ch;
  }
  const tail = cur.trim();
  if (tail !== "") items.push(unquoteYamlScalar(tail));
  return items;
}

/**
 * Parse leading YAML frontmatter block (`---` ... `---`, LF or CRLF).
 * Supports quoted/unquoted strings, inline lists (`tags: [a, b]`), and multi-line lists (`- item`).
 */
const OBJECT_LIST_KEYS = new Set(["source_files"]);

function parseInlineYamlObject(inner) {
  const obj = {};
  for (const part of parseInlineYamlList(inner)) {
    const m = String(part).match(/^([A-Za-z0-9_.-]+)[ \t]*:[ \t]*(.*)$/);
    if (m) obj[m[1]] = unquoteYamlScalar(m[2]);
  }
  return obj;
}

function parseObjectListItem(raw) {
  const s = raw.trim();
  if (s.startsWith("{") && s.endsWith("}")) return parseInlineYamlObject(s.slice(1, -1));
  const m = s.match(/^([A-Za-z_][A-Za-z0-9_-]*)[ \t]*:[ \t]+(.*)$/);
  if (m) return { [m[1]]: unquoteYamlScalar(m[2]) };
  return unquoteYamlScalar(s); // simple syntax: "- src/file.mjs"
}

export function parseFrontmatter(text) {
  const str = String(text ?? "");
  const match = str.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/);
  if (!match) {
    return {
      data: {},
      body: str,
      hasFrontmatter: false,
      rawBlock: "",
    };
  }

  const rawBlock = match[0];
  const inner = match[1] || "";
  const body = str.slice(rawBlock.length);
  const data = {};

  const lines = inner.split(/\r?\n/);
  let pendingListKey = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    // Multi-line YAML list item under a preceding key
    const listMatch = line.match(/^[ \t]*-[ \t]+(.*)$/);
    if (listMatch && pendingListKey !== null) {
      if (!Array.isArray(data[pendingListKey])) {
        data[pendingListKey] = [];
      }
      data[pendingListKey].push(
        OBJECT_LIST_KEYS.has(pendingListKey)
          ? parseObjectListItem(listMatch[1])
          : unquoteYamlScalar(listMatch[1])
      );
      continue;
    }

    // Indented "key: value" continuation of an object list item (e.g. source_files commit)
    const contMatch = line.match(/^[ \t]+([A-Za-z_][A-Za-z0-9_-]*)[ \t]*:[ \t]*(.*)$/);
    if (contMatch && pendingListKey !== null && OBJECT_LIST_KEYS.has(pendingListKey)) {
      const arr = data[pendingListKey];
      const last = Array.isArray(arr) ? arr[arr.length - 1] : undefined;
      if (last && typeof last === "object") {
        last[contMatch[1]] = unquoteYamlScalar(contMatch[2]);
        continue;
      }
    }

    const kvMatch = line.match(/^([A-Za-z0-9_.-]+)[ \t]*:[ \t]*(.*)$/);
    if (kvMatch) {
      const key = kvMatch[1];
      const rawVal = kvMatch[2].trim();
      if (rawVal === "") {
        data[key] = "";
        pendingListKey = key;
      } else if (rawVal.startsWith("[") && rawVal.endsWith("]")) {
        data[key] = parseInlineYamlList(rawVal.slice(1, -1));
        pendingListKey = null;
      } else {
        data[key] = unquoteYamlScalar(rawVal);
        pendingListKey = null;
      }
    } else {
      pendingListKey = null;
    }
  }

  return {
    data,
    body,
    hasFrontmatter: true,
    rawBlock,
  };
}

function stripFencedCodeLines(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  const out = [];
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;

  for (const line of lines) {
    if (!inFence) {
      const open = line.match(/^[ \t]*(`{3,}|~{3,})/);
      if (open) {
        const marker = open[1];
        const rest = line.slice(open[0].length);
        if (marker[0] === "~" || !rest.includes("`")) {
          inFence = true;
          fenceChar = marker[0];
          fenceLen = marker.length;
          continue;
        }
      }
      out.push(line);
    } else {
      const closeRe = new RegExp(`^[ \\t]*${fenceChar}{${fenceLen},}[ \\t]*$`);
      if (closeRe.test(line)) {
        inFence = false;
        fenceChar = "";
        fenceLen = 0;
      }
    }
  }

  return out;
}

function stripInlineCode(line) {
  let out = "";
  let i = 0;
  const n = line.length;
  while (i < n) {
    if (line[i] === "`") {
      let tickCount = 0;
      while (i + tickCount < n && line[i + tickCount] === "`") tickCount++;
      const delimiter = "`".repeat(tickCount);
      let searchFrom = i + tickCount;
      let closeIdx = -1;
      while (searchFrom < n) {
        const idx = line.indexOf(delimiter, searchFrom);
        if (idx === -1) break;
        const beforeOk = idx === 0 || line[idx - 1] !== "`";
        const afterIdx = idx + tickCount;
        const afterOk = afterIdx >= n || line[afterIdx] !== "`";
        if (beforeOk && afterOk) {
          closeIdx = idx;
          break;
        }
        searchFrom = idx + 1;
      }
      if (closeIdx !== -1) {
        i = closeIdx + tickCount;
        continue;
      }
      out += delimiter;
      i += tickCount;
      continue;
    }
    out += line[i];
    i++;
  }
  return out;
}

function cleanWikilinkTarget(raw) {
  let target = String(raw ?? "").trim();
  if (target.startsWith("[[") && target.endsWith("]]")) {
    target = target.slice(2, -2).trim();
  }
  // Remove alias after `|` (including Markdown-table escaped `\|`)
  const pipeIdx = target.indexOf("|");
  if (pipeIdx !== -1) {
    target = target.slice(0, pipeIdx);
  }
  target = target.replace(/\\+$/, "").trim();

  // Remove section anchor after `#`
  const hashIdx = target.indexOf("#");
  if (hashIdx !== -1) {
    target = target.slice(0, hashIdx);
  }
  target = target.replace(/\\+$/, "").trim();
  target = target.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
  return target;
}

/**
 * Extract deduplicated clean wikilink targets from markdown text.
 * Handles [[target]], [[target|alias]], [[target\|alias]], and [[target#section]].
 * Ignores fenced code blocks and inline code spans.
 */
export function extractWikilinks(text) {
  const nonFencedLines = stripFencedCodeLines(text);
  const seen = new Set();
  const links = [];
  const wikiRe = /\[\[([^\[\]\r\n]+)\]\]/g;

  for (const line of nonFencedLines) {
    const cleanedLine = stripInlineCode(line);
    wikiRe.lastIndex = 0;
    let m;
    while ((m = wikiRe.exec(cleanedLine)) !== null) {
      const target = cleanWikilinkTarget(m[1]);
      if (target && !seen.has(target)) {
        seen.add(target);
        links.push(target);
      }
    }
  }

  return links;
}

function candidatePriority(relPath) {
  const lower = relPath.toLowerCase();
  if (lower.startsWith("03-archive/")) return 2;
  if (lower.startsWith("00-system/templates/")) return 1;
  return 0;
}

/**
 * Resolve a wikilink target to a vault POSIX relPath, or null if unresolved.
 * 1. Exact case-insensitive match by relPath or relPath + ".md".
 * 2. Case-insensitive basename (without extension) match, prioritizing files outside
 *    03-Archive and 00-System/Templates.
 */
export function resolveWikilink(vaultRoot, linkTarget, { includeArchive = true, files = null } = {}) {
  const cleaned = cleanWikilinkTarget(linkTarget);
  if (!cleaned) return null;

  const allFiles = Array.isArray(files)
    ? files
    : walkVaultFiles(vaultRoot, { includeArchive, extensions: null });

  const targetLower = cleaned.toLowerCase();
  const targetMdLower = targetLower.endsWith(".md") ? targetLower : `${targetLower}.md`;

  // 1. Exact match by relPath or relPath + ".md" (case-insensitive)
  for (const f of allFiles) {
    if (f.relPath.toLowerCase() === targetLower) return f.relPath;
  }
  for (const f of allFiles) {
    if (f.relPath.toLowerCase() === targetMdLower) return f.relPath;
  }

  // 2. Partial suffix match (when target includes `/`) or basename without extension
  const targetNoExtLower = targetLower.replace(/\.md$/i, "");
  const hasSlash = targetLower.includes("/");
  const matches = [];

  for (const f of allFiles) {
    const relLower = f.relPath.toLowerCase();
    if (hasSlash) {
      if (relLower.endsWith(`/${targetLower}`) || relLower.endsWith(`/${targetMdLower}`)) {
        matches.push(f.relPath);
      }
    } else {
      const base = path.posix.basename(relLower);
      const ext = path.posix.extname(base);
      const baseNoExt = ext ? base.slice(0, -ext.length) : base;
      if (base === targetLower || baseNoExt === targetNoExtLower) {
        matches.push(f.relPath);
      }
    }
  }

  if (matches.length === 0) return null;

  matches.sort((a, b) => {
    const pa = candidatePriority(a);
    const pb = candidatePriority(b);
    if (pa !== pb) return pa - pb;
    const aMd = a.toLowerCase().endsWith(".md") ? 0 : 1;
    const bMd = b.toLowerCase().endsWith(".md") ? 0 : 1;
    if (aMd !== bMd) return aMd - bMd;
    return a < b ? -1 : a > b ? 1 : 0;
  });

  return matches[0];
}

/**
 * Find sorted relPaths of active markdown notes (excluding .obsidian, .git, 03-Archive)
 * that contain a wikilink resolving to targetRelPath.
 */
export function findBacklinks(vaultRoot, targetRelPath) {
  const normalizedTarget = String(targetRelPath || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
  if (!normalizedTarget) return [];
  const targetLower = normalizedTarget.toLowerCase();

  const activeMdFiles = walkVaultFiles(vaultRoot, {
    includeArchive: false,
    extensions: [".md"],
  });
  const allVaultFiles = walkVaultFiles(vaultRoot, {
    includeArchive: true,
    extensions: null,
  });

  const backlinks = [];

  for (const file of activeMdFiles) {
    if (file.relPath.toLowerCase() === targetLower) continue;
    let raw;
    try {
      raw = fs.readFileSync(file.fullPath, "utf8");
    } catch {
      continue;
    }
    const links = extractWikilinks(raw);
    for (const link of links) {
      const resolved = resolveWikilink(vaultRoot, link, {
        includeArchive: true,
        files: allVaultFiles,
      });
      if (resolved && resolved.toLowerCase() === targetLower) {
        backlinks.push(file.relPath);
        break;
      }
    }
  }

  backlinks.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return backlinks;
}
