#!/usr/bin/env node
'use strict';
// Antigravity SessionStart hook: emits a 2-3 line systemMessage ONLY when cwd or workspacePaths
// matches an active project's "Local Path" in _INDEX.md. Strict protojson output ({} on no-match/error).

const fs = require('node:fs');
const path = require('node:path');

// BEGIN resolveVault
const _fs = require('node:fs');
const _os = require('node:os');
const _path = require('node:path');

function configFilePath(env, platform, home) {
  if (env.AGENTIC_BRAIN_CONFIG) return env.AGENTIC_BRAIN_CONFIG;
  if (platform === 'win32') {
    const base = env.APPDATA || _path.join(env.USERPROFILE || home, 'AppData', 'Roaming');
    return _path.join(base, 'agentic-brain', 'config.json');
  }
  const base = env.XDG_CONFIG_HOME || _path.join(home, '.config');
  return _path.join(base, 'agentic-brain', 'config.json');
}

function readUserConfig(file) {
  try {
    const cfg = JSON.parse(_fs.readFileSync(file, 'utf8'));
    return cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : {};
  } catch (_) {
    return {};
  }
}

// Precedence: env AGENTIC_BRAIN_VAULT > explicit CLI arg > config.json (vaultPath) > ~/Agentic-Brain.
function resolveVault(opts) {
  const o = opts || {};
  const env = o.env || process.env;
  const platform = o.platform || process.platform;
  const home = o.home || env.HOME || env.USERPROFILE || _os.homedir();
  const configPath = configFilePath(env, platform, home);
  const config = readUserConfig(configPath);
  let vault;
  let source;
  if (env.AGENTIC_BRAIN_VAULT) {
    vault = env.AGENTIC_BRAIN_VAULT;
    source = 'env';
  } else if (o.cliArg) {
    vault = o.cliArg;
    source = 'cli';
  } else if (typeof config.vaultPath === 'string' && config.vaultPath.trim()) {
    vault = config.vaultPath.trim();
    source = 'config';
  } else {
    vault = _path.join(home, 'Agentic-Brain');
    source = 'default';
  }
  return {
    vault: _path.resolve(vault),
    source,
    configPath,
    config,
    externalGitDir: typeof config.externalGitDir === 'string' && config.externalGitDir.trim() ? config.externalGitDir.trim() : null,
  };
}
// END resolveVault

const TIMEOUT_MS = 1400;
const STALE_DAYS = 30;
let raw = '';
let finished = false;

function respond(obj) {
  if (finished) return;
  finished = true;
  try {
    process.stdout.write(JSON.stringify(obj) + '\n');
  } catch (_) {
    // fail-open
  }
  process.exit(0);
}

function isWin(p) {
  return process.platform === 'win32' || /^[A-Za-z]:[\\/]/.test(p);
}

function normPath(p) {
  let n = String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  if (isWin(p)) n = n.toLowerCase();
  return n;
}

function cell(s) {
  return String(s || '').replace(/`/g, '').trim();
}

function parseProjects(text) {
  const out = [];
  let cols = null;
  for (const line of text.split(/\r?\n/)) {
    if (!/^\s*\|/.test(line)) {
      cols = null;
      continue;
    }
    const cells = line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
    if (!cols) {
      const lower = cells.map((c) => cell(c).toLowerCase());
      const s = lower.findIndex((c) => c.includes('slug') || c.includes('folder') || c.includes('pasta'));
      const p = lower.findIndex((c) => c.includes('local path') || c.includes('caminho local'));
      if (s >= 0 && p >= 0) cols = { s, p, st: lower.findIndex((c) => c === 'status') };
      continue;
    }
    if (/^[\s|:-]+$/.test(line)) continue;
    const m = cell(cells[cols.s]).match(/01-Projects\/([^/\s]+)/i);
    if (!m) continue;
    const status = cols.st >= 0 ? cell(cells[cols.st]).toLowerCase() : 'active';
    if (!status.includes('active')) continue;
    for (const lp of cell(cells[cols.p]).split(/<br\s*\/?>|;/i)) {
      const p = lp.replace(/^\[\[|\]\]$/g, '').trim();
      if (p && (path.isAbsolute(p) || /^[A-Za-z]:[\\/]/.test(p))) out.push({ slug: m[1], local: p });
    }
  }
  return out;
}

function staleNote(vault, slug) {
  try {
    const f = path.join(vault, '01-Projects', slug, '01-Active-Context.md');
    const t = fs.readFileSync(f, 'utf8');
    const m = t.match(/^---[\s\S]*?^updated:\s*["']?(\d{4})-(\d{2})-(\d{2})/m);
    if (!m) return '';
    const days = Math.floor((Date.now() - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 86400000);
    return days > STALE_DAYS ? `01-Active-Context.md desatualizado (${days}d); atualize ao final da sessão.` : '';
  } catch (_) {
    return '';
  }
}

function run() {
  if (finished) return;
  try {
    const candidates = [];
    try {
      const payload = raw.trim() ? JSON.parse(raw) : null;
      if (payload && typeof payload.cwd === 'string' && payload.cwd) candidates.push(payload.cwd);
      if (payload && Array.isArray(payload.workspacePaths)) {
        for (const wp of payload.workspacePaths) {
          if (typeof wp === 'string' && wp) candidates.push(wp);
        }
      }
    } catch (_) {
      // ignore invalid stdin JSON
    }
    if (candidates.length === 0) candidates.push(process.cwd());

    const vault = resolveVault().vault;
    const index = fs.readFileSync(path.join(vault, '_INDEX.md'), 'utf8');
    const projects = parseProjects(index);
    let best = null;
    for (const c of candidates) {
      const here = normPath(c);
      for (const p of projects) {
        const lp = normPath(p.local);
        if (lp && (here === lp || here.startsWith(lp + '/')) && (!best || lp.length > best.len)) {
          best = { slug: p.slug, len: lp.length };
        }
      }
    }
    if (best) {
      const lines = [
        `[Agentic-Brain] Projeto ativo detectado: ${best.slug}.`,
        `Carregue o contexto: brain_read(bootstrap_project="${best.slug}").`,
      ];
      const warn = staleNote(vault, best.slug);
      if (warn) lines.push(warn);
      return respond({
        injectSteps: [{ systemMessage: { systemMessage: lines.join('\n') } }],
      });
    }
  } catch (_) {
    // fail-open
  }
  return respond({});
}

setTimeout(() => respond({}), TIMEOUT_MS);
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => {
  raw += c;
});
process.stdin.on('end', run);
process.stdin.on('error', () => respond({}));
