// Repo hygiene (wiz-war-u2lb): fails on a tracked node_modules path or a tracked symlink whose target leaves the repo.
// PR #108 committed a node_modules symlink and Argo CD refused to render every app (out-of-bounds symlink).
// Usage: node tools/repo-hygiene.mjs   (docs/architecture/ci.md#repo-hygiene)
import { execFileSync } from 'node:child_process';
import { isAbsolute, normalize, posix } from 'node:path';
import { pathToFileURL } from 'node:url';

/** entries: { mode, path, target? } from `git ls-files -s` (target only for symlinks, mode 120000) */
export function problems(entries) {
  const out = [];
  for (const e of entries) {
    if (e.path.split('/').includes('node_modules')) out.push(`${e.path}: node_modules must never be tracked`);
    if (e.mode !== '120000') continue;
    const t = e.target ?? '';
    const resolved = posix.normalize(posix.join(posix.dirname(e.path), t));
    if (isAbsolute(t) || /^[A-Za-z]:/.test(t) || resolved === '..' || resolved.startsWith('../')) out.push(`${e.path}: symlink to ${t} points outside the repo`);
  }
  return out;
}

function tracked() {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
  return git('ls-files', '-s', '-z')
    .split('\0')
    .filter(Boolean)
    .map((l) => {
      const [meta, path] = l.split('\t');
      const [mode, hash] = meta.split(' ');
      return { mode, path, target: mode === '120000' ? git('cat-file', 'blob', hash) : undefined };
    });
}

if (import.meta.url === pathToFileURL(normalize(process.argv[1] ?? '')).href) {
  const found = problems(tracked());
  for (const p of found) console.log(`::error::${p}`);
  if (found.length) {
    console.error(`✗ ${found.length} repo hygiene problem(s): git rm --cached them and fix .gitignore`);
    process.exit(1);
  }
  console.log('✓ no tracked node_modules or out-of-repo symlinks');
}
