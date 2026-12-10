#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TEMPLATE_DIR = path.resolve(__dirname, "..", "templates", "vault");

function localDateYYYYMMDD(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function printUsage() {
  console.log(`Usage: node scripts/init-vault.mjs [targetDir] [--force]

Initialize a starter Agentic-Brain Obsidian vault from templates/vault/.

Arguments:
  targetDir   Destination directory (default: $AGENTIC_BRAIN_VAULT or ~/Agentic-Brain)

Options:
  --force, -f Overwrite existing files (default: skip existing files)
  --help,  -h Show this help message`);
}

function parseArgs(argv) {
  let targetArg = null;
  let force = false;
  let help = false;

  for (const arg of argv) {
    if (arg === "--force" || arg === "-f") {
      force = true;
    } else if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!targetArg) {
      targetArg = arg;
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`);
    }
  }

  return { targetArg, force, help };
}

function copyTemplateTree(srcDir, dstDir, { force, today, stats }) {
  fs.mkdirSync(dstDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);

    if (entry.isDirectory()) {
      copyTemplateTree(srcPath, dstPath, { force, today, stats });
    } else if (entry.isFile()) {
      const exists = fs.existsSync(dstPath);
      if (exists && !force) {
        stats.skipped.push(dstPath);
        continue;
      }

      const raw = fs.readFileSync(srcPath, "utf8");
      const rendered = raw.replace(/\{\{DATE\}\}/g, today);
      fs.writeFileSync(dstPath, rendered, "utf8");
      if (exists) {
        stats.overwritten.push(dstPath);
      } else {
        stats.created.push(dstPath);
      }
    }
  }
}

export function initVault(targetDir, { force = false, today = localDateYYYYMMDD() } = {}) {
  if (!fs.existsSync(TEMPLATE_DIR)) {
    throw new Error(`Template directory not found: ${TEMPLATE_DIR}`);
  }

  const resolvedTarget = path.resolve(
    targetDir ||
      process.env.AGENTIC_BRAIN_VAULT ||
      path.join(os.homedir(), "Agentic-Brain")
  );

  const stats = { created: [], overwritten: [], skipped: [] };
  copyTemplateTree(TEMPLATE_DIR, resolvedTarget, { force, today, stats });
  return { targetDir: resolvedTarget, today, stats };
}

function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    printUsage();
    process.exit(1);
  }

  if (parsed.help) {
    printUsage();
    process.exit(0);
  }

  try {
    const { targetDir, today, stats } = initVault(parsed.targetArg, {
      force: parsed.force,
    });

    console.log(`Agentic-Brain vault initialized at: ${targetDir}`);
    console.log(
      `Date: ${today} | Created: ${stats.created.length}, Overwritten: ${stats.overwritten.length}, Skipped: ${stats.skipped.length}`
    );
    console.log("");
    console.log("Next steps:");
    console.log(`  1. Open "${targetDir}" as an Obsidian vault (optional).`);
    console.log(`  2. Point your MCP client to src/server.mjs with AGENTIC_BRAIN_VAULT="${targetDir}".`);
    console.log("  3. Verify vault health via brain_index(mode=\"lint\").");
    console.log("  4. Optional: initialize external Git history (outside cloud sync):");
    console.log("     - PowerShell: .\\scripts\\brain-snapshot.ps1 init");
    console.log("     - Bash:       ./scripts/brain-snapshot.sh init");
  } catch (err) {
    console.error(`Error: ${err?.message || String(err)}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  main();
}
