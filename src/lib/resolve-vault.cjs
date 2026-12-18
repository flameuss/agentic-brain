'use strict';
// Canonical vault resolution. Hooks under templates/hooks embed a byte-identical copy of the
// block between the BEGIN/END markers (they are installed standalone); tests enforce the sync.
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

module.exports = { resolveVault, configFilePath, readUserConfig };
