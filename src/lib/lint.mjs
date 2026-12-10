import fs from "node:fs";
import path from "node:path";
import {
  safeResolve,
  shortHash,
  walkVaultFiles,
  parseFrontmatter,
  extractWikilinks,
  resolveWikilink,
} from "./vault.mjs";

const IGNORED_DIRS = new Set([".obsidian", ".git", "node_modules"]);

const LINE_BUDGETS = new Map([
  ["00-moc.md", 60],
  ["01-active-context.md", 100],
  ["02-architecture.md", 150],
]);

const ORPHAN_EXCLUDED_BASENAMES = new Set([
  "00-moc.md",
  "_readme.md",
  "preferences.md",
]);

function normalizePosix(p) {
  return String(p || "").replace(/\\/g, "/");
}

function isTemplatePath(relPosix) {
  return relPosix.toLowerCase().startsWith("00-system/templates/");
}

function isArchivePath(relPosix) {
  return relPosix.toLowerCase().startsWith("03-archive/");
}

function hasIgnoredSegment(vaultRoot, targetFull) {
  const rel = normalizePosix(path.relative(path.resolve(vaultRoot), targetFull));
  if (!rel || rel === ".") return false;
  return rel.split("/").some((seg) => IGNORED_DIRS.has(seg.toLowerCase()));
}

function countLines(text) {
  if (!text) return 0;
  return text.replace(/\r?\n$/, "").split(/\r?\n/).length;
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseDateDaysAgo(dateStr, now = new Date()) {
  const m = String(dateStr || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const parsedMs = Date.UTC(y, mo, d);
  const check = new Date(parsedMs);
  if (
    Number.isNaN(parsedMs) ||
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  const todayUtcMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  return Math.floor((todayUtcMs - parsedMs) / 86_400_000);
}

function listSubpathFiles(vaultRoot, targetFull) {
  const out = [];
  const rootStat = fs.statSync(targetFull);
  if (rootStat.isFile()) {
    const rel = normalizePosix(path.relative(vaultRoot, targetFull));
    out.push({ rel, size: rootStat.size });
    return out;
  }

  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name.toLowerCase())) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const st = fs.statSync(full);
        const rel = normalizePosix(path.relative(vaultRoot, full));
        out.push({ rel, size: st.size });
      }
    }
  }

  walk(targetFull);
  out.sort((a, b) => a.rel.localeCompare(b.rel));
  return out;
}

function runVaultLint(vaultRoot, subpath = "") {
  const subpathRaw = String(subpath || "").trim();
  let subpathNorm = "";
  if (subpathRaw) {
    const targetFull = safeResolve(vaultRoot, subpathRaw);
    if (hasIgnoredSegment(vaultRoot, targetFull)) {
      throw new Error(
        `Access denied: ignored directory in subpath "${subpathRaw}".`
      );
    }
    if (!fs.existsSync(targetFull)) {
      throw new Error(`Subpath not found: ${subpathRaw}`);
    }
    const relFromRoot = normalizePosix(
      path.relative(path.resolve(vaultRoot), targetFull)
    );
    subpathNorm = relFromRoot === "." ? "" : relFromRoot.replace(/^\/+|\/+$/g, "");
  }
  const subpathLower = subpathNorm.toLowerCase();

  // Single filesystem walk across the vault (reused for wikilink resolution & single-pass backlinks)
  const allVaultFiles = walkVaultFiles(vaultRoot, {
    includeArchive: true,
    extensions: null,
  });

  const allActiveMdFiles = allVaultFiles.filter((file) => {
    const rel = normalizePosix(file.relPath);
    return rel.toLowerCase().endsWith(".md") && !isArchivePath(rel);
  });

  const issues = {
    line_budgets: [],
    broken_links: [],
    unindexed_projects: [],
    missing_frontmatter: [],
    stale_projects: [],
    orphan_notes: [],
  };

  const backlinkCounts = new Map();
  const orphanCandidates = [];
  let scopedMdCount = 0;

  for (const file of allActiveMdFiles) {
    const rel = normalizePosix(file.relPath);
    const relLower = rel.toLowerCase();
    const inScope =
      !subpathLower ||
      relLower === subpathLower ||
      relLower.startsWith(`${subpathLower}/`);

    if (inScope) scopedMdCount += 1;

    const text = fs.readFileSync(file.fullPath, "utf8");
    const isTpl = isTemplatePath(rel);
    const baseLower = path.posix.basename(rel).toLowerCase();

    // 1. line_budgets
    if (inScope && !isTpl && LINE_BUDGETS.has(baseLower)) {
      const budget = LINE_BUDGETS.get(baseLower);
      const lineCount = countLines(text);
      if (lineCount > budget) {
        issues.line_budgets.push(
          `${rel}: ${lineCount} lines (budget <= ${budget})`
        );
      }
    }

    // 2. broken_links + single-pass backlink graph accumulation
    const links = extractWikilinks(text);
    const seenTargets = new Set();
    for (const link of links) {
      const resolved = resolveWikilink(vaultRoot, link, {
        includeArchive: true,
        files: allVaultFiles,
      });
      if (!resolved) {
        if (inScope && !isTpl) {
          issues.broken_links.push(`${rel}: [[${link}]]`);
        }
        continue;
      }
      const resolvedLower = normalizePosix(resolved).toLowerCase();
      if (resolvedLower !== relLower && !seenTargets.has(resolvedLower)) {
        seenTargets.add(resolvedLower);
        backlinkCounts.set(
          resolvedLower,
          (backlinkCounts.get(resolvedLower) || 0) + 1
        );
      }
    }

    // 4. missing_frontmatter
    let fm = null;
    if (inScope && !isTpl) {
      fm = parseFrontmatter(text);
      if (!fm || !fm.hasFrontmatter) {
        issues.missing_frontmatter.push(rel);
      }
    }

    // 5. stale_projects
    if (inScope && /^01-projects\/[^/]+\/01-active-context\.md$/i.test(rel)) {
      if (!fm) fm = parseFrontmatter(text);
      const status = String(fm?.data?.status ?? "").trim().toLowerCase();
      const updatedRaw = String(fm?.data?.updated ?? "").trim();
      if (status === "active" && updatedRaw) {
        const daysAgo = parseDateDaysAgo(updatedRaw);
        if (daysAgo !== null && daysAgo > 30) {
          issues.stale_projects.push(
            `${rel} (updated: ${updatedRaw}, ${daysAgo}d ago)`
          );
        }
      }
    }

    // 6. orphan_notes (collect candidates; resolved after single-pass backlink map completes)
    if (
      inScope &&
      !isTpl &&
      /^(?:01-projects|02-knowledge)\//i.test(rel) &&
      !ORPHAN_EXCLUDED_BASENAMES.has(baseLower)
    ) {
      orphanCandidates.push({ rel, relLower });
    }
  }

  for (const { rel, relLower } of orphanCandidates) {
    if ((backlinkCounts.get(relLower) || 0) === 0) {
      issues.orphan_notes.push(rel);
    }
  }

  // 3. unindexed_projects
  const shouldCheckProjects =
    !subpathLower ||
    subpathLower === "01-projects" ||
    subpathLower.startsWith("01-projects/");

  if (shouldCheckProjects) {
    const projectsDir = safeResolve(vaultRoot, "01-Projects");
    if (fs.existsSync(projectsDir) && fs.statSync(projectsDir).isDirectory()) {
      const indexPath = safeResolve(vaultRoot, "_INDEX.md");
      const indexText = fs.existsSync(indexPath)
        ? fs.readFileSync(indexPath, "utf8")
        : "";

      const scopedSlug = subpathLower.startsWith("01-projects/")
        ? subpathLower.split("/")[1] || null
        : null;

      const entries = fs
        .readdirSync(projectsDir, { withFileTypes: true })
        .filter(
          (e) =>
            e.isDirectory() &&
            !e.name.startsWith(".") &&
            !IGNORED_DIRS.has(e.name.toLowerCase())
        )
        .sort((a, b) => a.name.localeCompare(b.name));

      for (const entry of entries) {
        if (scopedSlug && entry.name.toLowerCase() !== scopedSlug) continue;
        const slugRe = new RegExp(
          `(?:^|[^A-Za-z0-9_-])${escapeRegex(entry.name)}(?:$|[^A-Za-z0-9_-])`,
          "i"
        );
        if (!slugRe.test(indexText)) {
          issues.unindexed_projects.push(`01-Projects/${entry.name}`);
        }
      }
    }
  }

  const sections = [
    ["line_budgets", issues.line_budgets],
    ["broken_links", issues.broken_links],
    ["unindexed_projects", issues.unindexed_projects],
    ["missing_frontmatter", issues.missing_frontmatter],
    ["stale_projects", issues.stale_projects],
    ["orphan_notes", issues.orphan_notes],
  ];

  const totalIssues = sections.reduce((sum, [, list]) => sum + list.length, 0);
  if (totalIssues === 0) {
    return `Vault Lint: OK (0 issues across ${scopedMdCount} markdown files).`;
  }

  const body = sections
    .filter(([, list]) => list.length > 0)
    .map(
      ([name, list]) =>
        `[${name}] (${list.length})\n` + list.map((item) => `- ${item}`).join("\n")
    )
    .join("\n\n");

  return `Vault Lint: ${totalIssues} issue(s) across ${scopedMdCount} markdown files:\n\n${body}`;
}

export function handleIndex(vaultRoot, args = {}) {
  if (!vaultRoot) throw new Error("vaultRoot is required");

  const mode = args.mode || "index";
  if (mode !== "index" && mode !== "lint") {
    throw new Error(`Unsupported mode: ${mode}. Expected 'index' or 'lint'.`);
  }

  if (mode === "lint") {
    return runVaultLint(vaultRoot, args.subpath || "");
  }

  const subpath = args.subpath ? String(args.subpath).trim() : "";
  if (!subpath) {
    const idx = safeResolve(vaultRoot, "_INDEX.md");
    if (!fs.existsSync(idx)) {
      throw new Error("Index file not found: _INDEX.md");
    }
    const raw = fs.readFileSync(idx, "utf8");
    return `Vault: ${vaultRoot} [hash:${shortHash(raw)}]\n\n` + raw;
  }

  const targetFull = safeResolve(vaultRoot, subpath);
  if (hasIgnoredSegment(vaultRoot, targetFull)) {
    throw new Error(`Access denied: ignored directory in subpath "${subpath}".`);
  }
  if (!fs.existsSync(targetFull)) {
    throw new Error(`Subpath not found: ${subpath}`);
  }

  const files = listSubpathFiles(vaultRoot, targetFull);
  if (files.length === 0) {
    return `Files under ${subpath} (0):`;
  }
  return (
    `Files under ${subpath} (${files.length}):\n` +
    files.map((f) => `${f.rel} (${f.size} B)`).join("\n")
  );
}
