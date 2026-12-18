#!/usr/bin/env node
// agentic-brain setup / doctor — pure Node ESM, zero dependencies.
//   node scripts/setup.mjs doctor [--vault P]
//   node scripts/setup.mjs [setup] [--plan|--apply] [--vault P] [--external-git-dir P] [--client NAME] [--server P]
// Supported --client targets:
//   claude-code, claude-desktop, antigravity, gemini-cli, codex, grok, cursor, windsurf, vscode, opencode
// Test/isolation options: --home DIR (overrides HOME/USERPROFILE/APPDATA/XDG_CONFIG_HOME), --config-file FILE.
// `setup` is a dry run (--plan) unless --apply is given; --apply is idempotent and backs up before editing.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SERVER_PATH = path.resolve(here, "..", "src", "server.mjs");
const requireCjs = createRequire(import.meta.url);
const { resolveVault } = requireCjs("../src/lib/resolve-vault.cjs");
const CANONICAL_SRC = fs.readFileSync(path.join(here, "..", "src", "lib", "resolve-vault.cjs"), "utf8");

const BLOCK_RE = /\/\/ BEGIN resolveVault[\s\S]*?\/\/ END resolveVault/;
const CLOUD_RE = /(meu drive|my drive|google ?drive|onedrive|dropbox|icloud|mobile documents|\.gdrive)/i;

export const SUPPORTED_CLIENTS = [
  "claude-code",
  "claude-desktop",
  "antigravity",
  "gemini-cli",
  "codex",
  "grok",
  "cursor",
  "windsurf",
  "vscode",
  "opencode",
];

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
    else if (["--vault", "--external-git-dir", "--home", "--config-file", "--client", "--server", "--cwd"].includes(a)) {
      out.opts[a.slice(2)] = rest.shift();
    } else throw new Error(`Unknown argument: ${a}`);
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

export function clientTarget(client, { home, env, platform = process.platform, cwd = process.cwd() }) {
  const key = String(client || "").toLowerCase();
  const appData = env.APPDATA || path.join(home, "AppData", "Roaming");
  const xdg = env.XDG_CONFIG_HOME || path.join(home, ".config");

  switch (key) {
    case "claude-code":
      return { client: key, format: "json", rootKey: "mcpServers", file: path.join(home, ".claude.json") };
    case "claude-desktop": {
      const base =
        platform === "win32"
          ? path.join(appData, "Claude")
          : platform === "darwin"
            ? path.join(home, "Library", "Application Support", "Claude")
            : path.join(xdg, "Claude");
      return { client: key, format: "json", rootKey: "mcpServers", file: path.join(base, "claude_desktop_config.json") };
    }
    case "antigravity":
      return { client: key, format: "json", rootKey: "mcpServers", file: path.join(home, ".gemini", "config", "mcp_config.json") };
    case "gemini-cli":
      return { client: key, format: "json", rootKey: "mcpServers", file: path.join(home, ".gemini", "settings.json") };
    case "cursor":
      return { client: key, format: "json", rootKey: "mcpServers", file: path.join(home, ".cursor", "mcp.json") };
    case "windsurf":
      return { client: key, format: "json", rootKey: "mcpServers", file: path.join(home, ".codeium", "windsurf", "mcp_config.json") };
    case "vscode":
      return { client: key, format: "json", rootKey: "servers", file: path.join(path.resolve(cwd), ".vscode", "mcp.json") };
    case "opencode":
      return { client: key, format: "opencode", rootKey: "mcp", file: path.join(xdg, "opencode", "opencode.json") };
    case "codex":
      return { client: key, format: "toml", file: path.join(home, ".codex", "config.toml") };
    case "grok":
      return { client: key, format: "toml", file: path.join(home, ".grok", "config.toml") };
    default:
      throw new Error(`Unsupported --client "${client}". Supported: ${SUPPORTED_CLIENTS.join(", ")}`);
  }
}

function tomlStr(s) {
  return JSON.stringify(String(s));
}

function upsertTomlServer(currentText, serverPath, vaultPath) {
  const header = "[mcp_servers.agentic-brain]";
  const block = [
    header,
    `command = "node"`,
    `args = [${tomlStr(serverPath)}]`,
    `env = { AGENTIC_BRAIN_VAULT = ${tomlStr(vaultPath)} }`,
  ].join("\n");

  const norm = String(currentText || "").replace(/\r\n/g, "\n");
  const re = /^\[mcp_servers\.agentic-brain\]\r?\n(?:(?!^\[)[\s\S]*?)?(?=\n\[|$)/m;
  if (re.test(norm)) {
    return norm.replace(re, block).trimEnd() + "\n";
  }
  const trimmed = norm.trimEnd();
  return (trimmed ? trimmed + "\n\n" : "") + block + "\n";
}

function renderClientContent(target, currentText, serverPath, vaultPath) {
  if (target.format === "toml") {
    return upsertTomlServer(currentText, serverPath, vaultPath);
  }
  const current = currentText ? JSON.parse(currentText) : {};
  const next = { ...current };
  const rk = target.rootKey;
  next[rk] = { ...(next[rk] && typeof next[rk] === "object" ? next[rk] : {}) };
  if (target.format === "opencode") {
    next[rk]["agentic-brain"] = {
      type: "local",
      command: ["node", serverPath],
      environment: { AGENTIC_BRAIN_VAULT: vaultPath },
    };
  } else if (target.client === "vscode") {
    next[rk]["agentic-brain"] = {
      type: "stdio",
      command: "node",
      args: [serverPath],
      env: { AGENTIC_BRAIN_VAULT: vaultPath },
    };
  } else {
    next[rk]["agentic-brain"] = {
      command: "node",
      args: [serverPath],
      env: { AGENTIC_BRAIN_VAULT: vaultPath },
    };
  }
  return JSON.stringify(next, null, 2) + "\n";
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

  // 3. double wiring + 4. read-guard alignment (Claude Code + Antigravity)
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

  // Antigravity double wiring check (global mcp_config.json + plugins/agentic-brain)
  const agyMcp = readJson(path.join(home, ".gemini", "config", "mcp_config.json")) || {};
  const agyHasGlobal = Object.keys(agyMcp.mcpServers || {}).some((k) => /agentic-brain|agent-brain/i.test(k));
  const agyPluginDir = path.join(home, ".gemini", "config", "plugins", "agentic-brain");
  const agyConfig = readJson(path.join(home, ".gemini", "config", "config.json")) || {};
  const agyPluginEnabled = fs.existsSync(path.join(agyPluginDir, "plugin.json")) && agyConfig?.plugins?.["agentic-brain"]?.enabled !== false;
  if (agyHasGlobal && agyPluginEnabled) {
    add("warn", "double wiring (Antigravity): agentic-brain configured in ~/.gemini/config/mcp_config.json AND enabled as plugin in ~/.gemini/config/plugins/agentic-brain");
  }

  // Collect read-guard scripts from both Claude settings.json and Antigravity hooks.json
  const agyHooks = readJson(path.join(home, ".gemini", "config", "hooks.json")) || {};
  const agyHookCmds = [];
  for (const [, spec] of Object.entries(agyHooks)) {
    if (!spec || typeof spec !== "object" || spec.enabled === false) continue;
    for (const group of spec.PreToolUse || []) {
      for (const h of group.hooks || []) {
        if (typeof h.command === "string" && /read-guard/i.test(h.command)) agyHookCmds.push(h.command);
      }
    }
  }
  const allGuardCmds = [...hookCmds.map((h) => h.command), ...agyHookCmds];
  const guards = allGuardCmds.map((c) => (c.match(/([^"'\s]*read-guard\.c?js)/) || [])[1]).filter(Boolean);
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
  const configChanged = JSON.stringify(current) !== JSON.stringify(next) || !fs.existsSync(r.configPath);

  let clientPlan = null;
  if (opts.client) {
    const target = clientTarget(opts.client, { home, env, cwd: opts.cwd || process.cwd() });
    const serverPath = opts.server ? path.resolve(opts.server) : DEFAULT_SERVER_PATH;
    const exists = fs.existsSync(target.file);
    const currentText = exists ? fs.readFileSync(target.file, "utf8") : "";
    const nextText = renderClientContent(target, currentText, serverPath, next.vaultPath);
    const changed = currentText.replace(/\r\n/g, "\n") !== nextText.replace(/\r\n/g, "\n") || !exists;
    clientPlan = { ...target, serverPath, exists, changed, nextText };
  }

  return {
    configPath: r.configPath,
    current,
    next,
    changed: configChanged || Boolean(clientPlan && clientPlan.changed),
    configChanged,
    exists: fs.existsSync(r.configPath),
    clientPlan,
  };
}

function writeWithBackup(filePath, content, exists) {
  let backup = null;
  if (exists) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    backup = `${filePath}.bak-${stamp}`;
    fs.copyFileSync(filePath, backup);
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
  return backup;
}

export function applySetup(opts = {}, base = process.env) {
  const plan = planSetup(opts, base);
  let backup = null;
  let wrote = false;
  if (plan.configChanged) {
    backup = writeWithBackup(plan.configPath, JSON.stringify(plan.next, null, 2) + "\n", plan.exists);
    wrote = true;
  }
  let clientBackup = null;
  let clientWrote = false;
  if (plan.clientPlan && plan.clientPlan.changed) {
    clientBackup = writeWithBackup(plan.clientPlan.file, plan.clientPlan.nextText, plan.clientPlan.exists);
    clientWrote = true;
    wrote = true;
  }
  return { ...plan, backup, clientBackup, clientWrote, wrote };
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
      if (!res.wrote) {
        console.log(`apply: nothing to do (already up to date)`);
      } else {
        if (res.configChanged) {
          if (res.backup) console.log(`backup: ${res.backup}`);
          console.log(`wrote: ${res.configPath}\n${JSON.stringify(res.next, null, 2)}`);
        }
        if (res.clientWrote && res.clientPlan) {
          if (res.clientBackup) console.log(`backup: ${res.clientBackup}`);
          console.log(`wrote (${res.clientPlan.client}): ${res.clientPlan.file}`);
        }
      }
    } else {
      const res = planSetup(opts);
      console.log("PLAN (dry-run, nothing written; pass --apply to execute)");
      if (!res.configChanged) console.log(`no changes: ${res.configPath} already up to date`);
      else {
        console.log(`${res.exists ? "update" : "create"}: ${res.configPath}${res.exists ? " (timestamped backup first)" : ""}`);
        console.log(JSON.stringify(res.next, null, 2));
      }
      if (res.clientPlan) {
        if (!res.clientPlan.changed) console.log(`no changes (${res.clientPlan.client}): ${res.clientPlan.file} already up to date`);
        else {
          console.log(`${res.clientPlan.exists ? "update" : "create"} (${res.clientPlan.client}): ${res.clientPlan.file}${res.clientPlan.exists ? " (timestamped backup first)" : ""}`);
          console.log(res.clientPlan.nextText);
        }
      }
    }
    return;
  }
  console.error(`Unknown command: ${cmd} (use: doctor | setup)`);
  process.exit(2);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
