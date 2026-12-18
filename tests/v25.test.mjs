import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { parseFrontmatter } from "../src/lib/vault.mjs";
import { handleIndex } from "../src/lib/lint.mjs";
import { handleSearch } from "../src/lib/search.mjs";
import { handleWrite } from "../src/lib/writer.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { resolveVault } = require("../src/lib/resolve-vault.cjs");
const SETUP = path.join(ROOT, "scripts", "setup.mjs");
const HOOKS = path.join(ROOT, "templates", "hooks");
const PLUGIN = path.join(ROOT, "plugins", "claude-code");

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const put = (root, rel, text) => {
  const f = path.join(root, ...rel.split("/"));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text, "utf8");
  return f;
};
const read = (f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const block = (t) => read(t).match(/\/\/ BEGIN resolveVault[\s\S]*?\/\/ END resolveVault/)?.[0];
// Env without any real user vault/config leaking in
const cleanEnv = (extra = {}) => {
  const e = { ...process.env, ...extra };
  if (!("AGENTIC_BRAIN_VAULT" in extra)) delete e.AGENTIC_BRAIN_VAULT;
  delete e.AGENTIC_BRAIN_CONFIG;
  return e;
};
const isoDaysFromNow = (n) => {
  const d = new Date(Date.now() + n * 86400000);
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const runHook = (file, stdin, env) =>
  spawnSync(process.execPath, [file], { input: stdin, env, encoding: "utf8", timeout: 5000 });

describe("1. resolveVault + portable config", () => {
  it("precedence env > cli > config > default (posix)", () => {
    const home = tmp("ab-home-");
    const cfgDir = path.join(home, ".config", "agentic-brain");
    fs.mkdirSync(cfgDir, { recursive: true });
    fs.writeFileSync(path.join(cfgDir, "config.json"), JSON.stringify({ vaultPath: "/cfg/vault", externalGitDir: "/cfg/git" }));
    const base = { home, platform: "linux" };
    let r = resolveVault({ ...base, env: { AGENTIC_BRAIN_VAULT: "/env/v" }, cliArg: "/cli/v" });
    assert.equal(r.source, "env");
    assert.equal(r.vault, path.resolve("/env/v"));
    r = resolveVault({ ...base, env: {}, cliArg: "/cli/v" });
    assert.equal(r.source, "cli");
    r = resolveVault({ ...base, env: {} });
    assert.equal(r.source, "config");
    assert.equal(r.vault, path.resolve("/cfg/vault"));
    assert.equal(r.externalGitDir, "/cfg/git");
    r = resolveVault({ ...base, env: { XDG_CONFIG_HOME: path.join(home, "none") } });
    assert.equal(r.source, "default");
    assert.equal(r.vault, path.join(home, "Agentic-Brain"));
  });

  it("windows config path uses APPDATA then USERPROFILE fallback; XDG honored on linux", () => {
    const a = resolveVault({ platform: "win32", home: "C:\\U", env: { APPDATA: "C:\\Roam" } });
    assert.equal(a.configPath, path.join("C:\\Roam", "agentic-brain", "config.json"));
    const b = resolveVault({ platform: "win32", home: "C:\\U", env: { USERPROFILE: "C:\\U" } });
    assert.equal(b.configPath, path.join("C:\\U", "AppData", "Roaming", "agentic-brain", "config.json"));
    const c = resolveVault({ platform: "linux", home: "/h", env: { XDG_CONFIG_HOME: "/x" } });
    assert.equal(c.configPath, path.join("/x", "agentic-brain", "config.json"));
  });

  it("no personal hardcoded paths in production code", () => {
    for (const f of ["src/server.mjs", "src/lib/resolve-vault.cjs", "scripts/setup.mjs", "templates/hooks/claude-read-guard.cjs", "templates/hooks/agentic-brain-session-start.cjs"]) {
      assert.ok(!/G:\\Meu Drive|\\Users\\luish/i.test(read(path.join(ROOT, f))), f);
    }
  });

  it("hooks embed a resolveVault block identical to the canonical one; plugin hooks are copies", () => {
    const canon = block(path.join(ROOT, "src/lib/resolve-vault.cjs"));
    assert.ok(canon);
    for (const h of ["claude-read-guard.cjs", "antigravity-read-guard.cjs", "agentic-brain-session-start.cjs"]) {
      assert.equal(block(path.join(HOOKS, h)), canon, h);
    }
    for (const h of ["claude-read-guard.cjs", "agentic-brain-session-start.cjs", "agentic-brain-precompact.js"]) {
      assert.equal(read(path.join(PLUGIN, "hooks", h)), read(path.join(HOOKS, h)), `plugin copy ${h}`);
    }
  });

  it("read-guards deny big notes when the vault comes only from config.json (no fail-open)", () => {
    const home = tmp("ab-home-");
    const vault = path.join(tmp("ab-v-"), "myvault");
    const big = put(vault, "01-Projects/x/big.md", "x".repeat(20000));
    const cfg = { vaultPath: vault };
    put(home, ".config/agentic-brain/config.json", JSON.stringify(cfg));
    put(home, "AppData/Roaming/agentic-brain/config.json", JSON.stringify(cfg));
    const env = cleanEnv({ HOME: home, USERPROFILE: home, APPDATA: path.join(home, "AppData", "Roaming"), XDG_CONFIG_HOME: path.join(home, ".config") });
    const claude = runHook(path.join(HOOKS, "claude-read-guard.cjs"), JSON.stringify({ tool_name: "Read", tool_input: { file_path: big } }), env);
    assert.match(claude.stdout, /"permissionDecision":"deny"/);
    const anti = runHook(path.join(HOOKS, "antigravity-read-guard.cjs"), JSON.stringify({ toolCall: { name: "read_file", args: { Path: big } } }), env);
    assert.doesNotMatch(anti.stdout, /"decision":"allow"/);
  });

  it("server resolves the vault from config.json", async () => {
    const home = tmp("ab-home-");
    const vault = tmp("ab-vault-");
    put(vault, "_INDEX.md", "# idx\nCONFIGVAULT\n");
    put(home, ".config/agentic-brain/config.json", JSON.stringify({ vaultPath: vault }));
    put(home, "AppData/Roaming/agentic-brain/config.json", JSON.stringify({ vaultPath: vault }));
    const env = cleanEnv({ HOME: home, USERPROFILE: home, APPDATA: path.join(home, "AppData", "Roaming"), XDG_CONFIG_HOME: path.join(home, ".config") });
    const p = spawn(process.execPath, [path.join(ROOT, "src/server.mjs")], { env });
    const out = await new Promise((resolve) => {
      let buf = "";
      p.stdout.on("data", (d) => {
        buf += d;
        if (buf.includes("\n")) resolve(JSON.parse(buf.split("\n")[0]));
      });
      p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "brain_index", arguments: {} } }) + "\n");
    });
    p.kill();
    assert.match(out.result.content[0].text, /CONFIGVAULT/);
  });

  it("MCP schema keeps exactly 4 tools and stays within the token budget", async () => {
    const p = spawn(process.execPath, [path.join(ROOT, "src/server.mjs")], { env: cleanEnv({ AGENTIC_BRAIN_VAULT: tmp("ab-v-") }) });
    const res = await new Promise((resolve) => {
      let buf = "";
      p.stdout.on("data", (d) => {
        buf += d;
        if (buf.includes("\n")) resolve(JSON.parse(buf.split("\n")[0]));
      });
      p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) + "\n");
    });
    p.kill();
    assert.deepEqual(res.result.tools.map((t) => t.name), ["brain_index", "brain_read", "brain_search", "brain_write"]);
    assert.ok(JSON.stringify(res.result.tools).length <= 2668, "schema must not grow vs v2.0 (2668 chars)");
  });
});

describe("2. scripts/setup.mjs", () => {
  const run = (args, env) => spawnSync(process.execPath, [SETUP, ...args], { env: env || cleanEnv(), encoding: "utf8" });

  it("--plan (default) writes nothing; --apply writes config, is idempotent and backs up on change", () => {
    const home = tmp("ab-home-");
    const vault = path.join(home, "vault");
    const cfg = path.join(home, "cfg", "config.json");
    const base = ["--home", home, "--config-file", cfg];
    let r = run([...base, "--vault", vault]);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /PLAN/);
    assert.ok(!fs.existsSync(cfg));
    r = run([...base, "--apply", "--vault", vault]);
    assert.equal(JSON.parse(fs.readFileSync(cfg, "utf8")).vaultPath, path.resolve(vault));
    r = run([...base, "--apply", "--vault", vault]);
    assert.match(r.stdout, /nothing to do/);
    assert.equal(fs.readdirSync(path.dirname(cfg)).length, 1);
    r = run([...base, "--apply", "--vault", vault, "--external-git-dir", path.join(home, "g")]);
    const files = fs.readdirSync(path.dirname(cfg));
    assert.equal(files.filter((f) => f.startsWith("config.json.bak-")).length, 1);
    const after = JSON.parse(fs.readFileSync(cfg, "utf8"));
    assert.equal(after.externalGitDir, path.resolve(home, "g"));
    assert.equal(after.vaultPath, path.resolve(vault));
  });

  it("doctor reports vault source, node, and exits non-zero for a missing vault", () => {
    const home = tmp("ab-home-");
    const cfg = path.join(home, "config.json");
    const vault = tmp("ab-vault-");
    put(vault, "_INDEX.md", "x");
    fs.writeFileSync(cfg, JSON.stringify({ vaultPath: vault }));
    let r = run(["doctor", "--home", home, "--config-file", cfg]);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /source: config/);
    assert.match(r.stdout, /node .*requires >= 18/);
    r = run(["doctor", "--home", home, "--config-file", path.join(home, "none.json"), "--vault", path.join(home, "missing")]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /source: cli/);
    assert.match(r.stdout, /not accessible/);
  });

  it("doctor detects double wiring, outdated guard, aligned guard, and .git in cloud vault", () => {
    const home = tmp("ab-home-");
    const vault = path.join(tmp("ab-cloud-"), "Meu Drive", "Brain");
    put(vault, "_INDEX.md", "x");
    fs.mkdirSync(path.join(vault, ".git"));
    const oldGuard = put(home, ".claude/hooks/old-read-guard.cjs", "// old env-only guard\n");
    put(home, ".claude.json", JSON.stringify({ mcpServers: { "agentic-brain": { command: "node" } } }));
    put(home, ".claude/settings.json", JSON.stringify({
      enabledPlugins: { "agentic-brain@local": true },
      hooks: { PreToolUse: [{ matcher: "Read", hooks: [{ type: "command", command: `node "${oldGuard}"` }, { type: "command", command: `node "${oldGuard}"` }] }] },
    }));
    let r = run(["doctor", "--home", home, "--vault", vault]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /double wiring: MCP agentic-brain configured globally/);
    assert.match(r.stdout, /duplicated hooks/);
    assert.match(r.stdout, /read-guard NOT aligned/);
    assert.match(r.stdout, /\.git found inside cloud-synced vault/);
    // aligned guard
    const good = path.join(home, ".claude/hooks/claude-read-guard.cjs");
    fs.copyFileSync(path.join(HOOKS, "claude-read-guard.cjs"), good);
    put(home, ".claude/settings.json", JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: "command", command: `node "${good}"` }] }] } }));
    fs.rmSync(path.join(vault, ".git"), { recursive: true });
    r = run(["doctor", "--home", home, "--vault", vault]);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /read-guard aligned/);
  });

  it("doctor reports external git status", () => {
    const home = tmp("ab-home-");
    const vault = tmp("ab-vault-");
    put(vault, "_INDEX.md", "x");
    const g = tmp("ab-extgit-");
    let r = run(["doctor", "--home", home, "--vault", vault, "--external-git-dir", g]);
    assert.match(r.stdout, /not a git dir/);
    put(g, "HEAD", "ref: refs/heads/main");
    r = run(["doctor", "--home", home, "--vault", vault, "--external-git-dir", g]);
    assert.match(r.stdout, /external git dir OK/);
  });
});

describe("3. similar_existing_pages", () => {
  const note = (title, body) => `---\ntitle: "${title}"\ntags: [x]\n---\n# ${title}\n${body}\n`;
  const kafka = "Kafka consumer retry backoff strategy dead letter queue idempotent processing partitions offsets";

  it("appears only for NEW files, max 3, compact path/title/score", () => {
    const v = tmp("ab-v-");
    for (let i = 1; i <= 4; i++) put(v, `01-Projects/app/Kafka-${i}.md`, note(`Kafka retry ${i}`, kafka + ` variant${i}`));
    put(v, "01-Projects/app/Other.md", note("Gardening", "tomato soil watering compost seasons"));
    const res = handleWrite(v, { path: "01-Projects/app/Kafka-new.md", content: note("Kafka retry backoff", kafka) });
    const m = res.match(/similar_existing_pages: (\[.*\])/);
    assert.ok(m, res);
    const list = JSON.parse(m[1]);
    assert.equal(list.length, 3);
    assert.deepEqual(Object.keys(list[0]).sort(), ["path", "score", "title"]);
    assert.ok(!list.some((s) => s.path.endsWith("Other.md")));
    // overwrite / append / patch of existing file: no hint
    assert.doesNotMatch(handleWrite(v, { path: "01-Projects/app/Kafka-new.md", content: note("Kafka retry backoff", kafka + " more") }), /similar_existing_pages/);
    assert.doesNotMatch(handleWrite(v, { path: "01-Projects/app/Kafka-new.md", content: "\nextra", mode: "append" }), /similar_existing_pages/);
    assert.doesNotMatch(handleWrite(v, { path: "01-Projects/app/Kafka-new.md", content: "Z", mode: "patch", target: "extra" }), /similar_existing_pages/);
  });

  it("omitted when nothing relevant, scoped to project / 02-Knowledge only", () => {
    const v = tmp("ab-v-");
    put(v, "01-Projects/app/A.md", note("Gardening", "tomato soil watering compost seasons"));
    put(v, "01-Projects/other/K.md", note("Kafka retry", kafka));
    put(v, "02-Knowledge/Patterns/K.md", note("Kafka patterns", kafka));
    assert.doesNotMatch(handleWrite(v, { path: "01-Projects/app/New.md", content: note("Kafka retry backoff", kafka) }), /similar_existing_pages/);
    const k = handleWrite(v, { path: "02-Knowledge/Patterns/New.md", content: note("Kafka retry backoff", kafka) });
    assert.match(k, /02-Knowledge\/Patterns\/K\.md/);
    assert.doesNotMatch(k, /01-Projects/);
  });
});

describe("4. expires_at / status: stale", () => {
  it("lint reports expired_notes and stale_notes; future dates are fine", () => {
    const v = tmp("ab-v-");
    put(v, "01-Projects/app/Old.md", `---\ntitle: Old\nexpires_at: ${isoDaysFromNow(-3)}\n---\n# Old\n`);
    put(v, "01-Projects/app/Fresh.md", `---\ntitle: Fresh\nexpires_at: ${isoDaysFromNow(30)}\n---\n# Fresh\n`);
    put(v, "01-Projects/app/Stale.md", `---\ntitle: S\nstatus: stale\n---\n# S\n`);
    const out = handleIndex(v, { mode: "lint" });
    assert.match(out, /\[expired_notes\] \(1\)\n- 01-Projects\/app\/Old\.md/);
    assert.match(out, /\[stale_notes\] \(1\)\n- 01-Projects\/app\/Stale\.md/);
    assert.doesNotMatch(out, /Fresh\.md \(expires/);
  });

  it("search flags stale/expired notes and ranks them below equally relevant fresh ones", () => {
    const v = tmp("ab-v-");
    put(v, "02-Knowledge/a-stale.md", `---\ntitle: Zebra\nstatus: stale\n---\nzebra crossing rules\n`);
    put(v, "02-Knowledge/b-fresh.md", `---\ntitle: Zebra\n---\nzebra crossing rules\n`);
    put(v, "02-Knowledge/c-exp.md", `---\ntitle: Zebra\nexpires_at: 2000-01-01\n---\nzebra crossing rules\n`);
    const lines = handleSearch(v, { query: "zebra" }).split("\n").filter((l) => l.includes(".md:"));
    assert.ok(lines[0].startsWith("02-Knowledge/b-fresh.md"));
    assert.match(lines.find((l) => l.includes("a-stale")), /\[stale\]$/);
    assert.match(lines.find((l) => l.includes("c-exp")), /\[expired\]$/);
  });
});

describe("4b. source_files / code_stale / unknown", () => {
  const git = (cwd, ...a) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8" }).trim();

  it("parses object lists, inline objects and simple string entries", () => {
    const fm = parseFrontmatter(`---\ntitle: T\nsource_files:\n  - path: src/a.mjs\n    commit: abc1234\n  - {path: src/b.mjs, commit: "def5678"}\n  - src/c.mjs\ntags: [a, b]\n---\nbody`);
    assert.deepEqual(fm.data.source_files, [{ path: "src/a.mjs", commit: "abc1234" }, { path: "src/b.mjs", commit: "def5678" }, "src/c.mjs"]);
    assert.deepEqual(fm.data.tags, ["a", "b"]);
  });

  it("code_stale only on proven change; everything unresolvable is source_unknown", () => {
    const repo = tmp("ab-repo-");
    git(repo, "init", "-q");
    put(repo, "src/a.mjs", "1");
    put(repo, "src/b.mjs", "1");
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "c1");
    const c1 = git(repo, "rev-parse", "HEAD");
    put(repo, "src/a.mjs", "2");
    git(repo, "commit", "-qam", "c2");

    const v = tmp("ab-v-");
    put(v, "_INDEX.md", `| Projeto | Slug / Pasta | Status | Stack | Caminho Local | Atualizado |\n| :-- | :-- | :-- | :-- | :-- | :-- |\n| [[01-Projects/app/00-MOC\\|App]] | \`01-Projects/app/\` | \`active\` | js | \`${repo}\` | 2026-01-01 |\n| [[01-Projects/gone/00-MOC\\|Gone]] | \`01-Projects/gone/\` | \`active\` | js | \`${path.join(repo, "nope")}\` | 2026-01-01 |\n`);
    put(v, "01-Projects/app/Doc.md", `---\ntitle: D\nsource_files:\n  - path: src/a.mjs\n    commit: ${c1}\n  - path: src/b.mjs\n    commit: ${c1.slice(0, 8)}\n  - path: src/missing.mjs\n    commit: ${c1}\n  - path: src/a.mjs\n    commit: deadbeefdeadbeef\n  - ../../etc/passwd\n---\n# D\n`);
    put(v, "01-Projects/gone/Doc.md", `---\ntitle: G\nsource_files:\n  - path: src/a.mjs\n    commit: ${c1}\n---\n# G\n`);
    put(v, "02-Knowledge/N.md", `---\ntitle: N\nsource_files: [src/a.mjs]\n---\n# N\n`);
    put(v, "01-Projects/app/NoSF.md", `---\ntitle: X\n---\n# X\n`);

    const out = handleIndex(v, { mode: "lint" });
    const stale = out.match(/\[code_stale\] \(\d+\)\n((?:- .*\n?)+)/)?.[1] || "";
    assert.match(stale, /01-Projects\/app\/Doc\.md: src\/a\.mjs/);
    assert.equal(stale.trim().split("\n").length, 1, out); // b.mjs unchanged => fresh
    const unknown = out.split("[source_unknown]")[1] || "";
    assert.match(unknown, /src\/missing\.mjs \(path has no history\)/);
    assert.match(unknown, /commit not in repo/);
    assert.match(unknown, /unsafe path/);
    assert.match(unknown, /gone\/Doc\.md.*repo not found/);
    assert.match(unknown, /N\.md.*(no commit recorded)/);
    assert.ok(!/gone\/Doc\.md/.test(stale) && !/N\.md/.test(stale));
  });

  it("repo override via options and no git/unknown repo never produce code_stale", () => {
    const repo = tmp("ab-repo-");
    git(repo, "init", "-q");
    put(repo, "f.txt", "1");
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "c1");
    const c1 = git(repo, "rev-parse", "HEAD");
    put(repo, "f.txt", "2");
    git(repo, "commit", "-qam", "c2");
    const v = tmp("ab-v-");
    put(v, "01-Projects/p/D.md", `---\ntitle: D\nsource_files:\n  - path: f.txt\n    commit: ${c1}\n---\n# D\n`);
    let out = handleIndex(v, { mode: "lint" });
    assert.doesNotMatch(out, /\[code_stale\]/);
    assert.match(out, /\[source_unknown\]/);
    out = handleIndex(v, { mode: "lint" }, { repoOverrides: { p: repo } });
    assert.match(out, /\[code_stale\] \(1\)/);
    out = handleIndex(v, { mode: "lint" }, { repoOverrides: { p: repo }, gitTimeoutMs: 1 });
    assert.doesNotMatch(out, /\[code_stale\]/); // timeout => unknown, not a false positive
  });

  it("source_files is checked only in lint (not search/index)", () => {
    const v = tmp("ab-v-");
    put(v, "_INDEX.md", "# idx\n");
    put(v, "01-Projects/p/D.md", `---\ntitle: D\nsource_files:\n  - path: f.txt\n    commit: abc1234\n---\n# D unique\n`);
    assert.doesNotMatch(handleIndex(v, {}), /code_stale|source_unknown/);
    assert.doesNotMatch(handleSearch(v, { query: "unique" }), /code_stale|source_unknown/);
  });
});

describe("5. SessionStart hook", () => {
  const HOOK = path.join(HOOKS, "agentic-brain-session-start.cjs");
  const mk = (localPath) => {
    const v = tmp("ab-v-");
    put(v, "_INDEX.md", `| Projeto | Slug / Pasta | Status | Stack | Caminho Local | Atualizado |\n| :-- | :-- | :-- | :-- | :-- | :-- |\n| [[01-Projects/my-app/00-MOC\\|My App]] | \`01-Projects/my-app/\` | \`active\` | js | \`${localPath}\` | 2026-01-01 |\n| [[01-Projects/dead/00-MOC\\|Dead]] | \`01-Projects/dead/\` | \`archived\` | js | \`/work/dead\` | 2026-01-01 |\n`);
    return v;
  };
  const go = (v, cwd, input) =>
    runHook(HOOK, input ?? JSON.stringify({ cwd }), cleanEnv({ AGENTIC_BRAIN_VAULT: v }));

  it("matches the cwd (subdirs included) and emits a short reminder with the exact slug", () => {
    const repo = tmp("ab-repo-");
    const v = mk(repo);
    const r = go(v, path.join(repo, "src"));
    assert.equal(r.status, 0);
    const ctx = JSON.parse(r.stdout).hookSpecificOutput;
    assert.equal(ctx.hookEventName, "SessionStart");
    assert.match(ctx.additionalContext, /brain_read\(bootstrap_project="my-app"\)/);
    assert.ok(ctx.additionalContext.split("\n").length <= 3);
  });

  it("warns concisely when 01-Active-Context.md is outdated", () => {
    const repo = tmp("ab-repo-");
    const v = mk(repo);
    put(v, "01-Projects/my-app/01-Active-Context.md", `---\nstatus: active\nupdated: 2020-01-01\n---\n# ctx\n`);
    const ctx = JSON.parse(go(v, repo).stdout).hookSpecificOutput.additionalContext;
    assert.match(ctx, /desatualizado/);
    assert.equal(ctx.split("\n").length, 3);
  });

  it("is silent (0 tokens) for non-matching cwd, archived projects, bad input and missing vault", () => {
    const repo = tmp("ab-repo-");
    const v = mk(repo);
    assert.equal(go(v, tmp("ab-other-")).stdout, "");
    assert.equal(go(v, "/work/dead").stdout, "");
    assert.equal(go(v, repo + "-sibling").stdout, "");
    assert.equal(go(v, "", "not json").stdout, "");
    const r = runHook(HOOK, "{}", cleanEnv({ AGENTIC_BRAIN_VAULT: path.join(v, "nope") }));
    assert.equal(r.stdout, "");
    assert.equal(r.status, 0);
  });

  it("normalizes Windows/POSIX separators and is case-insensitive for drive paths", () => {
    const v = mk("C:\\Users\\Dev\\Repos\\My-App");
    assert.match(go(v, "c:/users/dev/repos/my-app/src/lib").stdout, /my-app/);
    assert.match(go(v, "C:\\USERS\\DEV\\REPOS\\MY-APP").stdout, /bootstrap_project/);
    assert.equal(go(v, "C:\\Users\\Dev\\Repos\\My-App2").stdout, "");
  });

  it("exits within the safety timeout even if stdin never closes", async () => {
    const v = mk("/nope/never");
    const t0 = Date.now();
    const p = spawn(process.execPath, [HOOK], { env: cleanEnv({ AGENTIC_BRAIN_VAULT: v }) });
    await new Promise((resolve) => p.on("exit", resolve));
    assert.ok(Date.now() - t0 < 2500);
  });
});

describe("6. Claude Code plugin structure", () => {
  const json = (rel) => JSON.parse(fs.readFileSync(path.join(PLUGIN, rel), "utf8"));
  it("manifest, mcp and hooks are valid, portable and reference existing files", () => {
    const manifest = json(".claude-plugin/plugin.json");
    assert.equal(manifest.name, "agentic-brain");
    assert.equal(manifest.version, json("../../package.json").version);
    const mcp = json(".mcp.json");
    assert.equal(mcp.mcpServers["agentic-brain"].command, "node");
    assert.match(mcp.mcpServers["agentic-brain"].args[0], /^\$\{CLAUDE_PLUGIN_ROOT\}\//);
    const hooks = json("hooks/hooks.json").hooks;
    assert.deepEqual(Object.keys(hooks).sort(), ["PreCompact", "PreToolUse", "SessionStart"]);
    assert.equal(hooks.PreToolUse[0].matcher, "Read");
    const cmds = Object.values(hooks).flatMap((g) => g.flatMap((x) => x.hooks.map((h) => h.command)));
    assert.equal(cmds.length, 3);
    for (const c of [...cmds, mcp.mcpServers["agentic-brain"].args[0]]) {
      const rel = c.match(/\$\{CLAUDE_PLUGIN_ROOT\}\/([^"\s]+)/)?.[1];
      assert.ok(rel && fs.existsSync(path.join(PLUGIN, rel)), c);
    }
    for (const c of cmds) assert.ok(c.startsWith("node "), c);
  });

  it("no personal paths; skill documents namespacing and doctor; README covers config", () => {
    for (const f of [".claude-plugin/plugin.json", ".mcp.json", "hooks/hooks.json", "skills/agentic-brain/SKILL.md", "README.md", "bin/server.mjs"]) {
      assert.ok(!/luish|Meu Drive|[A-Z]:\\\\Users/i.test(read(path.join(PLUGIN, f))), f);
    }
    const skill = read(path.join(PLUGIN, "skills/agentic-brain/SKILL.md"));
    assert.match(skill, /^---\nname: agentic-brain\ndescription: .+\n---/);
    assert.match(skill, /mcp__plugin_/);
    assert.match(skill, /setup\.mjs doctor/);
    assert.match(skill, /double wiring/i);
    assert.ok(skill.split("\n").length <= 40);
    const readme = read(path.join(PLUGIN, "README.md"));
    for (const k of ["config.json", "AGENTIC_BRAIN_VAULT", "mcp__plugin_", "~/.claude.json"]) assert.ok(readme.includes(k), k);
  });

  it("launcher starts the server (repo checkout layout)", () => {
    const r = spawnSync(process.execPath, [path.join(PLUGIN, "bin/server.mjs")], {
      input: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) + "\n",
      env: cleanEnv({ AGENTIC_BRAIN_VAULT: tmp("ab-v-") }),
      encoding: "utf8",
      timeout: 1500,
    });
    assert.match(r.stdout, /"result":\{\}/);
  });
});

describe("7. Universal multi-LLM plugins, marketplaces & setup --client", () => {
  const CODEX_PLUGIN = path.join(ROOT, "plugins", "codex");
  const AGY_PLUGIN = path.join(ROOT, "plugins", "antigravity");
  const AGY_SS_HOOK = path.join(ROOT, "templates", "hooks", "antigravity-session-start.cjs");

  it("render-plugins --check passes with zero drift across all 3 plugins and marketplaces", () => {
    const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", "render-plugins.mjs"), "--check"], {
      encoding: "utf8",
      timeout: 5000,
    });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.match(r.stdout, /render-plugins --check OK/);
  });

  it("Codex plugin and .agents/plugins/marketplace.json are valid and launcher boots", () => {
    const mkt = JSON.parse(read(path.join(ROOT, ".agents/plugins/marketplace.json")));
    assert.equal(mkt.plugins[0].source.path, "plugins/codex");
    const claudeMkt = JSON.parse(read(path.join(ROOT, ".claude-plugin/marketplace.json")));
    assert.equal(claudeMkt.plugins[0].source.path, "plugins/claude-code");

    const manifest = JSON.parse(read(path.join(CODEX_PLUGIN, ".codex-plugin/plugin.json")));
    assert.equal(manifest.name, "agentic-brain");
    assert.equal(manifest.mcpServers, "./mcp.json");
    const mcp = JSON.parse(read(path.join(CODEX_PLUGIN, "mcp.json")));
    assert.equal(mcp.mcpServers["agentic-brain"].command, "node");
    assert.ok(fs.existsSync(path.join(CODEX_PLUGIN, "bin/server.mjs")));
    assert.ok(fs.existsSync(path.join(CODEX_PLUGIN, "hooks/agentic-brain-session-start.cjs")));

    const r = spawnSync(process.execPath, [path.join(CODEX_PLUGIN, "bin/server.mjs")], {
      input: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) + "\n",
      env: cleanEnv({ AGENTIC_BRAIN_VAULT: tmp("ab-codex-") }),
      encoding: "utf8",
      timeout: 1500,
    });
    assert.match(r.stdout, /"result":\{\}/);
  });

  it("Antigravity plugin has root manifests, valid protojson SessionStart hook, and boots", () => {
    const manifest = JSON.parse(read(path.join(AGY_PLUGIN, "plugin.json")));
    assert.equal(manifest.name, "agentic-brain");
    const mcp = JSON.parse(read(path.join(AGY_PLUGIN, "mcp_config.json")));
    assert.equal(mcp.mcpServers["agentic-brain"].args[0], "./bin/server.mjs");
    const hooks = JSON.parse(read(path.join(AGY_PLUGIN, "hooks.json")));
    assert.ok(Array.isArray(hooks["agentic-brain-session-start"].SessionStart));
    assert.ok(Array.isArray(hooks["agentic-brain-token-guard"].PreToolUse));
    assert.ok(fs.existsSync(path.join(AGY_PLUGIN, "rules/AGENTS.md")));

    // Verify Antigravity SessionStart emits strict protojson injectSteps on match and {} on miss
    const v = tmp("ab-agy-ss-");
    const repo = tmp("ab-agy-repo-");
    fs.mkdirSync(path.join(v, "01-Projects/demo"), { recursive: true });
    fs.writeFileSync(
      path.join(v, "_INDEX.md"),
      `| Projeto | Slug / Pasta | Status | Caminho Local |\n|---|---|---|---|\n| Demo | \`01-Projects/demo/\` | \`active\` | \`${repo}\` |\n`
    );
    const hit = spawnSync(process.execPath, [AGY_SS_HOOK], {
      input: JSON.stringify({ workspacePaths: [repo] }),
      env: cleanEnv({ AGENTIC_BRAIN_VAULT: v }),
      encoding: "utf8",
      timeout: 2000,
    });
    assert.equal(hit.status, 0);
    const parsedHit = JSON.parse(hit.stdout);
    assert.match(parsedHit.injectSteps[0].systemMessage.systemMessage, /bootstrap_project="demo"/);

    const miss = spawnSync(process.execPath, [AGY_SS_HOOK], {
      input: JSON.stringify({ workspacePaths: [tmp("ab-other-")] }),
      env: cleanEnv({ AGENTIC_BRAIN_VAULT: v }),
      encoding: "utf8",
      timeout: 2000,
    });
    assert.equal(miss.status, 0);
    assert.deepEqual(JSON.parse(miss.stdout), {});
  });

  it("setup.mjs --client configures JSON, OpenCode, VS Code, and TOML clients idempotently with backup", () => {
    const home = tmp("ab-clients-home-");
    const cwd = tmp("ab-clients-cwd-");
    const vault = tmp("ab-clients-vault-");
    const runSetup = (args) =>
      spawnSync(process.execPath, [path.join(ROOT, "scripts", "setup.mjs"), ...args], {
        env: cleanEnv(),
        encoding: "utf8",
        timeout: 4000,
      });

    // Cursor (JSON mcpServers)
    const p1 = runSetup(["setup", "--client", "cursor", "--vault", vault, "--home", home, "--plan"]);
    assert.equal(p1.status, 0);
    assert.ok(!fs.existsSync(path.join(home, ".cursor", "mcp.json")));

    const a1 = runSetup(["setup", "--client", "cursor", "--vault", vault, "--home", home, "--apply"]);
    assert.equal(a1.status, 0);
    const cursorCfg = JSON.parse(read(path.join(home, ".cursor", "mcp.json")));
    assert.equal(cursorCfg.mcpServers["agentic-brain"].command, "node");
    assert.equal(cursorCfg.mcpServers["agentic-brain"].env.AGENTIC_BRAIN_VAULT, path.resolve(vault));

    // Idempotent second run
    const a2 = runSetup(["setup", "--client", "cursor", "--vault", vault, "--home", home, "--apply"]);
    assert.equal(a2.status, 0);
    assert.match(a2.stdout, /nothing to do/);

    // Codex (TOML)
    const c1 = runSetup(["setup", "--client", "codex", "--vault", vault, "--home", home, "--apply"]);
    assert.equal(c1.status, 0);
    const codexToml = read(path.join(home, ".codex", "config.toml"));
    assert.match(codexToml, /\[mcp_servers\.agentic-brain\]/);
    assert.match(codexToml, /AGENTIC_BRAIN_VAULT/);

    // OpenCode (JSON mcp local) + VS Code (JSON servers)
    const o1 = runSetup(["setup", "--client", "opencode", "--vault", vault, "--home", home, "--apply"]);
    assert.equal(o1.status, 0);
    const ocCfg = JSON.parse(read(path.join(home, ".config", "opencode", "opencode.json")));
    assert.equal(ocCfg.mcp["agentic-brain"].type, "local");

    const v1 = runSetup(["setup", "--client", "vscode", "--vault", vault, "--home", home, "--cwd", cwd, "--apply"]);
    assert.equal(v1.status, 0);
    const vsCfg = JSON.parse(read(path.join(cwd, ".vscode", "mcp.json")));
    assert.equal(vsCfg.servers["agentic-brain"].type, "stdio");
  });

  it("doctor detects Antigravity double wiring and .js read-guard alignment", () => {
    const home = tmp("ab-agy-doc-");
    const vault = tmp("ab-agy-doc-v-");
    fs.writeFileSync(path.join(vault, "_INDEX.md"), "# Index\n");
    fs.mkdirSync(path.join(home, ".gemini", "config", "plugins", "agentic-brain"), { recursive: true });
    fs.writeFileSync(
      path.join(home, ".gemini", "config", "mcp_config.json"),
      JSON.stringify({ mcpServers: { "agentic-brain": { command: "node" } } })
    );
    fs.writeFileSync(
      path.join(home, ".gemini", "config", "plugins", "agentic-brain", "plugin.json"),
      JSON.stringify({ name: "agentic-brain" })
    );
    const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", "setup.mjs"), "doctor", "--vault", vault, "--home", home], {
      env: cleanEnv(),
      encoding: "utf8",
      timeout: 4000,
    });
    assert.equal(r.status, 0);
    assert.match(r.stdout, /double wiring \(Antigravity\)/);
  });
});
