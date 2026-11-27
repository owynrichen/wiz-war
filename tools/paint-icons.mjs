#!/usr/bin/env node
// Paints the card icons and card back (data/art/card-icons.json; docs/art-pipeline.md): repaints each base from
// tools/icon-bases.mjs (review/icons/<id>.png) with the ComfyUI card-repaint workflow until it has `--seeds`
// results in review/icons/painted/. Resumable; a failed run is retried once; log: review/icons/painted/log.txt.
//
//   node tools/paint-icons.mjs [--seeds 2] [--only <id>]
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (n, d) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
const seeds = Number(opt('seeds', 2));
const only = opt('only', null);
const { style, icons } = JSON.parse(readFileSync(join(root, 'data/art/card-icons.json'), 'utf8'));
const share = JSON.parse(execFileSync('node', [join(root, 'tools/art-share.mjs'), 'paths'], { encoding: 'utf8' })).dev;
const bases = join(share.review, 'icons');
const out = join(bases, 'painted');
mkdirSync(out, { recursive: true });
const log = join(out, 'log.txt');
const say = (m) => {
  const line = `${new Date().toISOString().slice(11, 19)} ${m}`;
  console.log(line);
  appendFileSync(log, line + '\n');
};

const list = Object.entries(icons).filter(([id]) => !only || id === only);
say(`painting ${list.length} icon(s), ${seeds} seed(s) each`);
for (const [id, icon] of list) {
  const image = join(bases, `${id}.png`);
  if (!existsSync(image)) {
    say(`✗ ${id}: no base (run tools/icon-bases.mjs)`);
    continue;
  }
  const prompt = join(tmpdir(), `wizwar-icon-${id}.txt`);
  writeFileSync(prompt, icon.kind === 'back' ? icon.prompt : `${style} ${icon.prompt}`);
  const have = readdirSync(out).filter((f) => f.startsWith(`${id}-`) && f.endsWith('.png')).length;
  for (let n = have; n < seeds; n++) {
    let ok = false;
    for (let attempt = 0; attempt < 2 && !ok; attempt++) {
      const r = spawnSync('node', [join(root, 'tools/comfy.mjs'), 'run', 'card-repaint', '--image', image, '--prompt-file', prompt, '--seeds', '1', '--out', out, '--name', id], { encoding: 'utf8' });
      ok = r.status === 0;
      say(ok ? `✓ ${id}: ${r.stdout.trim()}` : `✗ ${id} (attempt ${attempt + 1}): ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
    }
  }
}
say('finished');
