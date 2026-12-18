import fs from "node:fs";
import path from "node:path";
import { parseFrontmatter, walkVaultFiles } from "./vault.mjs";

const BM25_K1 = 1.5;
const BM25_B = 0.75;

// Notes with status: stale or an expired expires_at are ranked down (x0.6) and suffixed " [stale]" / " [expired]".
const STALE_PENALTY = 0.6;

function localIsoDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function clampInt(val, defaultVal, min, max) {
  if (val === undefined || val === null || val === "") return defaultVal;
  const n = Number(val);
  if (!Number.isFinite(n)) return defaultVal;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isExplicitRegex(query) {
  // Strip Obsidian [[wikilink]] spans so literal wikilink queries do not trigger `[...]` regex mode
  const withoutWikilinks = query.replace(/\[\[[^\[\]\r\n]+\]\]/g, "");
  return /[|^$]|\\[dDwWsSbB]|\.\*|\.\+|\.\?|\[[^\]]+\]|\([^)]+\)|\{[0-9,]+\}/.test(
    withoutWikilinks
  );
}

function compileSearchRegex(query) {
  try {
    return {
      testRe: new RegExp(query, "im"),
      globalRe: new RegExp(query, "gim"),
    };
  } catch {
    const escaped = escapeRegex(query);
    return {
      testRe: new RegExp(escaped, "im"),
      globalRe: new RegExp(escaped, "gim"),
    };
  }
}

function normalizeTags(rawTags) {
  if (Array.isArray(rawTags)) {
    return rawTags
      .map((t) => String(t).trim().toLowerCase().replace(/^#/, ""))
      .filter(Boolean);
  }
  if (typeof rawTags === "string" && rawTags.trim()) {
    return rawTags
      .split(/[,\s]+/)
      .map((t) => t.trim().toLowerCase().replace(/^#/, ""))
      .filter(Boolean);
  }
  return [];
}

function countOccurrences(haystackLower, needleLower) {
  if (!needleLower) return 0;
  let count = 0;
  let pos = 0;
  while ((pos = haystackLower.indexOf(needleLower, pos)) !== -1) {
    count++;
    pos += needleLower.length;
  }
  return count;
}

function countRegexMatches(globalRe, text) {
  globalRe.lastIndex = 0;
  let count = 0;
  let m;
  while ((m = globalRe.exec(text)) !== null) {
    count++;
    if (m[0].length === 0) {
      globalRe.lastIndex++;
      if (globalRe.lastIndex > text.length) break;
    }
  }
  return count;
}

function extractHeadingLineSet(lines) {
  const headingLines = new Set();
  const headingTexts = [];
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;

  let startIdx = 0;
  if (lines.length >= 2 && /^\uFEFF?---[ \t]*$/.test(lines[0])) {
    for (let i = 1; i < lines.length; i++) {
      if (/^---[ \t]*$/.test(lines[i])) {
        startIdx = i + 1;
        break;
      }
    }
  }

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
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
      if (/^#{1,6}[ \t]+\S/.test(line)) {
        headingLines.add(i);
        headingTexts.push(line);
      }
    } else {
      const closeRe = new RegExp(`^[ \\t]*${fenceChar}{${fenceLen},}[ \\t]*$`);
      if (closeRe.test(line)) {
        inFence = false;
        fenceChar = "";
        fenceLen = 0;
      }
    }
  }

  return { headingLines, headingsText: headingTexts.join("\n"), fmEndLine: startIdx - 1 };
}

function formatSnippet(line, matchIndex = 0) {
  const trimmed = line.trim();
  if (trimmed.length <= 200) return trimmed;

  if (matchIndex > 120) {
    const start = Math.max(0, matchIndex - 60);
    const maxBody = start > 0 ? 198 : 199;
    let slice = trimmed.slice(start, start + maxBody);
    const prefix = start > 0 ? "…" : "";
    const suffix = start + slice.length < trimmed.length ? "…" : "";
    const out = prefix + slice + suffix;
    return out.length > 200 ? out.slice(0, 199) + "…" : out;
  }

  return trimmed.slice(0, 199) + "…";
}

function findFirstMatchIndex(trimmedLine, isRegex, testRe, terms) {
  if (isRegex) {
    const m = trimmedLine.match(testRe);
    return m && typeof m.index === "number" ? m.index : 0;
  }
  const lower = trimmedLine.toLowerCase();
  let best = Infinity;
  for (const term of terms) {
    const idx = lower.indexOf(term);
    if (idx !== -1 && idx < best) best = idx;
  }
  return best === Infinity ? 0 : best;
}

/**
 * Handle brain_search tool calls.
 * Supports tag-only listing, explicit regex or tokenized queries, simplified BM25
 * with field bonuses, per-file line limits, and global match cap.
 */
export function handleSearch(vaultRoot, args = {}) {
  const rawQuery = String(args.query ?? "");
  const queryTrimmed = rawQuery.trim();
  const query = queryTrimmed
    ? isExplicitRegex(rawQuery)
      ? rawQuery
      : queryTrimmed
    : "";
  const tagRaw = String(args.tag || "").trim();
  const tagFilter = tagRaw.toLowerCase().replace(/^#/, "");

  if (!query && !tagFilter) {
    throw new Error("Provide 'query' or 'tag'.");
  }

  const maxMatches = clampInt(args.max_matches, 30, 1, 100);
  const maxPerFile = clampInt(args.max_per_file, 3, 1, 10);
  const includeArchive = Boolean(args.include_archive);
  const subpath = args.subpath ? String(args.subpath) : "";

  const files = walkVaultFiles(vaultRoot, {
    subpath,
    includeArchive,
    extensions: [".md", ".txt"],
  });

  // Load candidate documents (applying optional frontmatter tag filter)
  const docs = [];
  for (const file of files) {
    let rawDisk;
    try {
      rawDisk = fs.readFileSync(file.fullPath, "utf8");
    } catch {
      continue;
    }
    const raw = rawDisk.replace(/\r\n/g, "\n");
    const fm = parseFrontmatter(raw);
    const tags = normalizeTags(fm.data.tags);
    if (tagFilter && !tags.includes(tagFilter)) continue;

    const lines = raw.split("\n");
    const { headingLines, headingsText, fmEndLine } = extractHeadingLineSet(lines);
    const wordCount = raw.split(/\s+/).filter(Boolean).length || 1;
    const title = fm.data.title ? String(fm.data.title) : path.posix.basename(file.relPath);
    const updated = fm.data.updated ? String(fm.data.updated) : "n/a";

    const expiresAt = String(fm.data.expires_at ?? "").trim();
    const isStale = String(fm.data.status ?? "").trim().toLowerCase() === "stale";
    const isExpired = /^\d{4}-\d{2}-\d{2}$/.test(expiresAt) && expiresAt < localIsoDate();
    docs.push({
      flag: isStale ? " [stale]" : isExpired ? " [expired]" : "",
      file,
      raw,
      rawLower: raw.toLowerCase(),
      lines,
      bodyLower: fm.body.toLowerCase(),
      title,
      updated,
      titleFieldLower: `${fm.data.title || ""} ${file.relPath}`.toLowerCase(),
      tagsFieldLower: tags.join(" "),
      headingsText,
      headingsLower: headingsText.toLowerCase(),
      headingLines,
      fmEndLine,
      dl: wordCount,
    });
  }

  // Mode A: Tag-only listing
  if (!query && tagFilter) {
    if (docs.length === 0) {
      return `No files found with tag "${tagRaw}".`;
    }
    docs.sort((a, b) => {
      const aIso = /^\d{4}-\d{2}-\d{2}$/.test(a.updated);
      const bIso = /^\d{4}-\d{2}-\d{2}$/.test(b.updated);
      if (aIso !== bIso) return aIso ? -1 : 1;
      if (aIso && bIso && a.updated !== b.updated) {
        return a.updated > b.updated ? -1 : 1;
      }
      return a.file.relPath < b.file.relPath ? -1 : a.file.relPath > b.file.relPath ? 1 : 0;
    });
    const shown = docs.slice(0, maxMatches);
    const header = `Files with tag "${tagFilter}" (${shown.length}${docs.length > shown.length ? ` of ${docs.length}` : ""}):`;
    const rows = shown.map(
      (d) => `${d.file.relPath} | title: ${d.title} | updated: ${d.updated}${d.flag}`
    );
    return `${header}\n${rows.join("\n")}`;
  }

  // Mode B: Query search (regex or tokenized) with simplified BM25 + field bonuses
  if (docs.length === 0) {
    return `No matches for "${query}"${tagFilter ? ` with tag "${tagFilter}"` : ""}.`;
  }

  const N = docs.length;
  const avgdl = docs.reduce((sum, d) => sum + d.dl, 0) / N || 1;
  const regexMode = isExplicitRegex(query);
  const compiled = regexMode ? compileSearchRegex(query) : null;
  const terms = regexMode
    ? []
    : Array.from(new Set(query.toLowerCase().split(/\s+/).filter(Boolean)));

  const scoredDocs = [];

  if (regexMode) {
    const { testRe, globalRe } = compiled;
    let df = 0;
    for (const d of docs) {
      if (testRe.test(d.raw) || testRe.test(d.file.relPath)) df++;
    }
    const idf = Math.log((N - df + 0.5) / (df + 0.5) + 1);

    for (const d of docs) {
      const tf = countRegexMatches(globalRe, d.raw);
      const inTitle = testRe.test(d.titleFieldLower);
      if (tf === 0 && !inTitle) continue;

      const effectiveTf = tf || 1;
      const bm25 =
        idf *
        ((effectiveTf * (BM25_K1 + 1)) /
          (effectiveTf + BM25_K1 * (1 - BM25_B + BM25_B * (d.dl / avgdl))));

      let bonus = 0;
      if (inTitle) bonus += 3.0;
      if (d.tagsFieldLower && testRe.test(d.tagsFieldLower)) bonus += 2.5;
      if (d.headingsText && testRe.test(d.headingsText)) bonus += 2.0;
      if (d.bodyLower && testRe.test(d.bodyLower)) bonus += 1.0;

      scoredDocs.push({ doc: d, score: (bm25 + bonus) * (d.flag ? STALE_PENALTY : 1) });
    }
  } else {
    // Compute document frequency per term
    const dfMap = new Map();
    for (const term of terms) {
      let df = 0;
      for (const d of docs) {
        if (d.rawLower.includes(term) || d.titleFieldLower.includes(term)) df++;
      }
      dfMap.set(term, df);
    }

    for (const d of docs) {
      let totalScore = 0;
      let matchedTerms = 0;

      for (const term of terms) {
        const tf = countOccurrences(d.rawLower, term);
        const inTitle = d.titleFieldLower.includes(term);
        if (tf === 0 && !inTitle) continue;

        matchedTerms++;
        const df = dfMap.get(term) || 0;
        const idf = Math.log((N - df + 0.5) / (df + 0.5) + 1);
        const effectiveTf = tf || 1;
        const bm25 =
          idf *
          ((effectiveTf * (BM25_K1 + 1)) /
            (effectiveTf + BM25_K1 * (1 - BM25_B + BM25_B * (d.dl / avgdl))));

        let bonus = 0;
        if (inTitle) bonus += 3.0;
        if (d.tagsFieldLower && d.tagsFieldLower.includes(term)) bonus += 2.5;
        if (d.headingsLower && d.headingsLower.includes(term)) bonus += 2.0;
        if (d.bodyLower && d.bodyLower.includes(term)) bonus += 1.0;

        totalScore += bm25 + bonus;
      }

      if (matchedTerms > 0) {
        scoredDocs.push({ doc: d, score: totalScore * (d.flag ? STALE_PENALTY : 1) });
      }
    }
  }

  if (scoredDocs.length === 0) {
    return `No matches for "${query}"${tagFilter ? ` with tag "${tagFilter}"` : ""}.`;
  }

  scoredDocs.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.doc.file.relPath < b.doc.file.relPath
      ? -1
      : a.doc.file.relPath > b.doc.file.relPath
        ? 1
        : 0;
  });

  const outputLines = [];
  const matchedFiles = new Set();

  for (const { doc } of scoredDocs) {
    if (outputLines.length >= maxMatches) break;

    const lineCandidates = [];
    for (let i = 0; i < doc.lines.length; i++) {
      const line = doc.lines[i];
      if (!line.trim()) continue;

      let lineScore = 0;
      if (regexMode) {
        const cnt = countRegexMatches(compiled.globalRe, line);
        if (cnt === 0) continue;
        lineScore = cnt;
      } else {
        const lower = line.toLowerCase();
        let distinct = 0;
        let occ = 0;
        for (const term of terms) {
          const c = countOccurrences(lower, term);
          if (c > 0) {
            distinct++;
            occ += c;
          }
        }
        if (distinct === 0) continue;
        lineScore = distinct * 3 + occ;
      }

      if (doc.headingLines.has(i)) lineScore += 2.0;
      else if (doc.fmEndLine >= 0 && i <= doc.fmEndLine) {
        if (/^(title|tags)\s*:/i.test(line)) lineScore += 2.5;
      }

      lineCandidates.push({ lineNum: i + 1, text: line, score: lineScore });
    }

    // If matched only by filename/relPath with no matching body lines, include first non-empty line
    if (lineCandidates.length === 0) {
      const firstIdx = doc.lines.findIndex((l) => l.trim().length > 0);
      const idx = firstIdx >= 0 ? firstIdx : 0;
      lineCandidates.push({
        lineNum: idx + 1,
        text: doc.lines[idx] || doc.title,
        score: 0.5,
      });
    }

    lineCandidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.lineNum - b.lineNum;
    });

    const picked = lineCandidates.slice(0, maxPerFile);
    for (const item of picked) {
      if (outputLines.length >= maxMatches) break;
      const trimmed = item.text.trim();
      const firstIdx = findFirstMatchIndex(
        trimmed,
        regexMode,
        compiled ? compiled.testRe : null,
        terms
      );
      const snippet = formatSnippet(trimmed, firstIdx);
      outputLines.push(`${doc.file.relPath}:${item.lineNum}: ${snippet}${doc.flag}`);
      matchedFiles.add(doc.file.relPath);
    }
  }

  return `Matches (${outputLines.length} lines in ${matchedFiles.size} files, ranked):\n${outputLines.join("\n")}`;
}

const SIM_STOP = new Set(["this","that","with","from","have","para","como","uma","dos","das","não","que","the","and","for","are","was","not","you","your"]);

function simTokens(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 4 && !SIM_STOP.has(t));
}

/**
 * Light BM25 over existing notes in the same scope (01-Projects/<slug>/ or 02-Knowledge/) to warn
 * about near-duplicates when brain_write creates a NEW file. Returns up to `limit` {path,title,score}.
 */
export function findSimilarPages(vaultRoot, relPath, text, limit = 3) {
  const rel = String(relPath).replace(/\\/g, "/").replace(/^\/+/, "");
  const m = rel.match(/^(01-projects\/[^/]+|02-knowledge)\//i);
  if (!m) return [];
  const files = walkVaultFiles(vaultRoot, { subpath: m[1], extensions: [".md"] }).filter(
    (f) => f.relPath.toLowerCase() !== rel.toLowerCase()
  );
  if (files.length === 0) return [];
  const fm = parseFrontmatter(text);
  const heading = (fm.body.match(/^#\s+(.+)$/m) || [])[1] || "";
  const title = String(fm.data.title || heading || path.posix.basename(rel, ".md"));
  const titleTerms = new Set(simTokens(title + " " + path.posix.basename(rel, ".md").replace(/[-_]/g, " ")));
  const freq = new Map();
  for (const t of simTokens(fm.body)) freq.set(t, (freq.get(t) || 0) + 1);
  const bodyTerms = [...freq.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 12).map(([t]) => t);
  const terms = [...new Set([...titleTerms, ...bodyTerms])];
  if (terms.length < 2) return [];

  const docs = [];
  for (const f of files) {
    let raw;
    try { raw = fs.readFileSync(f.fullPath, "utf8"); } catch { continue; }
    const dfm = parseFrontmatter(raw);
    const h = (dfm.body.match(/^#\s+(.+)$/m) || [])[1] || "";
    const dTitle = String(dfm.data.title || h || path.posix.basename(f.relPath, ".md"));
    const lower = (dTitle + " " + path.posix.basename(f.relPath) + " " + raw).toLowerCase();
    docs.push({ relPath: f.relPath, title: dTitle, lower, titleLower: (dTitle + " " + f.relPath).toLowerCase(), dl: raw.split(/\s+/).filter(Boolean).length || 1 });
  }
  const N = docs.length;
  const avgdl = docs.reduce((a, d) => a + d.dl, 0) / N || 1;
  const df = new Map(terms.map((t) => [t, docs.filter((d) => d.lower.includes(t)).length]));
  const scored = [];
  for (const d of docs) {
    let score = 0;
    let matched = 0;
    let titleHit = false;
    for (const t of terms) {
      const tf = countOccurrences(d.lower, t);
      if (tf === 0) continue;
      matched++;
      if (d.titleLower.includes(t) && titleTerms.has(t)) titleHit = true;
      const idf = Math.log((N - df.get(t) + 0.5) / (df.get(t) + 0.5) + 1);
      score += idf * ((tf * (BM25_K1 + 1)) / (tf + BM25_K1 * (1 - BM25_B + BM25_B * (d.dl / avgdl))));
      if (titleTerms.has(t) && d.titleLower.includes(t)) score += 1.5;
    }
    // Relevance gate: a meaningful share of the new note's terms, or a title-term overlap with some body overlap.
    if (matched >= Math.max(3, Math.ceil(terms.length * 0.4)) || (titleHit && matched >= 2)) {
      scored.push({ path: d.relPath, title: d.title, score: Math.round(score * 10) / 10 });
    }
  }
  scored.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : 1));
  return scored.slice(0, limit);
}
