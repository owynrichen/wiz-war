// CommonJS twin of scripts/version.mjs: <root package.json version>+<commit count>.<short sha>,
// overridable with APP_VERSION.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..', '..');

function getVersion(root = REPO_ROOT, env = process.env) {
  if (env.APP_VERSION) return env.APP_VERSION;
  let base = '0.0.0';
  try {
    base = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version || base;
  } catch (err) {
    // keep default
  }
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return `${base}+${git('rev-list', '--count', 'HEAD')}.${git('rev-parse', '--short', 'HEAD')}`;
  } catch (err) {
    return `${base}+unknown`;
  }
}

module.exports = { getVersion, REPO_ROOT };
