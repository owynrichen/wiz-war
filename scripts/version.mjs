// Single source of the application version, shared by the game server and the
// client build.
//
//   <root package.json version>+<commit count>.<short sha>   e.g. 0.1.0+57.31b346b
//
// Every commit produces a new, increasing version without manual bumps.
// Set APP_VERSION to override it (e.g. in deployments without a .git directory).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function getVersion(root = REPO_ROOT, env = process.env) {
  if (env.APP_VERSION) return env.APP_VERSION;
  let base = '0.0.0';
  try {
    base = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version ?? base;
  } catch {
    // keep default
  }
  try {
    const git = (...args) =>
      execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
    return `${base}+${git('rev-list', '--count', 'HEAD')}.${git('rev-parse', '--short', 'HEAD')}`;
  } catch {
    return `${base}+unknown`;
  }
}

// CLI: `node scripts/version.mjs` prints the version (used by deploy/deploy.sh).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) console.log(getVersion());
