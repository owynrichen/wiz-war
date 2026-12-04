// Copy the chosen painted icons, seals and card back (data/art/card-icons.json `pick`, `back.pick`) from the art
// share into assets/cards/icons/<id>.webp, cut out so they sit on the card with real transparency: icons and seals
// by a background-removal model (tools/cutout.py, BiRefNet; needs uv), the card back by its card shape
// (tools/icon-bases.mjs --masks).
// Usage: node tools/import-icons.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SHARE_ART } from './artpc.mjs';

const root = new URL('..', import.meta.url).pathname;
const share = process.env.ART_SHARE ?? SHARE_ART;
const data = JSON.parse(readFileSync(join(root, 'data/art/card-icons.json'), 'utf8'));
const manifestFile = join(root, 'data/art/manifest.json');
/** Token entries to record; applied to a fresh read of the manifest at the end (other tools may write it meanwhile). */
const tokenUpdates = [];
const out = join(root, 'assets/cards/icons');
mkdirSync(out, { recursive: true });
const picks = [...Object.entries(data.icons).map(([id, s]) => [id, s.pick]), ...(data.back?.pick ? [['back-card', data.back.pick]] : [])];
const tmp = mkdtempSync(join(tmpdir(), 'wizwar-icons-'));
const jobs = [];
for (const [id, seed] of picks) {
  if (!seed) {
    console.log(`- ${id}: no pick yet`);
    continue;
  }
  const src = join(share, 'review/icons/painted', `${id}-${seed}.png`);
  if (!existsSync(src)) console.log(`✗ ${id}: ${src} not found`);
  else jobs.push({ id, src });
}
// icons and seals: the model finds the painted shape (glows and smoke included) and drops the parchment; the base
// shape fills in anything painted that the model missed
const icons = jobs.filter((j) => j.id !== 'back-card');
execFileSync(
  'uv',
  [
    'run',
    '-q',
    '-p',
    '3.12',
    '--no-build',
    '--with',
    'rembg[cpu]',
    '--with',
    'pillow',
    '--with',
    'numpy',
    'python',
    join(root, 'tools/cutout.py'),
    ...icons.flatMap((j) => [j.src, join(share, 'review/icons/masks', `${j.id}.png`), join(tmp, `${j.id}.png`)]),
  ],
  { stdio: 'inherit' },
);
let n = 0;
for (const { id, src } of jobs) {
  if (data.icons[id]?.kind === 'token') {
    // 2D board tokens (wiz-war-830.7.6): assets/tokens/<key>.webp, in review in the art manifest
    const key = data.icons[id].key;
    mkdirSync(join(root, 'assets/tokens'), { recursive: true });
    execFileSync('magick', [join(tmp, `${id}.png`), '-trim', '+repage', '-resize', '256x256>', '-quality', '88', join(root, 'assets/tokens', `${key}.webp`)]);
    tokenUpdates.push({ id: key === 'energy' ? 'energy-token' : key, image: `assets/tokens/${key}.webp` });
    n++;
    continue;
  }
  if (id !== 'back-card') {
    execFileSync('magick', [join(tmp, `${id}.png`), '-resize', '256x256>', '-quality', '88', join(out, `${id}.webp`)]);
    n++;
    continue;
  }
  // the card back fills its card: cut to the card's rounded shape
  const mask = join(share, 'review/icons/masks', `${id}.png`);
  const [w, h] = execFileSync('magick', ['identify', '-format', '%w %h', src], { encoding: 'utf8' }).split(' ').map(Number);
  execFileSync('magick', [
    src,
    '(',
    mask,
    '-alpha',
    'extract',
    '-resize',
    `${w}x${h}!`,
    ')',
    '-alpha',
    'off',
    '-compose',
    'copy_opacity',
    '-composite',
    '-resize',
    '768x768>',
    '-quality',
    '88',
    join(out, `${id}.webp`),
  ]);
  n++;
}
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
for (const u of tokenUpdates) {
  const e = manifest.entries.find((x) => x.kind === 'token' && x.id === u.id);
  if (e && e.status !== 'approved') Object.assign(e, { image: u.image, source: 'original', status: 'in-review' });
}
writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
execFileSync('npm', ['run', '-s', 'art:manifest'], { cwd: root, stdio: 'inherit' });
console.log(`imported ${n}/${picks.length}`);
