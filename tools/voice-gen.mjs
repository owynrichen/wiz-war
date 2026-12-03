#!/usr/bin/env node
// Voices the tutorial guide (wiz-war-nzy.4) on the art PC's ComfyUI with the wizwar_tts nodes
// (tools/comfyui/wizwar_tts, docs/architecture/audio-voice.md). One job at a time, each after an idle-queue check.
//
//   node tools/voice-gen.mjs check                       nodes and models on the server
//   node tools/voice-gen.mjs lines                       the spoken lines (key, hash, text); no GPU
//   node tools/voice-gen.mjs design [id ...]             candidate voices: reference clip + the 4 sample lines
//   node tools/voice-gen.mjs run [--voice <id>] [--keys k1,k2] [--force]   every tutorial line (missing ones only)
//   node tools/voice-gen.mjs process [--voice <id>]      redo post-processing and lip sync from raw; no GPU
//   node tools/voice-gen.mjs review                      review/audio/voice/index.html on the share
//
// Lines are named <text key>-<hash of the spoken text>, so a line regenerates only when its text changes.
// Raw takes and word timings: <share>/audio/raw/voice/<voice>/<locale>/; processed (Opus, AAC, lip-sync JSON):
// <share>/audio/voice/<voice>/<locale>/. Candidates: <share>/audio/raw/voice/candidates/<id>/.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { speechBounds, tutorialLines, visemesFromEnvelope, visemesFromWords } from './audio/voice-lines.mjs';

const require = createRequire(import.meta.url);
const FF = require('ffmpeg-static');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const comfyCfg = JSON.parse(readFileSync(join(root, 'tools/comfy/comfy.json'), 'utf8'));
const url = (process.env.WIZWAR_COMFY_URL ?? comfyCfg.url).replace(/\/$/, '');
const share = JSON.parse(readFileSync(join(root, 'data/art/share.json'), 'utf8'));
const SHARE = join(process.env.WIZWAR_ART_SHARE_DEV ?? share.roots.dev, share.folder);
const RAW = join(SHARE, 'audio/raw/voice');
const OUT = join(SHARE, 'audio/voice');
const REVIEW = join(SHARE, 'review/audio/voice');
const CANDIDATES = join(root, 'tools/audio/voice-candidates.json');
const WF_SPEAK = join(root, 'tools/comfyui/workflows/tts.json');
const WF_DESIGN = join(root, 'tools/comfyui/workflows/tts-design.json');
const SR = 48000;
const LUFS = -16;
const BITRATE = { opus: '32k', aac: '64k' };
const LOCALE = 'en';

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) out[a.slice(2)] = argv[i + 1]?.startsWith('--') || i + 1 >= argv.length ? true : argv[++i];
    else out._.push(a);
  }
  return out;
}

// --- ComfyUI -----------------------------------------------------------------------------------------------------

async function api(path, init) {
  const r = await fetch(`${url}${path}`, init);
  if (!r.ok) throw new Error(`${init?.method ?? 'GET'} ${path}: ${r.status} ${await r.text()}`);
  return r;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function queueBusy() {
  const q = await (await api('/queue')).json();
  return q.queue_running.length + q.queue_pending.length;
}

/** The first check fails fast on a busy queue (unless --force); in a batch we wait for someone else's job. */
async function waitIdle({ first = false, force = false } = {}) {
  if (force) return;
  if (first && (await queueBusy())) throw new Error('ComfyUI queue is busy; wait for it, or pass --force');
  for (let i = 0; (await queueBusy()) > 0; i++) {
    if (i === 0) console.log('… queue busy, waiting');
    await sleep(5000);
  }
}

async function check() {
  const info = await (await api('/object_info')).json();
  const need = ['WizWarTTSVoice', 'WizWarTTSSpeak', 'WizWarTTSDesign', 'WizWarTTSAlign', 'WizWarTTSText'];
  const missing = need.filter((n) => !info[n]);
  if (missing.length) throw new Error(`not installed on ComfyUI: ${missing.join(', ')} (run tools/install-tts-node.ps1, restart ComfyUI)`);
  const models = {
    chatterbox: info.WizWarTTSSpeak.input.required.model[0],
    parler: info.WizWarTTSDesign.input.required.model[0],
    whisper: info.WizWarTTSAlign.input.required.model[0],
  };
  for (const [k, v] of Object.entries(models)) {
    if (!v.length || v[0].startsWith('(no ')) throw new Error(`no ${k} model on the server (run tools/install-tts.ps1)`);
  }
  console.log(`✓ ComfyUI at ${url}; queue ${await queueBusy()} busy`);
  for (const [k, v] of Object.entries(models)) console.log(`✓ ${k}: ${v.join(', ')}`);
  return models;
}

async function upload(file, name) {
  const form = new FormData();
  form.append('image', new Blob([readFileSync(file)]), name);
  form.append('type', 'input');
  form.append('overwrite', 'true');
  return (await (await api('/upload/image', { method: 'POST', body: form })).json()).name;
}

/** Queues a workflow and waits; returns { audio: [{filename, subfolder, type}], text: [string] }. */
async function runJob(graph) {
  const g = structuredClone(graph);
  delete g._doc;
  const res = await (await api('/prompt', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: g, client_id: randomUUID() }),
  })).json();
  if (res.node_errors && Object.keys(res.node_errors).length) throw new Error(`node errors: ${JSON.stringify(res.node_errors)}`);
  const id = res.prompt_id;
  const started = Date.now();
  for (;;) {
    await sleep(1500);
    const h = (await (await api(`/history/${id}`)).json())[id];
    if (h?.status?.status_str === 'error') {
      const msg = h.status.messages?.find(([k]) => k === 'execution_error')?.[1];
      throw new Error(`ComfyUI error: ${msg?.exception_message ?? JSON.stringify(h.status)}`);
    }
    if (h?.status?.completed) {
      const outs = Object.values(h.outputs ?? {});
      return { audio: outs.flatMap((o) => o.audio ?? []), text: outs.flatMap((o) => o.text ?? []) };
    }
    if (Date.now() - started > 15 * 60_000) throw new Error(`timed out waiting for ${id}`);
  }
}

async function fetchOutput(f, dest) {
  const q = new URLSearchParams({ filename: f.filename, subfolder: f.subfolder ?? '', type: f.type ?? 'output' });
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, Buffer.from(await (await api(`/view?${q}`)).arrayBuffer()));
}

async function unloadJob() {
  try {
    await runJob({ 1: { class_type: 'WizWarTTSUnload', inputs: {} } });
  } catch (e) {
    console.warn(`! unload failed: ${e.message}`);
  }
}

// --- lines -------------------------------------------------------------------------------------------------------

function loadLines() {
  const strings = JSON.parse(readFileSync(join(root, `data/locales/${LOCALE}.tutorial.json`), 'utf8'));
  const tutorials = ['basic', 'advanced'].map((id) => ({
    id, json: JSON.parse(readFileSync(join(root, `data/tutorial/${id}.json`), 'utf8')),
  }));
  return { lines: tutorialLines(tutorials, strings), strings };
}

const candidates = () => JSON.parse(readFileSync(CANDIDATES, 'utf8'));

/** Speaks one line with a reference clip (uploaded first) and returns the raw FLAC and the words JSON paths. */
async function speak({ text, refFile, refName, settings, model, whisper, dest, keepLoaded, force }) {
  const wf = JSON.parse(readFileSync(WF_SPEAK, 'utf8'));
  await waitIdle({ force });
  wf['1'].inputs.audio = await upload(refFile, refName);
  Object.assign(wf['3'].inputs, { text, model, ...settings, keep_loaded: true });
  wf['4'].inputs.filename_prefix = `wizwar/voice/${basename(dest)}`;
  Object.assign(wf['5'].inputs, { text, model: whisper, keep_loaded: keepLoaded });
  const started = Date.now();
  const out = await runJob(wf);
  if (!out.audio.length) throw new Error('job finished without audio');
  await fetchOutput(out.audio[0], `${dest}.flac`);
  writeFileSync(`${dest}.words.json`, out.text[0] ?? '{"words":[]}');
  console.log(`✓ ${relative(SHARE, dest)} (${((Date.now() - started) / 1000).toFixed(0)} s)`);
}

// --- post-processing ---------------------------------------------------------------------------------------------

const ff = (a) => {
  const r = spawnSync(FF, ['-hide_banner', '-nostdin', '-y', ...a], { encoding: 'utf8', maxBuffer: 256 << 20 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${a.join(' ')}\n${r.stderr.slice(-2000)}`);
  return r.stderr;
};

function decodeMono(file) {
  const r = spawnSync(FF, ['-hide_banner', '-nostdin', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`decode ${file}: ${r.stderr}`);
  return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.byteLength));
}

/**
 * Trim silence, light de-ess and high-pass, two-pass loudness to -16 LUFS (true peak -1.5), encode Opus and AAC,
 * and write <base>.lipsync.json with viseme keyframes shifted by the trim.
 */
function processLine(rawBase, outBase, meta) {
  const raw = `${rawBase}.flac`;
  const samples = decodeMono(raw);
  const [start, end] = speechBounds(samples, SR);
  const pre = `atrim=start=${start}:end=${end},asetpts=N/SR/TB,highpass=f=70,deesser=i=0.3:m=0.5:f=0.5,afade=t=in:d=0.01,areverse,afade=t=in:d=0.04,areverse`;
  const measured = JSON.parse(ff(['-i', raw, '-af', `${pre},loudnorm=I=${LUFS}:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-'])
    .match(/\{[\s\S]*\}/)[0]);
  const ln = `loudnorm=I=${LUFS}:TP=-1.5:LRA=11:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}` +
    `:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true`;
  mkdirSync(dirname(outBase), { recursive: true });
  const wav = `${outBase}.tmp.wav`;
  ff(['-i', raw, '-af', `${pre},${ln}`, '-ac', '1', '-ar', String(SR), wav]);
  ff(['-i', wav, '-c:a', 'libopus', '-b:a', BITRATE.opus, '-application', 'voip', `${outBase}.webm`]);
  ff(['-i', wav, '-c:a', 'aac', '-b:a', BITRATE.aac, '-movflags', '+faststart', `${outBase}.m4a`]);
  const final = decodeMono(wav);
  rmSync(wav, { force: true });
  const duration = final.length / SR;

  let words = [];
  try { words = JSON.parse(readFileSync(`${rawBase}.words.json`, 'utf8')).words ?? []; } catch { /* no timings */ }
  words = words
    .map((w) => ({ word: w.word, start: round(w.start - start), end: round(w.end - start) }))
    .filter((w) => w.end > 0 && w.start < duration);
  const spoken = (meta.text.match(/[\p{L}\p{N}']+/gu) ?? []).length;
  const aligned = words.length > 0 && Math.abs(words.length - spoken) <= Math.max(2, spoken * 0.25);
  const lipsync = {
    key: meta.key, hash: meta.hash, text: meta.text, locale: LOCALE, duration: round(duration),
    source: aligned ? 'whisper' : 'envelope',
    words: aligned ? words : [],
    visemes: aligned ? visemesFromWords(words, duration) : visemesFromEnvelope(final, SR),
  };
  writeFileSync(`${outBase}.lipsync.json`, `${JSON.stringify(lipsync, null, 1)}\n`);
  return lipsync;
}
const round = (t) => Math.round(t * 1000) / 1000;

// --- commands ----------------------------------------------------------------------------------------------------

async function design(a) {
  const cfg = candidates();
  const ids = a._.slice(1);
  const list = cfg.candidates.filter((c) => !ids.length || ids.includes(c.id));
  if (!list.length) throw new Error(`no candidates match ${ids.join(', ')}`);
  const models = await check();
  await waitIdle({ first: true, force: a.force });
  const { lines } = loadLines();
  const samples = cfg.samples.map((k) => lines.find((l) => l.key === k) ?? (() => { throw new Error(`sample ${k} is not a spoken line`); })());
  const parler = cfg.parlerModel ?? models.parler[0];
  if (!models.parler.includes(parler)) throw new Error(`Parler model ${parler} not on the server (have ${models.parler.join(', ')})`);
  try {
    for (const c of list) {
      const dir = join(RAW, 'candidates', c.id);
      mkdirSync(dir, { recursive: true });
      const ref = c.ref ? join(root, c.ref) : join(dir, 'ref.flac');
      if (!c.ref && (!existsSync(ref) || a.redo)) {
        const wf = JSON.parse(readFileSync(WF_DESIGN, 'utf8'));
        Object.assign(wf['1'].inputs, { model: parler, description: c.description, text: cfg.refScript, seed: c.seed });
        wf['2'].inputs.filename_prefix = `wizwar/voice/design-${c.id}`;
        await waitIdle({ force: a.force });
        const out = await runJob(wf);
        await fetchOutput(out.audio[0], ref);
        console.log(`✓ designed ${c.id}: ${relative(SHARE, ref)}`);
      }
      for (const [i, s] of samples.entries()) {
        const dest = join(dir, `sample-${i + 1}`);
        if (existsSync(`${dest}.flac`) && !a.redo) continue;
        await speak({
          text: s.text, refFile: ref, refName: `wizwar-voice-${c.id}.flac`, settings: c.speak, model: models.chatterbox[0],
          whisper: models.whisper[0], dest, keepLoaded: true, force: a.force,
        });
      }
      for (const [i, s] of samples.entries()) {
        processLine(join(dir, `sample-${i + 1}`), join(REVIEW, c.id, `sample-${i + 1}`), s);
      }
      ff(['-i', ref, '-af', `loudnorm=I=${LUFS}:TP=-1.5`, '-c:a', 'aac', '-b:a', BITRATE.aac, join(REVIEW, c.id, 'ref.m4a')]);
    }
  } finally {
    await unloadJob();
  }
  review();
}

function voiceId(a) {
  const id = a.voice === true ? undefined : a.voice ?? candidates().chosen;
  if (!id) throw new Error('no voice chosen yet: pass --voice <candidate id>, or set "chosen" in tools/audio/voice-candidates.json');
  const c = candidates().candidates.find((x) => x.id === id);
  if (!c) throw new Error(`unknown voice ${id}`);
  return c;
}

function selected(a) {
  const { lines } = loadLines();
  const keys = typeof a.keys === 'string' ? a.keys.split(',') : null;
  return keys ? lines.filter((l) => keys.includes(l.key) || keys.includes(l.id)) : lines;
}

async function run(a) {
  const c = voiceId(a);
  const ref = c.ref ? join(root, c.ref) : join(RAW, 'candidates', c.id, 'ref.flac');
  if (!existsSync(ref)) throw new Error(`no reference clip for ${c.id} (${ref}); run design ${c.id} first`);
  const models = await check();
  await waitIdle({ first: true, force: a.force });
  const lines = selected(a);
  const rawDir = join(RAW, c.id, LOCALE);
  const todo = lines.filter((l) => a.redo || !existsSync(join(rawDir, `${l.id}.flac`)));
  console.log(`${lines.length} lines, ${todo.length} to generate with ${c.id}`);
  try {
    for (const [i, l] of todo.entries()) {
      await speak({
        text: l.text, refFile: ref, refName: `wizwar-voice-${c.id}.flac`, settings: c.speak, model: models.chatterbox[0],
        whisper: models.whisper[0], dest: join(rawDir, l.id), keepLoaded: i < todo.length - 1, force: a.force,
      });
    }
  } finally {
    if (todo.length) await unloadJob();
  }
  processAll(c, lines);
}

function processAll(c, lines) {
  const rawDir = join(RAW, c.id, LOCALE);
  const outDir = join(OUT, c.id, LOCALE);
  const index = {};
  for (const l of lines) {
    if (!existsSync(join(rawDir, `${l.id}.flac`))) { console.warn(`! missing raw ${l.id}`); continue; }
    const ls = processLine(join(rawDir, l.id), join(outDir, l.id), l);
    index[l.id] = { key: l.key, hash: l.hash, duration: ls.duration, lipsync: ls.source };
    console.log(`✓ processed ${l.id} (${ls.duration.toFixed(1)} s, ${ls.source})`);
  }
  // stale takes (text changed) stay on the share; the index lists only current lines
  writeFileSync(join(outDir, 'index.json'), `${JSON.stringify({ voice: c.id, locale: LOCALE, lines: index }, null, 1)}\n`);
}

function review() {
  const cfg = candidates();
  const { lines } = loadLines();
  const samples = cfg.samples.map((k) => lines.find((l) => l.key === k));
  const esc = (s) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const player = (src) => `<audio controls preload="none"><source src="${src}.webm" type="audio/webm"><source src="${src}.m4a" type="audio/mp4"></audio>`;
  const rows = cfg.candidates.filter((c) => existsSync(join(REVIEW, c.id))).map((c) => `
<section><h2>${esc(c.id)}: ${esc(c.label)}</h2>
<p class="d">${esc(c.description ?? `Reference: ${c.ref}`)}<br>Chatterbox: ${esc(JSON.stringify(c.speak))}</p>
<p><b>Reference clip</b> <audio controls preload="none" src="${c.id}/ref.m4a"></audio></p>
<ol>${samples.map((s, i) => `<li><q>${esc(s.text)}</q><br>${player(`${c.id}/sample-${i + 1}`)}</li>`).join('')}</ol></section>`);
  mkdirSync(REVIEW, { recursive: true });
  writeFileSync(join(REVIEW, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Guide voice candidates</title>
<style>body{font:15px system-ui;max-width:60rem;margin:2rem auto;padding:0 1rem}section{border-top:1px solid #ccc;padding:.5rem 0}.d{color:#555}li{margin:.6rem 0}audio{height:2rem;vertical-align:middle}</style>
<h1>Guide voice candidates (wiz-war-nzy.4)</h1>
<p>A warm, wise, slightly mischievous old wizard. Each candidate reads the same four lines. Pick one: set "chosen" in tools/audio/voice-candidates.json.</p>
${rows.join('\n')}`);
  console.log(`✓ review page: ${join(REVIEW, 'index.html')} (${rows.length} candidates)`);
}

const a = args(process.argv.slice(2));
const cmd = a._[0];
try {
  if (cmd === 'check') await check();
  else if (cmd === 'lines') for (const l of loadLines().lines) console.log(`${l.id}\t${l.text}`);
  else if (cmd === 'design') await design(a);
  else if (cmd === 'run') await run(a);
  else if (cmd === 'process') processAll(voiceId(a), selected(a));
  else if (cmd === 'review') review();
  else {
    console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 14).join('\n'));
    process.exit(cmd ? 1 : 0);
  }
} catch (e) {
  console.error(`✗ ${e.message}`);
  process.exit(1);
}
