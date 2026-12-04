#!/usr/bin/env node
// Paints the card illustrations with ComfyUI (docs/art-pipeline.md): for each illustration in
// data/art/card-illustrations.json, repaints its Blender staging render (review/cards/ill-<slug>.png, from
// tools/blender/card_scenes.py) with the `card-repaint` workflow, until it has `--seeds` results in review/comfy/.
// Resumable: cards that already have enough results are skipped, so it can be stopped and run again.
//
//   node tools/paint-cards.mjs [--seeds 1] [--only "<name or key>"] [--variants]
//
// --variants paints the restaged passes instead (each illustration's `variants`, e.g. v3 and v4: render
// ill-<slug>-<v>.png, results ill-<slug>-<v>-<seed>.png), `--seeds` results per variant.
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
const variants = argv.includes('--variants');
// --variant v5: only that restaged pass
const onlyVariant = opt('variant', null);
// --repaints: each illustration's `repaint` (from a review note), painted from an existing painting (an edit) or,
// with from "render:<name>", from a staging render (review/cards/<name>.png) with a whole new prompt
const repaints = argv.includes('--repaints');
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
say(`painting ${entries.length} illustration(s)${variants ? ' (restaged variants)' : ''}, ${seeds} seed(s) each`);
let done = 0;
/** Each job: one render to repaint, the name its results get, and its prompt. */
const jobs = entries.flatMap(([key, spec]) =>
  repaints
    ? spec.repaint
      ? [
          {
            key: `${key} ${spec.repaint.id}`,
            name: `ill-${slug(key)}-${spec.repaint.id}`,
            prompt: spec.repaint.prompt,
            from: spec.repaint.from.startsWith('render:') ? join(renders, `${spec.repaint.from.slice(7)}.png`) : join(out, `ill-${slug(key)}-${spec.repaint.from}.png`),
          },
        ]
      : []
    : variants
      ? (spec.variants ?? []).filter((v) => !onlyVariant || v.id === onlyVariant).map((v) => ({ key: `${key} ${v.id}`, name: `ill-${slug(key)}-${v.id}`, prompt: v.prompt }))
      : [{ key, name: `ill-${slug(key)}`, prompt: spec.prompt }],
);
for (const job of jobs) {
  const image = job.from ?? join(renders, `${job.name}.png`);
  if (!existsSync(image)) {
    say(`✗ ${job.key}: no staging render (${image})`);
    continue;
  }
  const have = readdirSync(out).filter((f) => new RegExp(`^${job.name}-\\d+\\.png$`).test(f)).length;
  const prompt = join(tmpdir(), `wizwar-prompt-${job.name}.txt`);
  writeFileSync(prompt, `${data.style_varied} ${job.prompt}`);
  for (let n = have; n < seeds; n++) {
    let ok = false;
    for (let attempt = 0; attempt < 2 && !ok; attempt++) {
      const r = spawnSync('node', [join(root, 'tools/comfy.mjs'), 'run', 'card-repaint', '--image', image, '--prompt-file', prompt, '--seeds', '1', '--out', out, '--name', job.name], {
        encoding: 'utf8',
      });
      ok = r.status === 0;
      say(ok ? `✓ ${job.key}: ${r.stdout.trim()}` : `✗ ${job.key} (attempt ${attempt + 1}): ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
    }
  }
  done++;
  if (done % 10 === 0) say(`… ${done}/${jobs.length}`);
}
say(`finished ${done}/${jobs.length}`);
