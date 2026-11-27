// Copy the chosen painted icons, seals and card back (data/art/card-icons.json `pick`, `back.pick`) from the art
// share into assets/cards/icons/<id>.webp.
// Usage: node tools/import-icons.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const share = process.env.ART_SHARE ?? '/Volumes/Shared_Drive/wiz-war-art';
const data = JSON.parse(readFileSync(join(root, 'data/art/card-icons.json'), 'utf8'));
const out = join(root, 'assets/cards/icons');
mkdirSync(out, { recursive: true });
const picks = [...Object.entries(data.icons).map(([id, s]) => [id, s.pick]), ...(data.back?.pick ? [['back-card', data.back.pick]] : [])];
let n = 0;
for (const [id, seed] of picks) {
  if (!seed) {
    console.log(`- ${id}: no pick yet`);
    continue;
  }
  const src = join(share, 'review/icons/painted', `${id}-${seed}.png`);
  if (!existsSync(src)) {
    console.log(`✗ ${id}: ${src} not found`);
    continue;
  }
  // card backs stay full size; icons and seals are drawn small
  const size = id === 'back-card' ? '768x768>' : '256x256>';
  execFileSync('magick', [src, '-resize', size, '-quality', '88', join(out, `${id}.webp`)]);
  n++;
}
console.log(`imported ${n}/${picks.length}`);
