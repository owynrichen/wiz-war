// Image completeness (wiz-war-czh.12, change-safety.md G12): fetches one file from every directory of runtime assets
// in the repo tree (assets/**, the client's public/ files, the build's /static/ bundle) from a running server, so a
// directory the Dockerfile forgets to copy fails CI. The list comes from `git ls-files`, never a hard-coded table.
// Usage: node tools/check-image-assets.mjs [http://localhost:3000]
import { execFileSync } from 'node:child_process';
import { dirname } from 'node:path';

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const files = (path) => execFileSync('git', ['ls-files', '-z', path], { encoding: 'utf8' }).split('\0').filter(Boolean);

const urls = new Map(); // url -> source
const onePerDir = new Map();
for (const f of files('assets')) if (!onePerDir.has(dirname(f))) onePerDir.set(dirname(f), f);
for (const [dir, f] of onePerDir) urls.set(`/${f.split('/').map(encodeURIComponent).join('/')}`, dir);
// the client's public/ files are served at the site root (og-image, favicon, icons, manifest, robots)
for (const f of files('packages/client/public')) urls.set(`/${f.slice('packages/client/public/'.length)}`, 'public');

const index = await fetch(`${base}/`).then((r) => r.text());
const statics = [...index.matchAll(/(?:src|href)="(\/static\/[^"]+)"/g)].map((m) => m[1]);
if (!statics.length) {
  console.error('✗ index.html references no /static/ files');
  process.exitCode = 1;
}
for (const s of statics) urls.set(s, 'static');

let bad = 0;
for (const [url, source] of urls) {
  const r = await fetch(base + url);
  await r.arrayBuffer();
  if (!r.ok) {
    bad++;
    console.error(`✗ ${r.status} ${url} (${source})`);
  }
}
console.log(`${bad ? '✗' : '✓'} ${urls.size - bad}/${urls.size} runtime asset samples served (${onePerDir.size} asset directories)`);
if (bad) process.exitCode = 1;
