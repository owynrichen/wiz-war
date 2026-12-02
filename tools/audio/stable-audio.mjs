// Generates the Stable Audio candidates (tools/audio/sfx-sa.mjs) in ComfyUI, one job at a time, into
// audio/raw/stable-audio/<id>/<seed>.flac on the share (with <seed>.json: the prompt and settings).
// Usage: node tools/audio/stable-audio.mjs [--set natural|batch2] [id ...]   (skips candidates already on the share)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NEGATIVE as NEGATIVE2, SA2, SEEDS as SEEDS2 } from './sfx-batch2.mjs';
import { NATURAL, NATURAL_NEGATIVE, NATURAL_SEEDS, NEGATIVE, SA, SEEDS, SETTINGS } from './sfx-sa.mjs';

const root = new URL('../..', import.meta.url).pathname;
const cfg = JSON.parse(readFileSync(join(root, 'tools/comfy/comfy.json'), 'utf8'));
const URL_ = process.env.WIZWAR_COMFY_URL ?? cfg.url;
const W = cfg.workflows['stable-audio-sfx'];
const share = JSON.parse(readFileSync(join(root, 'data/art/share.json'), 'utf8'));
const OUT = join(process.env.WIZWAR_ART_SHARE_DEV ?? share.roots.dev, share.folder, 'audio/raw/stable-audio');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (path, init) => {
  const r = await fetch(URL_ + path, init);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
  return r;
};

async function idle() {
  for (;;) {
    const q = await (await api('/queue')).json();
    if (!q.queue_running.length && !q.queue_pending.length) return;
    await sleep(3000);
  }
}

async function generate(id, s, seed, negative) {
  const dir = join(OUT, id);
  const file = join(dir, `${seed}.flac`);
  if (existsSync(file)) return;
  mkdirSync(dir, { recursive: true });
  const wf = JSON.parse(readFileSync(join(root, W.file), 'utf8'));
  const n = W.nodes;
  wf[n.prompt].inputs.text = s.prompt;
  wf[n.negative].inputs.text = negative;
  wf[n.conditioning].inputs.seconds_total = s.seconds;
  wf[n.length].inputs.seconds = s.seconds;
  Object.assign(wf[n.seed].inputs, { seed, steps: SETTINGS.steps, cfg: SETTINGS.cfg, sampler_name: SETTINGS.sampler, scheduler: SETTINGS.scheduler });
  wf[n.save].inputs.filename_prefix = `wizwar/sfx/${id}-${seed}`;
  await idle();
  const t0 = Date.now();
  const { prompt_id } = await (await api('/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: wf }) })).json();
  let out;
  for (;;) {
    await sleep(1500);
    const h = (await (await api(`/history/${prompt_id}`)).json())[prompt_id];
    if (h?.status?.status_str === 'error') throw new Error(`${id}/${seed}: ${JSON.stringify(h.status.messages).slice(-500)}`);
    out = h?.outputs?.[n.save]?.audio?.[0];
    if (out) break;
  }
  const q = new URLSearchParams({ filename: out.filename, subfolder: out.subfolder, type: out.type });
  writeFileSync(file, Buffer.from(await (await api(`/view?${q}`)).arrayBuffer()));
  writeFileSync(
    join(dir, `${seed}.json`),
    `${JSON.stringify({ id, seed, prompt: s.prompt, negative, seconds: s.seconds, ...SETTINGS, model: 'stable-audio-open-1.0.safetensors' }, null, 2)}\n`,
  );
  console.log(`${id}/${seed}: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  await sleep(2000); // a breather for the GPU between jobs
}

const argv = process.argv.slice(2);
const setAt = argv.indexOf('--set');
const set = setAt >= 0 ? argv.splice(setAt, 2)[1] : 'batch1';
const SETS = { batch1: [SA, SEEDS, NEGATIVE], natural: [NATURAL, NATURAL_SEEDS, NATURAL_NEGATIVE], batch2: [SA2, SEEDS2, NEGATIVE2] };
if (!SETS[set]) throw new Error(`unknown set ${set} (${Object.keys(SETS).join(', ')})`);
const [defs, seeds, negative] = SETS[set];
for (const [id, s] of Object.entries(defs)) {
  if (argv.length && !argv.includes(id)) continue;
  for (const seed of seeds) await generate(id, s, seed, negative);
}
