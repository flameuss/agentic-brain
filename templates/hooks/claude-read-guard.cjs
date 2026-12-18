#!/usr/bin/env node
'use strict';

const fs = require('node:fs');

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

const MAX_BYTES = Number(process.env.AGENTIC_BRAIN_GUARD_MAX_BYTES) || 15360; // 15 KB
const MAX_BOUNDED_LINES = Number(process.env.AGENTIC_BRAIN_GUARD_MAX_LINES) || 150;

let raw = '';
let finished = false;

function failOpen() {
  if (finished) return;
  finished = true;
  process.exit(0);
}

function isInsideVault(filePath) {
  const norm = filePath.replace(/\\/g, '/').toLowerCase();
  let vault = '';
  try {
    vault = resolveVault().vault;
  } catch (_) {
    // fall through to the path heuristic below
  }
  const vaultNorm = vault.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  if (vaultNorm && (norm === vaultNorm || norm.startsWith(vaultNorm + '/'))) {
    return true;
  }
  return norm.includes('/agentic-brain/');
}

function handleInput() {
  if (finished) return;
  finished = true;
  try {
    if (!raw || !raw.trim()) {
      process.exit(0);
    }
    const data = JSON.parse(raw);
    if (!data || data.tool_name !== 'Read') {
      process.exit(0);
    }
    const input = data.tool_input || {};
    const filePath = typeof input.file_path === 'string' ? input.file_path : '';
    if (!filePath || !isInsideVault(filePath)) {
      process.exit(0);
    }

    const limit = input.limit;
    if (typeof limit === 'number' && limit > 0 && limit <= MAX_BOUNDED_LINES) {
      process.exit(0);
    }

    const stat = fs.statSync(filePath);
    if (stat && stat.isFile() && stat.size > MAX_BYTES) {
      const sizeKb = Math.round(stat.size / 1024);
      const maxKb = Math.round(MAX_BYTES / 1024);
      const out = {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason:
            `[Agentic-Brain Token Guard] Arquivo tem ${sizeKb} KB (> ${maxKb} KB). ` +
            'Nunca use Read bruto em notas grandes do Agentic-Brain. Use ' +
            'brain_read(outline=true) primeiro e depois brain_read(section=...) ' +
            `ou brain_search (ou Read com limit <= ${MAX_BOUNDED_LINES} linhas apenas se o MCP estiver indisponível).`,
        },
      };
      process.stdout.write(JSON.stringify(out) + '\n');
    }
  } catch (_) {
    // Fail open on parse, stat, or unexpected errors
  }
  process.exit(0);
}

const timer = setTimeout(failOpen, 3000);
timer.unref();

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  raw += chunk;
});
process.stdin.on('end', handleInput);
process.stdin.on('error', failOpen);
