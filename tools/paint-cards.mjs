#!/usr/bin/env node
// Paints the card illustrations with ComfyUI (docs/art-pipeline.md): for each illustration in
// data/art/card-illustrations.json, repaints its Blender staging render (review/cards/ill-<slug>.png, from
// tools/blender/card_scenes.py) with the `card-repaint` workflow, until it has `--seeds` results in review/comfy/.
// Resumable: cards that already have enough results are skipped, so it can be stopped and run again.
//
//   node tools/paint-cards.mjs [--seeds 1] [--only "<name or key>"]
//
// A failed run is retried once; progress goes to stdout and review/comfy/cards-log.txt.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : dflt;
};
const seeds = Number(opt('seeds', 1));
const only = opt('only', null);
const data = JSON.parse(readFileSync(join(root, 'data/art/card-illustrations.json'), 'utf8'));
const share = JSON.parse(execFileSync('node', [join(root, 'tools/art-share.mjs'), 'paths'], { encoding: 'utf8' })).dev;
const renders = join(share.review, 'cards');
const out = join(share.review, 'comfy');
const log = join(out, 'cards-log.txt');
const slug = (k) =>
  k
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/^-+|-+$/g, '');
const say = (msg) => {
  const line = `${new Date().toISOString().slice(11, 19)} ${msg}`;
  console.log(line);
  appendFileSync(log, line + '\n');
};

const entries = Object.entries(data.illustrations).filter(([k, v]) => !only || k === only || v.name === only);
say(`painting ${entries.length} illustration(s), ${seeds} seed(s) each`);
let done = 0;
for (const [key, spec] of entries) {
  const s = slug(key);
  const image = join(renders, `ill-${s}.png`);
  if (!existsSync(image)) {
    say(`✗ ${key}: no staging render (${image})`);
    continue;
  }
  const have = readdirSync(out).filter((f) => f.startsWith(`ill-${s}-`) && f.endsWith('.png')).length;
  const prompt = join(tmpdir(), `wizwar-prompt-${s}.txt`);
  writeFileSync(prompt, `${data.style_varied} ${spec.prompt}`);
  for (let n = have; n < seeds; n++) {
    let ok = false;
    for (let attempt = 0; attempt < 2 && !ok; attempt++) {
      const r = spawnSync('node', [join(root, 'tools/comfy.mjs'), 'run', 'card-repaint', '--image', image, '--prompt-file', prompt, '--seeds', '1', '--out', out, '--name', `ill-${s}`], { encoding: 'utf8' });
      ok = r.status === 0;
      say(ok ? `✓ ${key}: ${r.stdout.trim()}` : `✗ ${key} (attempt ${attempt + 1}): ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
    }
  }
  done++;
  if (done % 10 === 0) say(`… ${done}/${entries.length}`);
}
say(`finished ${done}/${entries.length}`);
