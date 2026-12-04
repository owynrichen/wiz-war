#!/usr/bin/env node
// Generates music on the art PC's ComfyUI with the wizwar_musicgen nodes (tools/comfyui/wizwar_musicgen), through
// ComfyUI's single queue so the GPU is never shared. Refuses to start unless /queue is idle.
//
//   node tools/music-gen.mjs check
//   node tools/music-gen.mjs run --prompt <text> | --prompt-file <file> [--duration 30] [--seed 1] [--seeds 1]
//        [--model musicgen-stereo-medium] [--guidance 3] [--temperature 1] [--top-k 250] [--keep-loaded] [--force-reload]
//        [--name <base>] [--out <dir>] [--force]
//
// Results go to <out>/<name>-<seed>.<ext> (default out: the share's audio/raw/music). --force skips the idle check.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { COMFY_URL, SHARE_ART } from './artpc.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const url = COMFY_URL;
const workflow = join(root, 'tools/comfyui/workflows/musicgen.json');
const defaultOut = join(SHARE_ART, 'audio/raw/music');
const NODES = { loader: '1', generate: '2', save: '3' };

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function queueState() {
  const q = await (await api('/queue')).json();
  return { running: q.queue_running.length, pending: q.queue_pending.length };
}

async function check() {
  const q = await queueState();
  const info = await (await api('/object_info/WizWarMusicGenLoader')).json();
  const models = info.WizWarMusicGenLoader?.input?.required?.model_name?.[0];
  if (!models) throw new Error('WizWarMusicGenLoader is not installed on ComfyUI (run tools/install-musicgen-node.ps1, then restart ComfyUI)');
  console.log(`✓ ComfyUI at ${url}; queue ${q.running} running, ${q.pending} pending`);
  console.log(`✓ MusicGen models: ${models.join(', ')}`);
  return models;
}

async function runOnce(wf, seed, opts) {
  const g = structuredClone(wf);
  delete g._doc;
  Object.assign(g[NODES.loader].inputs, { model_name: opts.model, force_reload: opts.forceReload });
  Object.assign(g[NODES.generate].inputs, {
    prompt: opts.prompt,
    duration: opts.duration,
    seed,
    guidance_scale: opts.guidance,
    temperature: opts.temperature,
    top_k: opts.topK,
    keep_loaded: opts.keepLoaded,
  });
  g[NODES.save].inputs.filename_prefix = `wizwar/music/${opts.name}-${seed}`;
  const res = await (
    await api('/prompt', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: g, client_id: randomUUID() }),
    })
  ).json();
  if (res.node_errors && Object.keys(res.node_errors).length) throw new Error(`node errors: ${JSON.stringify(res.node_errors)}`);
  const id = res.prompt_id;
  const started = Date.now();
  for (;;) {
    await sleep(3000);
    const h = (await (await api(`/history/${id}`)).json())[id];
    if (h?.status?.status_str === 'error') {
      const msg = h.status.messages?.find(([k]) => k === 'execution_error')?.[1];
      throw new Error(`ComfyUI error: ${msg?.exception_message ?? JSON.stringify(h.status)}`);
    }
    if (h?.status?.completed) {
      const files = Object.values(h.outputs ?? {}).flatMap((o) => o.audio ?? []);
      if (!files.length) throw new Error('job finished without audio outputs');
      const saved = [];
      for (const [i, f] of files.entries()) {
        const q = new URLSearchParams({ filename: f.filename, subfolder: f.subfolder ?? '', type: f.type ?? 'output' });
        const buf = Buffer.from(await (await api(`/view?${q}`)).arrayBuffer());
        const dest = join(opts.out, `${opts.name}-${seed}${files.length > 1 ? `-${i}` : ''}${extname(f.filename)}`);
        writeFileSync(dest, buf);
        saved.push(dest);
      }
      console.log(`✓ seed ${seed} (${((Date.now() - started) / 1000).toFixed(0)} s): ${saved.join(', ')}`);
      return saved;
    }
    if (Date.now() - started > 30 * 60_000) throw new Error(`timed out waiting for ${id}`);
  }
}

async function run(a) {
  const prompt = a['prompt-file'] ? readFileSync(a['prompt-file'], 'utf8').trim() : a.prompt;
  if (!prompt || prompt === true) throw new Error('--prompt <text> or --prompt-file <file> is required');
  const models = await check();
  const model = a.model ?? 'musicgen-stereo-medium';
  if (!models.includes(model)) throw new Error(`model ${model} not on the server (have: ${models.join(', ')})`);
  if (!a.force) {
    const q = await queueState();
    if (q.running || q.pending) throw new Error(`ComfyUI queue is busy (${q.running} running, ${q.pending} pending); wait, or pass --force`);
  }
  const out = a.out ?? defaultOut;
  mkdirSync(out, { recursive: true });
  const wf = JSON.parse(readFileSync(workflow, 'utf8'));
  const first = a.seed !== undefined ? Number(a.seed) : Math.floor(Math.random() * 2 ** 31);
  const opts = {
    prompt,
    model,
    out,
    name: a.name ?? 'music',
    duration: Number(a.duration ?? 30),
    guidance: Number(a.guidance ?? 3),
    temperature: Number(a.temperature ?? 1),
    topK: Number(a['top-k'] ?? 250),
    keepLoaded: Boolean(a['keep-loaded']),
    forceReload: Boolean(a['force-reload']),
  };
  for (let i = 0; i < Number(a.seeds ?? 1); i++) await runOnce(wf, first + i, opts);
}

const a = args(process.argv.slice(2));
const cmd = a._[0];
try {
  if (cmd === 'check') await check();
  else if (cmd === 'run') await run(a);
  else {
    console.log(
      readFileSync(fileURLToPath(import.meta.url), 'utf8')
        .split('\n')
        .slice(1, 11)
        .join('\n'),
    );
    process.exit(cmd ? 1 : 0);
  }
} catch (e) {
  console.error(`✗ ${e.message}`);
  process.exit(1);
}
