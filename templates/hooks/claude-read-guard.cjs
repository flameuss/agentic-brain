#!/usr/bin/env node
'use strict';

const fs = require('node:fs');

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
  const envVault = process.env.AGENTIC_BRAIN_VAULT;
  if (envVault) {
    const vaultNorm = envVault.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    if (vaultNorm && (norm === vaultNorm || norm.startsWith(vaultNorm + '/'))) {
      return true;
    }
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
