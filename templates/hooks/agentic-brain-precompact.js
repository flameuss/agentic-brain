#!/usr/bin/env node
'use strict';

const MSG =
  '[Agentic-Brain] Context compaction triggered. Before or right after compaction, ' +
  'if active project state, decisions (ADR), or progress changed in this session, ' +
  'persist a concise update to the central vault via brain_write (01-Active-Context.md <= 100 lines, ' +
  '03-Decisions.md, 04-Progress.md) — never store secrets and never create local agentic-brain/.';

let done = false;
function emit() {
  if (done) return;
  done = true;
  try {
    process.stdout.write(JSON.stringify({ systemMessage: MSG }) + '\n');
  } catch (_) {
    // Never fail compaction
  }
  process.exit(0);
}

const timer = setTimeout(emit, 1500);
timer.unref();
process.stdin.resume();
process.stdin.on('end', emit);
process.stdin.on('error', emit);
