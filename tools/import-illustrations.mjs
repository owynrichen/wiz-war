#!/usr/bin/env node
// Brings painted card illustrations into the game (wiz-war-830.7.4; docs/art-pipeline.md): for each illustration
// in data/art/card-illustrations.json, takes its chosen result (`pick`: a seed) or, until one is chosen, its first
// result from the share's review/comfy/ill-<slug>-<seed>.png, converts it to WebP at twice the card's size
// (1340 x 714, the 1.88:1 illustration window) into assets/cards/illustrations/<slug>.webp, and marks it in review
// in the art manifest (approved ones are left alone unless --force).
//
//   node tools/import-illustrations.mjs [--force]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const force = process.argv.includes('--force');
const data = JSON.parse(readFileSync(join(root, 'data/art/card-illustrations.json'), 'utf8'));
const share = JSON.parse(execFileSync('node', [join(root, 'tools/art-share.mjs'), 'paths'], { encoding: 'utf8' })).dev;
const from = join(share.review, 'comfy');
const to = join(root, 'assets/cards/illustrations');
mkdirSync(to, { recursive: true });
const manifestFile = join(root, 'data/art/manifest.json');
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
const slug = (k) =>
  k
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
const results = readdirSync(from);

let imported = 0;
const missing = [];
for (const [key, spec] of Object.entries(data.illustrations)) {
  const s = slug(key);
  const entry = manifest.entries.find((e) => e.kind === 'illustration' && e.id === s);
  if (!entry) continue;
  if (entry.status === 'approved' && !force) continue;
  // results: ill-<slug>-<seed>.png (main passes) and ill-<slug>-<variant>-<seed>.png (restaged passes); `pick`
  // names one by what follows the slug (a seed, or e.g. "v3-1234")
  const mine = results.filter((f) => new RegExp(`^ill-${s}-([vr]\\d+-)?\\d+\\.png$`).test(f)).sort();
  // until one is picked, keep the painting already in the game (else the first main-pass result)
  const current = spec.imported != null ? mine.find((f) => f === `ill-${s}-${spec.imported}.png`) : undefined;
  const file = spec.pick ? mine.find((f) => f === `ill-${s}-${spec.pick}.png`) : (current ?? mine.find((f) => new RegExp(`^ill-${s}-\\d+\\.png$`).test(f)));
  if (!file) {
    missing.push(key);
    continue;
  }
  const out = join(to, `${s}.webp`);
  execFileSync('cwebp', ['-quiet', '-q', '86', '-resize', '1340', '714', join(from, file), '-o', out]);
  Object.assign(entry, { image: `assets/cards/illustrations/${s}.webp`, source: 'original', status: 'in-review' });
  spec.imported = file.slice(`ill-${s}-`.length, -'.png'.length);
  imported++;
}
writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
writeFileSync(join(root, 'data/art/card-illustrations.json'), JSON.stringify(data, null, 1) + '\n');
execFileSync('npm', ['run', '-s', 'art:manifest'], { cwd: root, stdio: 'inherit' });
console.log(`✓ imported ${imported} illustration(s)${missing.length ? `; not painted yet: ${missing.join(', ')}` : ''}`);
