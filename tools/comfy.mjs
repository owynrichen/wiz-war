#!/usr/bin/env node
// Drives a ComfyUI server over its HTTP API (docs/art-pipeline-comfyui.md): uploads an input image, fills in a
// workflow's prompt, image and seed, queues it, waits, and downloads the results.
//
//   node tools/comfy.mjs check
//   node tools/comfy.mjs run <workflow> --image <png> --prompt <text> | --prompt-file <file>
//                            [--seeds 3] [--seed 123] [--out <dir>] [--name <base>]
//
// <workflow> is a key of tools/comfy/comfy.json. Results are saved as <out>/<name>-<seed>.png (default out: the
// shared folder's review/comfy). Each seed is a separate run, queued one after another.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { COMFY_URL } from './artpc.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(readFileSync(join(root, 'tools/comfy/comfy.json'), 'utf8'));
const url = COMFY_URL;

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) out[a.slice(2)] = argv[i + 1]?.startsWith('--') || i + 1 >= argv.length ? true : argv[++i];
    else out._.push(a);
  }
  return out;
}

async function api(path, init) {
  const r = await fetch(`${url}${path}`, init);
  if (!r.ok) throw new Error(`${init?.method ?? 'GET'} ${path}: ${r.status} ${await r.text()}`);
  return r;
}

async function check() {
  const s = await (await api('/system_stats')).json();
  const q = await (await api('/queue')).json();
  const gpus = s.devices
    .map(
      (d) =>
        `${d.name
          .replace(/^cuda:\d+\s*/, '')
          .split(' : ')[0]
          .trim()} (${(d.vram_total / 2 ** 30).toFixed(0)} GB)`,
    )
    .join(', ');
  console.log(`✓ ComfyUI ${s.system.comfyui_version} at ${url}: ${gpus}; queue ${q.queue_running.length} running, ${q.queue_pending.length} pending`);
  for (const [key, w] of Object.entries(cfg.workflows)) {
    const wf = JSON.parse(readFileSync(join(root, w.file), 'utf8'));
    const missing = Object.entries(w.nodes).filter(([, id]) => !wf[id]);
    console.log(missing.length ? `✗ ${key}: nodes not in the workflow: ${missing.map(([k, id]) => `${k}=${id}`).join(', ')}` : `✓ workflow ${key}`);
  }
}

async function upload(file) {
  const form = new FormData();
  const name = `wizwar-${basename(file)}`;
  form.append('image', new Blob([readFileSync(file)]), name);
  form.append('overwrite', 'true');
  return (await (await api('/upload/image', { method: 'POST', body: form })).json()).name;
}

async function runOnce(w, wf, image, prompt, seed, out, name) {
  const g = structuredClone(wf);
  g[w.nodes.image].inputs.image = image;
  const p = g[w.nodes.prompt].inputs;
  if ('value' in p) p.value = prompt;
  else p.text = prompt;
  g[w.nodes.seed].inputs.seed = seed;
  g[w.nodes.save].inputs.filename_prefix = `wizwar/${name}`;
  const client = randomUUID();
  const { prompt_id: id } = await (await api('/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: g, client_id: client }) })).json();
  const t0 = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, 3000));
    const h = (await (await api(`/history/${id}`)).json())[id];
    if (!h) continue;
    if (h.status?.status_str === 'error') throw new Error(`run failed: ${JSON.stringify(h.status.messages?.find((m) => m[0] === 'execution_error')?.[1] ?? h.status).slice(0, 800)}`);
    const imgs = Object.values(h.outputs ?? {})
      .flatMap((o) => o.images ?? [])
      .filter((i) => i.type === 'output');
    if (!h.status?.completed || !imgs.length) continue;
    const saved = [];
    for (const [k, i] of imgs.entries()) {
      const q = new URLSearchParams({ filename: i.filename, subfolder: i.subfolder, type: i.type });
      const buf = Buffer.from(await (await api(`/view?${q}`)).arrayBuffer());
      const file = join(out, `${name}-${seed}${imgs.length > 1 ? `-${k}` : ''}.png`);
      writeFileSync(file, buf);
      saved.push(file);
    }
    console.log(`✓ seed ${seed}: ${saved.join(', ')} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    return saved;
  }
}

async function run(o) {
  const key = o._[1];
  const w = cfg.workflows[key];
  if (!w) throw new Error(`unknown workflow "${key}" (see tools/comfy/comfy.json)`);
  const wf = JSON.parse(readFileSync(join(root, w.file), 'utf8'));
  if (!o.image) throw new Error('--image is required');
  const prompt = o['prompt-file'] ? readFileSync(o['prompt-file'], 'utf8').trim() : o.prompt;
  if (!prompt) throw new Error('--prompt or --prompt-file is required');
  let out = o.out;
  if (!out) {
    const share = JSON.parse(execFileSync('node', [join(root, 'tools/art-share.mjs'), 'paths'], { encoding: 'utf8' })).dev;
    out = join(share.review, 'comfy');
  }
  mkdirSync(out, { recursive: true });
  const name = o.name ?? basename(o.image).replace(/\.\w+$/, '');
  const image = await upload(o.image);
  const seeds = o.seed ? [Number(o.seed)] : Array.from({ length: Number(o.seeds ?? 1) }, () => Math.floor(Math.random() * 2 ** 40));
  for (const seed of seeds) await runOnce(w, wf, image, prompt, seed, out, name);
}

const o = args(process.argv.slice(2));
try {
  if (o._[0] === 'check') await check();
  else if (o._[0] === 'run') await run(o);
  else console.log('usage: node tools/comfy.mjs check | run <workflow> --image <png> --prompt <text> [--seeds n] [--out dir] [--name base]');
} catch (e) {
  console.error(`✗ ${e.message}`);
  process.exit(1);
}
