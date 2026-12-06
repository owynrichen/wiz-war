// Builds data/credits.json for the About & Credits screen (wiz-war-d05): every licensed asset in
// data/art/manifest.json grouped by its credit, the fonts, and the runtime packages with their licences.
// Usage: node tools/credits.mjs [--check]   (--check: fail when data/credits.json is out of date)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => JSON.parse(readFileSync(root + p, 'utf8'));

/** The credit an asset's licence line shares with others: voices by reader and book, the rest up to the first ";". */
export function creditKey(licence) {
  const voice = /^(Voice generated with .*?cloning .*?LibriVox reading of .*?\)), chapter .*?\((Public domain)/.exec(licence);
  if (voice) return `${voice[1]} (${voice[2]}, LibriVox)`;
  if (licence.startsWith('Stable Audio')) return licence.split(':')[0].trim();
  return licence.split(';')[0].trim();
}

export function buildCredits() {
  const groups = new Map();
  const made = {};
  for (const e of read('data/art/manifest.json').entries) {
    if (e.kind !== 'audio') made[e.kind] = (made[e.kind] ?? 0) + 1;
    if (!e.licence) continue;
    const key = creditKey(e.licence);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e.id);
  }
  const assets = [...groups].map(([credit, ids]) => ({ credit, ids: ids.sort() })).sort((a, b) => a.credit.localeCompare(b.credit));
  const fonts = ['OFL.txt', 'OFL-AlegreyaSC.txt'].map((f) => ({
    credit: readFileSync(`${root}packages/client/src/ui/fonts/${f}`, 'utf8').split('\n')[0].trim(),
    licence: 'SIL Open Font License 1.1',
  }));
  const names = new Set();
  for (const p of ['client', 'server', 'engine', 'ai']) {
    const file = `packages/${p}/package.json`;
    if (!existsSync(root + file)) continue;
    for (const d of Object.keys(read(file).dependencies ?? {})) if (!d.startsWith('@wizwar/')) names.add(d);
  }
  const packages = [...names].sort().map((name) => {
    const pkg = read(`node_modules/${name}/package.json`);
    return { name, licence: typeof pkg.license === 'string' ? pkg.license : (pkg.license?.type ?? 'see package') };
  });
  return { made, assets, fonts, packages };
}

const out = JSON.stringify(buildCredits(), null, 2) + '\n';
const file = `${root}data/credits.json`;
if (process.argv.includes('--check')) {
  if (!existsSync(file) || readFileSync(file, 'utf8') !== out) {
    console.error('data/credits.json is out of date: run node tools/credits.mjs');
    process.exit(1);
  }
} else if (process.argv[1] === new URL(import.meta.url).pathname) writeFileSync(file, out);
