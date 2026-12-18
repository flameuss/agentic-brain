import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { safeResolve, shortHash } from "./vault.mjs";
import { findSimilarPages } from "./search.mjs";

const ENV_SECRET_REGEX =
  /(?:(?:^|[\s"'`(\[{])(?:[A-Za-z0-9_]*?(?:PASSWORD|PASSWD|SECRET|API_KEY|ACCESS_KEY|PRIVATE_KEY|AUTH_TOKEN|BEARER_TOKEN)[A-Za-z0-9_]*)[`"']?[ \t]*=[ \t]*(?:(["'])([^"'\r\n]{8,})\1|([^\s"'`]{8,}))|(?:^[ \t]*|[{,][ \t]*)(?:(["'])(?:[A-Za-z0-9_]*?(?:PASSWORD|PASSWD|SECRET|API_KEY|ACCESS_KEY|PRIVATE_KEY|AUTH_TOKEN|BEARER_TOKEN)[A-Za-z0-9_]*)\4|(?:[A-Za-z0-9_]*?(?:PASSWORD|PASSWD|SECRET|API_KEY|ACCESS_KEY|PRIVATE_KEY|AUTH_TOKEN|BEARER_TOKEN)[A-Za-z0-9_]*))[ \t]*:[ \t]*(?:(["'])([^"'\r\n]{8,})\5|([^\s"'`,;}]{8,}))(?=[ \t]*(?:$|#|,|\}|\]|\r?\n)))/im;

function looksLikeUnquotedColonSecret(value) {
  const v = String(value || "").trim();
  if (v.length < 8) return false;
  if (/[0-9_\-!@#$%^&*+=/.~:;?\\|]/.test(v)) return true;
  if (v.length >= 16) {
    let transitions = 0;
    for (let i = 1; i < v.length; i += 1) {
      const prevUpper = v[i - 1] >= "A" && v[i - 1] <= "Z";
      const currUpper = v[i] >= "A" && v[i] <= "Z";
      if (prevUpper !== currUpper) transitions += 1;
    }
    if (transitions >= 3) return true;
  }
  return false;
}

const PLACEHOLDER_PATTERNS = [
  /^<[^>]+>$/,
  /^\$\{[^}]+\}$/,
  /your_/i,
  /changeme/i,
  /example/i,
  /placeholder/i,
  /xxxx/i,
  /redacted/i,
];

function isPlaceholderValue(value) {
  const v = String(value || "").trim();
  if (!v) return true;
  return PLACEHOLDER_PATTERNS.some((re) => re.test(v));
}

export const SECRET_PATTERNS = [
  {
    name: "pem_private_key",
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  },
  {
    name: "openai_anthropic_key",
    regex: /\bsk-[A-Za-z0-9_-]{20,}/,
  },
  {
    name: "context7_key",
    regex: /\bctx7sk-[A-Za-z0-9_-]{16,}/,
  },
  {
    name: "github_token",
    regex: /\b(?:gh[po]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/,
  },
  {
    name: "aws_access_key",
    regex: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    name: "google_api_key",
    regex: /\bAIza[0-9A-Za-z_-]{35}/,
  },
  {
    name: "slack_token",
    regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}/,
  },
  {
    name: "stripe_live_key",
    regex: /\b[sr]k_live_[A-Za-z0-9]{12,}\b/,
  },
  {
    name: "supabase_token",
    regex: /\bsbp_[A-Za-z0-9]{16,}\b/,
  },
  {
    name: "jwt_token",
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  },
  {
    name: "connection_string_password",
    regex: /(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^:\s]+:[^@\s]{4,}@/i,
  },
  {
    name: "env_secret_assignment",
    regex: ENV_SECRET_REGEX,
  },
];

export function detectSecret(content) {
  if (content === undefined || content === null) return null;
  const text = String(content);
  if (!text) return null;

  for (const { name, regex } of SECRET_PATTERNS) {
    if (name === "env_secret_assignment") {
      const flags = regex.flags.includes("g") ? regex.flags : regex.flags + "g";
      const globalRe = new RegExp(regex.source, flags);
      for (const match of text.matchAll(globalRe)) {
        const eqVal = match[2] ?? match[3];
        if (eqVal !== undefined) {
          if (eqVal.length >= 8 && !isPlaceholderValue(eqVal)) {
            return name;
          }
          continue;
        }
        const colonQuoted = match[6];
        if (colonQuoted !== undefined) {
          if (colonQuoted.length >= 8 && !isPlaceholderValue(colonQuoted)) {
            return name;
          }
          continue;
        }
        const colonUnquoted = match[7];
        if (
          colonUnquoted !== undefined &&
          colonUnquoted.length >= 8 &&
          !isPlaceholderValue(colonUnquoted) &&
          looksLikeUnquotedColonSecret(colonUnquoted)
        ) {
          return name;
        }
      }
      continue;
    }
    if (regex.test(text)) {
      return name;
    }
  }
  return null;
}

function localDateYYYYMMDD(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function touchUpdatedFrontmatter(text, today = localDateYYYYMMDD()) {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const body = bom ? text.slice(1) : text;

  const emptyFm = body.match(/^---[ \t]*(\r?\n)---[ \t]*(?=\r?\n|$)/);
  if (emptyFm) {
    const eol = emptyFm[1];
    return `${bom}---${eol}updated: ${today}${eol}---${body.slice(emptyFm[0].length)}`;
  }

  const match = body.match(
    /^---[ \t]*(\r?\n)([\s\S]*?)(\r?\n)---[ \t]*(?=\r?\n|$)/
  );
  if (!match) return text;

  const eol = match[1];
  const fmLines = match[2].split(/\r?\n/);
  let found = false;
  const updatedLines = fmLines.map((line) => {
    if (!found && /^updated\s*:/.test(line)) {
      found = true;
      return `updated: ${today}`;
    }
    return line;
  });
  if (!found) {
    updatedLines.push(`updated: ${today}`);
  }

  const newFmBlock = `---${eol}${updatedLines.join(eol)}${eol}---`;
  return bom + newFmBlock + body.slice(match[0].length);
}

function countOccurrences(haystack, needle) {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    count += 1;
    pos = idx + 1;
  }
  return count;
}

function sleepSync(ms) {
  const sab = new SharedArrayBuffer(4);
  const ia = new Int32Array(sab);
  Atomics.wait(ia, 0, 0, ms);
}

function isRetryableFsError(err) {
  const code = err && err.code;
  return code === "EPERM" || code === "EBUSY" || code === "EACCES";
}

function atomicWriteFileSync(fullPath, content) {
  const dir = path.dirname(fullPath);
  fs.mkdirSync(dir, { recursive: true });
  const rand = crypto.randomBytes(4).toString("hex");
  const tmpPath = path.join(dir, `.tmp-${process.pid}-${Date.now()}-${rand}`);
  let renamed = false;

  try {
    fs.writeFileSync(tmpPath, content, "utf8");
    const maxRetries = 4;
    let lastErr = null;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        fs.renameSync(tmpPath, fullPath);
        renamed = true;
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (isRetryableFsError(err) && attempt < maxRetries) {
          sleepSync(25 * (attempt + 1));
          continue;
        }
        break;
      }
    }

    if (!renamed) {
      if (isRetryableFsError(lastErr)) {
        // Fallback when Windows/cloud-sync lock prevents atomic replace over existing target
        fs.writeFileSync(fullPath, content, "utf8");
      } else if (lastErr) {
        throw lastErr;
      }
    }
  } finally {
    if (!renamed && fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // Ignore temp file cleanup errors
      }
    }
  }
}

export function handleWrite(vaultRoot, args = {}) {
  if (!vaultRoot) throw new Error("vaultRoot is required");
  if (!args || !args.path) throw new Error("path is required");
  if (args.content === undefined || args.content === null) {
    throw new Error("content is required");
  }

  const content = String(args.content);
  const mode = args.mode || "overwrite";
  if (mode !== "overwrite" && mode !== "append" && mode !== "patch") {
    throw new Error(`Unsupported mode: ${mode}`);
  }

  const incomingSecret = detectSecret(content);
  if (incomingSecret) {
    throw new Error(
      `Blocked: content appears to contain a secret (${incomingSecret}).`
    );
  }

  const full = safeResolve(vaultRoot, args.path);
  const fileExists = fs.existsSync(full);
  const currentText = fileExists ? fs.readFileSync(full, "utf8") : null;

  if (
    args.expected_hash !== undefined &&
    args.expected_hash !== null &&
    String(args.expected_hash).trim() !== ""
  ) {
    const expected = String(args.expected_hash).trim().toLowerCase();
    if (!fileExists) {
      throw new Error(
        `Hash mismatch: file "${args.path}" does not exist (expected hash:${expected}).`
      );
    }
    const actual = shortHash(currentText);
    if (actual !== expected) {
      throw new Error(
        `Hash mismatch for "${args.path}": expected ${expected}, actual ${actual}. Re-read the file before writing.`
      );
    }
  }

  let nextContent;
  let appendedBytes = 0;
  if (mode === "overwrite") {
    nextContent = content;
  } else if (mode === "append") {
    let appendContent = content;
    if (
      fileExists &&
      currentText &&
      currentText.includes("\r\n") &&
      appendContent.includes("\n") &&
      !appendContent.includes("\r\n")
    ) {
      appendContent = appendContent.replace(/\n/g, "\r\n");
    }
    appendedBytes = Buffer.byteLength(appendContent, "utf8");
    nextContent = (currentText ?? "") + appendContent;
  } else {
    // mode === "patch"
    if (typeof args.target !== "string" || args.target.length === 0) {
      throw new Error("target is required when mode='patch'");
    }
    if (!fileExists) {
      throw new Error(`Cannot patch non-existent file: ${args.path}`);
    }
    let effectiveTarget = args.target;
    let effectiveContent = content;
    const isCrlfFile = currentText.includes("\r\n");
    let occurrences = countOccurrences(currentText, effectiveTarget);
    if (
      occurrences === 0 &&
      isCrlfFile &&
      effectiveTarget.includes("\n") &&
      !effectiveTarget.includes("\r\n")
    ) {
      effectiveTarget = effectiveTarget.replace(/\n/g, "\r\n");
      occurrences = countOccurrences(currentText, effectiveTarget);
    }
    if (occurrences === 0) {
      throw new Error("target text not found in file");
    }
    if (occurrences > 1) {
      throw new Error(
        `ambiguous patch: target occurs ${occurrences} times; include more surrounding context`
      );
    }
    if (
      isCrlfFile &&
      effectiveContent.includes("\n") &&
      !effectiveContent.includes("\r\n")
    ) {
      effectiveContent = effectiveContent.replace(/\n/g, "\r\n");
    }
    const idx = currentText.indexOf(effectiveTarget);
    nextContent =
      currentText.slice(0, idx) +
      effectiveContent +
      currentText.slice(idx + effectiveTarget.length);
  }

  if (args.touch_updated === true) {
    nextContent = touchUpdatedFrontmatter(nextContent);
  }

  const combinedSecret = detectSecret(nextContent);
  if (combinedSecret) {
    throw new Error(
      `Blocked: resulting file appears to contain a secret (${combinedSecret}).`
    );
  }

  atomicWriteFileSync(full, nextContent);

  let similarNote = "";
  if (!fileExists) {
    try {
      const similar = findSimilarPages(vaultRoot, args.path, nextContent, 3);
      if (similar.length > 0) {
        similarNote = `\nsimilar_existing_pages: ${JSON.stringify(similar)}`;
      }
    } catch {
      // Advisory only; never fail a successful write
    }
  }

  const totalBytes = Buffer.byteLength(nextContent, "utf8");
  const newHash = shortHash(nextContent);

  if (mode === "overwrite") {
    return `Wrote ${args.path} (${totalBytes} bytes | hash:${newHash}).${similarNote}`;
  }
  if (mode === "append") {
    return `Appended to ${args.path} (+${appendedBytes} bytes, total ${totalBytes} bytes | hash:${newHash}).${similarNote}`;
  }
  return `Patched ${args.path} (${totalBytes} bytes | hash:${newHash}).`;
}
