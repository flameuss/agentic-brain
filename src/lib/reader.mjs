import fs from "node:fs";
import path from "node:path";
import {
  extractWikilinks,
  findBacklinks,
  resolveWikilink,
  safeResolve,
  shortHash,
  walkVaultFiles,
} from "./vault.mjs";

function clampMaxChars(val) {
  if (val === undefined || val === null || val === "") return 12000;
  const n = Number(val);
  if (!Number.isFinite(n)) return 12000;
  return Math.min(60000, Math.max(500, Math.floor(n)));
}

function truncateToBudget(text, maxChars, reportedBudget = maxChars) {
  if (text.length <= maxChars) return text;

  const lines = text.split("\n");
  const reserve = 180;
  const budget = Math.max(80, maxChars - reserve);

  const kept = [];
  let used = 0;
  let midLineCut = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const addLen = (kept.length > 0 ? 1 : 0) + line.length;
    if (used + addLen > budget) {
      if (kept.length === 0) {
        kept.push(line.slice(0, budget));
        midLineCut = true;
      }
      break;
    }
    kept.push(line);
    used += addLen;
  }

  const remainingLines = midLineCut ? lines.length : Math.max(0, lines.length - kept.length);
  const notice =
    `\n\n[Truncated at line boundary (max_chars=${reportedBudget}, ${remainingLines} line(s) remaining). ` +
    `Use outline=true, section, or start_line/end_line to read more.]`;

  return kept.join("\n") + notice;
}

function finalizeWithLinks(noteContent, linksBlock, maxChars) {
  if (!linksBlock) {
    return truncateToBudget(noteContent, maxChars, maxChars);
  }
  if (noteContent.length + linksBlock.length <= maxChars) {
    return noteContent + linksBlock;
  }
  const contentBudget = Math.max(200, maxChars - linksBlock.length);
  return truncateToBudget(noteContent, contentBudget, maxChars) + linksBlock;
}

function findFrontmatterEndLine(lines) {
  if (lines.length < 2) return -1;
  if (!/^\uFEFF?---[ \t]*$/.test(lines[0])) return -1;
  for (let i = 1; i < lines.length; i++) {
    if (/^---[ \t]*$/.test(lines[i])) return i;
  }
  return -1;
}

function extractHeadings(lines) {
  const headings = [];
  const fmEnd = findFrontmatterEndLine(lines);
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;

  for (let i = fmEnd + 1; i < lines.length; i++) {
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
      const hm = line.match(/^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+[ \t]*)?$/);
      if (hm) {
        headings.push({
          lineNum: i + 1,
          level: hm[1].length,
          title: hm[2].trim(),
          rawHeading: line.trim(),
        });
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

  return headings;
}

function buildLinksBlock(vaultRoot, relPath, rawText) {
  const allFiles = walkVaultFiles(vaultRoot, { includeArchive: true, extensions: null });
  const outgoingTargets = extractWikilinks(rawText);
  const outgoingEntries = [];
  const seenOut = new Set();

  for (const target of outgoingTargets) {
    const resolved = resolveWikilink(vaultRoot, target, {
      includeArchive: true,
      files: allFiles,
    });
    const entry = resolved ? resolved : `${target} (broken)`;
    if (!seenOut.has(entry)) {
      seenOut.add(entry);
      outgoingEntries.push(entry);
    }
  }

  const backlinks = findBacklinks(vaultRoot, relPath);

  return [
    "--- Links ---",
    `Outgoing: ${outgoingEntries.length ? outgoingEntries.join(", ") : "(none)"}`,
    `Backlinks: ${backlinks.length ? backlinks.join(", ") : "(none)"}`,
  ].join("\n");
}

function resolveTargetFile(vaultRoot, rawPathArg) {
  const root = path.resolve(vaultRoot);
  const rawInput = String(rawPathArg ?? "").trim();
  if (!rawInput) {
    throw new Error("Provide either 'path' or 'bootstrap_project'.");
  }

  // Explicit [[wikilink]]
  if (rawInput.startsWith("[[") && rawInput.endsWith("]]")) {
    const resolved = resolveWikilink(root, rawInput, { includeArchive: true });
    if (!resolved) {
      throw new Error(`Wikilink not found: ${rawInput}`);
    }
    return {
      relPath: resolved,
      fullPath: safeResolve(root, resolved),
    };
  }

  // Try literal relative path first (safeResolve still rejects path traversal!)
  const literalFull = safeResolve(root, rawInput);
  if (fs.existsSync(literalFull) && fs.statSync(literalFull).isFile()) {
    const relPath = path.relative(root, literalFull).replace(/\\/g, "/");
    return { relPath, fullPath: literalFull };
  }

  // Fallback to wikilink resolution if literal file does not exist
  const resolved = resolveWikilink(root, rawInput, { includeArchive: true });
  if (resolved) {
    return {
      relPath: resolved,
      fullPath: safeResolve(root, resolved),
    };
  }

  throw new Error(`File not found: ${rawInput}`);
}

/**
 * Handle brain_read tool calls.
 * Supports bootstrap_project, path (relative or [[wikilink]]), outline, section,
 * start_line/end_line, max_chars budget truncation, and with_links.
 */
export function handleRead(vaultRoot, args = {}) {
  const maxChars = clampMaxChars(args.max_chars);

  if (args.bootstrap_project !== undefined && args.bootstrap_project !== null && String(args.bootstrap_project).trim() !== "") {
    const slug = String(args.bootstrap_project).trim();
    if (
      slug.includes("/") ||
      slug.includes("\\") ||
      slug.includes("..") ||
      slug === "."
    ) {
      throw new Error(
        `Invalid project slug "${slug}": must be a single folder segment under 01-Projects/ (no '/', '\\', or '..').`
      );
    }
    const files = ["00-MOC.md", "01-Active-Context.md"];
    const parts = [];

    for (const file of files) {
      const rel = path.posix.join("01-Projects", slug, file);
      const full = safeResolve(vaultRoot, rel);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        const raw = fs.readFileSync(full, "utf8");
        const hash = shortHash(raw);
        const normalized = raw.replace(/\r\n/g, "\n");
        parts.push(`=== 01-Projects/${slug}/${file} [hash:${hash}] ===\n${normalized}`);
      }
    }

    if (parts.length === 0) {
      throw new Error(`Project not found: 01-Projects/${slug} (neither 00-MOC.md nor 01-Active-Context.md exists).`);
    }

    return truncateToBudget(parts.join("\n\n"), maxChars);
  }

  if (!args.path) {
    throw new Error("Provide either 'path' or 'bootstrap_project'.");
  }

  const { relPath, fullPath } = resolveTargetFile(vaultRoot, args.path);
  const raw = fs.readFileSync(fullPath, "utf8");
  const hash = shortHash(raw);
  const lines = raw.split(/\r?\n/);
  const totalLines = lines.length;
  const linksBlock = args.with_links ? `\n\n${buildLinksBlock(vaultRoot, relPath, raw)}` : "";

  // Mode 1: outline (exempt from max_chars truncation)
  if (args.outline) {
    const headings = extractHeadings(lines);
    const header = `[Outline: ${relPath} | ${totalLines} lines | hash:${hash}]`;
    const body = headings.length
      ? headings.map((h) => `L${h.lineNum}: ${h.rawHeading}`).join("\n")
      : "(no headings)";
    return `${header}\n${body}${linksBlock}`;
  }

  // Mode 2: section extraction
  if (args.section !== undefined && args.section !== null && String(args.section).trim() !== "") {
    const querySec = String(args.section).trim();
    const needle = querySec.toLowerCase();
    const headings = extractHeadings(lines);

    let targetIdx = headings.findIndex((h) => h.title.toLowerCase() === needle);
    if (targetIdx === -1) {
      targetIdx = headings.findIndex((h) => h.title.toLowerCase().includes(needle));
    }

    if (targetIdx === -1) {
      const avail = headings.length
        ? headings.map((h) => `L${h.lineNum}: ${h.rawHeading}`).join("\n")
        : "(no headings in file)";
      throw new Error(`Section "${querySec}" not found in ${relPath}. Available headings:\n${avail}`);
    }

    const found = headings[targetIdx];
    const startLine = found.lineNum;
    let endLine = totalLines;
    for (let i = targetIdx + 1; i < headings.length; i++) {
      if (headings[i].level <= found.level) {
        endLine = headings[i].lineNum - 1;
        break;
      }
    }

    const slice = lines
      .slice(startLine - 1, endLine)
      .map((l, idx) => `${startLine + idx}: ${l}`);
    const header = `[Section "${found.title}" Lines ${startLine}-${endLine} of ${totalLines} | hash:${hash}]`;
    const noteContent = `${header}\n${slice.join("\n")}`;
    return finalizeWithLinks(noteContent, linksBlock, maxChars);
  }

  // Mode 3: line range slice
  if (args.start_line !== undefined || args.end_line !== undefined) {
    const rawStart = args.start_line !== undefined && args.start_line !== null ? Number(args.start_line) : 1;
    const rawEnd = args.end_line !== undefined && args.end_line !== null ? Number(args.end_line) : totalLines;

    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) {
      throw new Error("start_line and end_line must be valid numbers.");
    }

    const s = Math.max(1, Math.floor(rawStart));
    const e = Math.min(totalLines, Math.floor(rawEnd));

    if (s > totalLines) {
      throw new Error(`start_line (${s}) exceeds file length (${totalLines} lines) in ${relPath}.`);
    }
    if (e < s) {
      throw new Error(`end_line (${e}) must be >= start_line (${s}).`);
    }

    const slice = lines.slice(s - 1, e).map((l, idx) => `${s + idx}: ${l}`);
    const header = `[Lines ${s}-${e} of ${totalLines} | hash:${hash}]`;
    const noteContent = `${header}\n${slice.join("\n")}`;
    return finalizeWithLinks(noteContent, linksBlock, maxChars);
  }

  // Mode 4: full file read
  const header = `[File: ${relPath} | ${totalLines} lines | hash:${hash}]`;
  const noteContent = `${header}\n${lines.join("\n")}`;
  return finalizeWithLinks(noteContent, linksBlock, maxChars);
}
