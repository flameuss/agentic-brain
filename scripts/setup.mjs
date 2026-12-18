#!/usr/bin/env node
// agentic-brain setup / doctor — pure Node ESM, zero dependencies.
//   node scripts/setup.mjs doctor [--vault P]
//   node scripts/setup.mjs [setup] [--plan|--apply] [--vault P] [--external-git-dir P]
// Test/isolation options: --home DIR (overrides HOME/USERPROFILE/APPDATA/XDG_CONFIG_HOME), --config-file FILE.
// `setup` is a dry run (--plan) unless --apply is given; --apply is idempotent and backs up before editing.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const requireCjs = createRequire(import.meta.url);
const { resolveVault } = requireCjs("../src/lib/resolve-vault.cjs");
const CANONICAL_SRC = fs.readFileSync(path.join(here, "..", "src", "lib", "resolve-vault.cjs"), "utf8");

const BLOCK_RE = /\/\/ BEGIN resolveVault[\s\S]*?\/\/ END resolveVault/;
const CLOUD_RE = /(meu drive|my drive|google ?drive|onedrive|dropbox|icloud|mobile documents|\.gdrive)/i;

export function extractResolveBlock(text) {
  const m = String(text).match(BLOCK_RE);
  return m ? m[0].replace(/\r\n/g, "\n") : null;
}

function parseArgs(argv) {
  const out = { cmd: "setup", apply: false, opts: {} };
  const rest = [...argv];
  if (rest[0] && !rest[0].startsWith("--")) out.cmd = rest.shift();
  while (rest.length) {
    const a = rest.shift();
    if (a === "--apply") out.apply = true;
    else if (a === "--plan") out.apply = false;
    else if (["--vault", "--external-git-dir", "--home", "--config-file"].includes(a)) out.opts[a.slice(2)] = rest.shift();
    else throw new Error(`Unknown argument: ${a}`);
  }
  return out;
}

function buildEnv(opts, base = process.env) {
  const env = { ...base };
  let home = os.homedir();
  if (opts.home) {
    home = path.resolve(opts.home);
    env.HOME = home;
    env.USERPROFILE = home;
    env.APPDATA = path.join(home, "AppData", "Roaming");
    env.XDG_CONFIG_HOME = path.join(home, ".config");
  } else {
    home = env.HOME || env.USERPROFILE || home;
  }
  if (opts["config-file"]) env.AGENTIC_BRAIN_CONFIG = path.resolve(opts["config-file"]);
  return { env, home };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function expandHome(p, home) {
  return p.startsWith("~") ? path.join(home, p.slice(1)) : p;
}

export function doctor(opts = {}, base = process.env) {
  const { env, home } = buildEnv(opts, base);
  const checks = [];
  const add = (level, msg) => checks.push({ level, msg });

  // 1. vault
  const r = resolveVault({ env, home, cliArg: opts.vault });
  add("info", `vault: ${r.vault} (source: ${r.source})`);
  add("info", `config: ${r.configPath}${fs.existsSync(r.configPath) ? "" : " (absent)"}`);
  try {
    fs.accessSync(r.vault, fs.constants.R_OK);
    add("ok", "vault exists and is readable");
    if (!fs.existsSync(path.join(r.vault, "_INDEX.md"))) add("warn", "vault has no _INDEX.md (run init-vault?)");
  } catch {
    add("error", `vault not accessible: ${r.vault}`);
  }

  // 2. node
  const major = Number(process.versions.node.split(".")[0]);
  add(major >= 18 ? "ok" : "error", `node ${process.versions.node} (requires >= 18)`);
  const probe = spawnSync("node", ["--version"], { encoding: "utf8", env, windowsHide: true });
  add(probe.status === 0 ? "ok" : "warn", probe.status === 0 ? `node on PATH (${String(probe.stdout).trim()})` : "node not found on PATH (hooks/MCP launched via `node` will fail)");

  // 3. double wiring + 4. read-guard alignment
  const claudeJson = readJson(path.join(home, ".claude.json")) || {};
  const settings = readJson(path.join(home, ".claude", "settings.json")) || {};
  const mcpGlobal = [];
  const scan = (servers, where) => {
    for (const k of Object.keys(servers || {})) if (/agentic-brain|agent-brain/i.test(k)) mcpGlobal.push(`${where}:${k}`);
  };
  scan(claudeJson.mcpServers, "~/.claude.json");
  for (const [proj, v] of Object.entries(claudeJson.projects || {})) scan(v?.mcpServers, `project ${proj}`);
  const plugins = Object.entries(settings.enabledPlugins || {}).filter(([k, v]) => /agentic-brain|agent-brain/i.test(k) && v !== false).map(([k]) => k);
  const hookCmds = [];
  for (const [event, groups] of Object.entries(settings.hooks || {})) {
    for (const g of groups || []) for (const h of g.hooks || []) if (typeof h.command === "string" && /agentic-brain|read-guard/i.test(h.command)) hookCmds.push({ event, command: h.command });
  }
  if (mcpGlobal.length && plugins.length) {
    add("warn", `double wiring: MCP agentic-brain configured globally (${mcpGlobal.join(", ")}) AND via plugin (${plugins.join(", ")}). Keep only one.`);
  } else if (mcpGlobal.length > 1) {
    add("warn", `double wiring: agentic-brain MCP defined ${mcpGlobal.length}x (${mcpGlobal.join(", ")})`);
  } else {
    add("ok", "no duplicate MCP wiring detected");
  }
  const seen = new Map();
  for (const h of hookCmds) {
    const key = `${h.event}|${h.command}`;
    seen.set(key, (seen.get(key) || 0) + 1);
  }
  const dupHooks = [...seen.entries()].filter(([, n]) => n > 1);
  if (dupHooks.length) add("warn", `double wiring: duplicated hooks in settings.json (${dupHooks.map(([k]) => k).join("; ")})`);
  if (plugins.length && hookCmds.length) add("warn", "double wiring: agentic-brain hooks in settings.json while the plugin also provides hooks");

  const guards = hookCmds.map((h) => (h.command.match(/([^"'\s]*read-guard\.cjs)/) || [])[1]).filter(Boolean);
  if (!guards.length) {
    add("info", "no read-guard wired in settings.json (fine if the plugin provides it)");
  }
  const canonical = extractResolveBlock(CANONICAL_SRC);
  for (const g of new Set(guards)) {
    const file = expandHome(g, home);
    if (!fs.existsSync(file)) {
      add("error", `read-guard script not found: ${g}`);
      continue;
    }
    const block = extractResolveBlock(fs.readFileSync(file, "utf8"));
    if (block === canonical) add("ok", `read-guard aligned with resolveVault: ${g}`);
    else add("error", `read-guard NOT aligned (outdated, env-only vault => may fail open when vault comes from config.json): ${g}`);
  }

  // 5. external git + cloud .git guard
  const ext = opts["external-git-dir"] || r.externalGitDir;
  if (ext) {
    const extDir = expandHome(ext, home);
    if (fs.existsSync(path.join(extDir, "HEAD"))) add("ok", `external git dir OK: ${extDir}`);
    else add("warn", `external git dir configured but not a git dir: ${extDir}`);
  } else {
    add("info", "external git dir not configured (optional)");
  }
  if (CLOUD_RE.test(r.vault) && fs.existsSync(path.join(r.vault, ".git"))) {
    add("error", `.git found inside cloud-synced vault (${r.vault}); move it to an external git dir (externalGitDir) to avoid sync corruption`);
  }
  return { checks, resolved: r, ok: !checks.some((c) => c.level === "error") };
}

export function planSetup(opts = {}, base = process.env) {
  const { env, home } = buildEnv(opts, base);
  const r = resolveVault({ env, home, cliArg: opts.vault });
  const current = readJson(r.configPath) || {};
  const next = { ...current };
  next.vaultPath = opts.vault ? path.resolve(opts.vault) : current.vaultPath || r.vault;
  if (opts["external-git-dir"]) next.externalGitDir = path.resolve(opts["external-git-dir"]);
  const changed = JSON.stringify(current) !== JSON.stringify(next) || !fs.existsSync(r.configPath);
  return { configPath: r.configPath, current, next, changed, exists: fs.existsSync(r.configPath) };
}

export function applySetup(opts = {}, base = process.env) {
  const plan = planSetup(opts, base);
  if (!plan.changed) return { ...plan, backup: null, wrote: false };
  let backup = null;
  if (plan.exists) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    backup = `${plan.configPath}.bak-${stamp}`;
    fs.copyFileSync(plan.configPath, backup);
  }
  fs.mkdirSync(path.dirname(plan.configPath), { recursive: true });
  fs.writeFileSync(plan.configPath, JSON.stringify(plan.next, null, 2) + "\n", "utf8");
  return { ...plan, backup, wrote: true };
}

function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }
  const { cmd, apply, opts } = parsed;
  if (cmd === "doctor") {
    const res = doctor(opts);
    const tag = { ok: "[ok]   ", info: "[info] ", warn: "[warn] ", error: "[FAIL] " };
    for (const c of res.checks) console.log(tag[c.level] + c.msg);
    console.log(res.ok ? "doctor: OK" : "doctor: problems found");
    process.exit(res.ok ? 0 : 1);
  }
  if (cmd === "setup") {
    if (apply) {
      const res = applySetup(opts);
      if (!res.wrote) console.log(`apply: nothing to do (${res.configPath} already up to date)`);
      else {
        if (res.backup) console.log(`backup: ${res.backup}`);
        console.log(`wrote: ${res.configPath}\n${JSON.stringify(res.next, null, 2)}`);
      }
    } else {
      const res = planSetup(opts);
      console.log("PLAN (dry-run, nothing written; pass --apply to execute)");
      if (!res.changed) console.log(`no changes: ${res.configPath} already up to date`);
      else {
        console.log(`${res.exists ? "update" : "create"}: ${res.configPath}${res.exists ? " (timestamped backup first)" : ""}`);
        console.log(JSON.stringify(res.next, null, 2));
      }
    }
    return;
  }
  console.error(`Unknown command: ${cmd} (use: doctor | setup)`);
  process.exit(2);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
