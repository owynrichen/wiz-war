#!/usr/bin/env node
// Voices the tutorial guide (wiz-war-nzy.4) on the art PC's ComfyUI (docs/architecture/audio-voice.md). Default
// engine: the native ChatterboxTTS node (wildminder ComfyUI-Chatterbox, official ResembleAI weights) cloning a
// public-domain reference clip from tools/audio/voice-refs.json. One job at a time, each after an idle-queue check.
//
//   node tools/voice-gen.mjs check
//   node tools/voice-gen.mjs lines                       the spoken lines (key, hash, text); no GPU
//   node tools/voice-gen.mjs design [id ...] [--redo]    each candidate x exaggeration reads the 4 sample lines
//   node tools/voice-gen.mjs run [--voice <id>[@<exag>]] [--keys k1,k2] [--redo] [--force]   every tutorial line
//   node tools/voice-gen.mjs process [--voice ...]       redo post-processing and lip sync from raw; no GPU
//   node tools/voice-gen.mjs review                      review/audio/voice/index.html on the share
// --guide moon uses the second tutor's candidates (voice2-candidates.json) and review/audio/voice2/.
// --set tutorial-expansions: the expansion lessons (data/tutorial/malefic-curses.json), staged like the menu tour.
// --set tutorial-bestial: the Bestial Forces lesson (data/tutorial/bestial-forces.json), staged the same way.
// --set tutorial-fix: only the named fix lines (SETS), staged in review/audio/tutorial-fix/<guide>/ and imported alone.
// --set menu-tour works on the main menu tour's lines (data/tutorial/menu-tour.json, wiz-war-hmf) instead:
//   run, then `stage` (review copies in review/audio/menu-tour/<guide>/ and the pending list
//   data/audio/voice-pending.json, so the manifest lists them in review while the game stays silent), and after
//   approval `import`, which merges them into the lookup and drops them from the pending list.
//   node tools/voice-gen.mjs import [--voice ...]        chosen voice -> assets/audio/voice/<locale>/guide/, lookup
//   node tools/voice-gen.mjs stage [--voice ...]          review copies + data/audio/voice-pending.json (--set menu-tour)
//   node tools/voice-gen.mjs final-review                review/audio/voice/final/index.html: every line + caption
// Every command takes --locale <code> (default en); English uses ChatterboxTTS, other languages ChatterboxMTLTTS.
//
// Lines are named <text key>-<hash of the spoken text>, so a line regenerates only when its text changes.
// Raw takes: <share>/audio/raw/voice/<voice>/<locale>/; processed (Opus, AAC, lip-sync JSON):
// <share>/audio/voice/<voice>/<locale>/. Candidates: <share>/audio/raw/voice/candidates/<variant>/.
// Reference clips are uploaded only to ComfyUI's input/wizwar-voice-refs/.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { guardDeletions, setDeletions } from './asset-guard.mjs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { COMFY_URL, SHARE_ART } from './artpc.mjs';
import { captionHash, chatterboxLanguage, speechBounds, tutorialLines, visemesFromEnvelope, visemesFromWords } from './audio/voice-lines.mjs';

const require = createRequire(import.meta.url);
const FF = require('ffmpeg-static');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const url = COMFY_URL;
const SHARE = SHARE_ART;
const RAW = join(SHARE, 'audio/raw/voice');
const OUT = join(SHARE, 'audio/voice');
let REVIEW = join(SHARE, 'review/audio/voice');
let CANDIDATES = join(root, 'tools/audio/voice-candidates.json');
const REFS = join(root, 'tools/audio/voice-refs.json');
const REFS_DIR = join(SHARE, 'audio/voice-refs');
const WF_NATIVE = join(root, 'tools/comfy/workflows/chatterbox-tts.api.json');
const REF_SUBFOLDER = 'wizwar-voice-refs';
const SR = 48000;
const LUFS = -16;
const BITRATE = { opus: '32k', aac: '48k' };
/** Set from --locale (default en); every path and lookup is per locale. */
let LOCALE = 'en';
let GUIDE = 'guide';
const ASSETS = join(root, 'assets/audio/voice');
const LOOKUP = join(root, 'data/audio/voice-lines.json');
const WF_MTL = join(root, 'tools/comfy/workflows/chatterbox-mtl-tts.api.json');
const PENDING = join(root, 'data/audio/voice-pending.json');
/**
 * --set: 'tutorial' (the basic and advanced tutorials), 'menu-tour', or a fix set: a few named tutorial lines voiced,
 * staged and imported on their own (review/audio/<set>/), so approving them never touches the other lines.
 */
let SET = 'tutorial';
const SETS = {
  tutorial: { tutorials: ['basic', 'advanced'] },
  'menu-tour': { tutorials: ['menu-tour'] },
  // wiz-war-n8h: the basic tutorial's "end your turn" step after the first treasure
  'tutorial-fix': { tutorials: ['basic'], keys: ['tutorial.basic.endTurn.say'] },
  // wiz-war-pjh.3: the expansion lessons (Malefic Curses), staged in review/audio/tutorial-expansions/<guide>/
  'tutorial-expansions': { tutorials: ['malefic-curses'] },
  // wiz-war-pjh.1.12: the Bestial Forces lesson, staged in review/audio/tutorial-bestial/<guide>/
  'tutorial-bestial': { tutorials: ['bestial-forces'] },
};
/** The set a text key belongs to: a fix set that names it, else the menu tour or the tutorials. */
function setOf(key) {
  const fix = Object.entries(SETS).find(([, v]) => v.keys?.includes(key));
  if (fix) return fix[0];
  if (key.startsWith('tutorial.mc.')) return 'tutorial-expansions';
  if (key.startsWith('tutorial.bf.')) return 'tutorial-bestial';
  return key.startsWith('tutorial.menuTour.') ? 'menu-tour' : 'tutorial';
}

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
  if (!info.ChatterboxTTS || !info.LoadAudio) throw new Error('ChatterboxTTS (wildminder ComfyUI-Chatterbox) is not installed on ComfyUI');
  const packs = info.ChatterboxTTS.input.required.model_pack_name[1]?.options ?? info.ChatterboxTTS.input.required.model_pack_name[0];
  if (!packs.includes('chatterbox')) throw new Error(`ChatterboxTTS has no 'chatterbox' pack (has ${packs.join(', ')})`);
  console.log(`✓ ComfyUI at ${url}; queue ${await queueBusy()} busy; ChatterboxTTS pack 'chatterbox'`);
}

/** Uploads a reference clip into ComfyUI's input/wizwar-voice-refs/ and returns the LoadAudio value. */
async function uploadRef(file, name) {
  const form = new FormData();
  form.append('image', new Blob([readFileSync(file)]), name);
  form.append('type', 'input');
  form.append('subfolder', REF_SUBFOLDER);
  form.append('overwrite', 'true');
  const r = await (await api('/upload/image', { method: 'POST', body: form })).json();
  return r.subfolder ? `${r.subfolder}/${r.name}` : r.name;
}

/** Queues a workflow and waits; returns { audio: [{filename, subfolder, type}], text: [string] }. */
async function runJob(graph) {
  const g = structuredClone(graph);
  delete g._doc;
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
    await api('/free', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ unload_models: true, free_memory: true }) });
  } catch (e) {
    console.warn(`! unload failed: ${e.message}`);
  }
}

// --- lines -------------------------------------------------------------------------------------------------------

/** Why a locale can't be voiced (null when it can): no tutorial text, a pseudo locale, or a language Chatterbox
 * doesn't speak. */
function localeProblem(locale) {
  if (/^pseudo/.test(locale)) return 'pseudo locales are for layout testing';
  if (!existsSync(join(root, `data/locales/${locale}.tutorial.json`))) return `no data/locales/${locale}.tutorial.json yet`;
  if (!chatterboxLanguage(locale)) return 'Chatterbox has no voice for this language';
  return null;
}

function loadLines() {
  const strings = JSON.parse(readFileSync(join(root, `data/locales/${LOCALE}.tutorial.json`), 'utf8'));
  const tutorials = SETS[SET].tutorials.map((id) => ({
    id,
    json: JSON.parse(readFileSync(join(root, `data/tutorial/${id}.json`), 'utf8')),
  }));
  const cardsIn = (d) => readdirSync(join(root, d)).flatMap((f) => JSON.parse(readFileSync(join(root, d, f), 'utf8')).map((c) => [c.id, c.name]));
  const cards = Object.fromEntries([...cardsIn('data/cards/schools'), ...cardsIn('data/cards/expansions')]);
  return { lines: tutorialLines(tutorials, strings, cards).filter((l) => setOf(l.key) === SET), strings };
}

const candidates = () => JSON.parse(readFileSync(CANDIDATES, 'utf8'));

/**
 * Speaks one line, cloning `ref` (an id in voice-refs.json), and saves <dest>.flac. The node has no aligner, so lip
 * sync uses the amplitude envelope.
 */
async function speak({ text, ref, settings, dest, force }) {
  const refFile = join(REFS_DIR, `${ref}.flac`);
  if (!existsSync(refFile)) throw new Error(`reference clip ${refFile} missing; run node tools/audio/voice-refs.mjs`);
  await waitIdle({ force });
  const started = Date.now();
  const language = chatterboxLanguage(LOCALE);
  const wf = JSON.parse(readFileSync(language === 'en' ? WF_NATIVE : WF_MTL, 'utf8'));
  wf['1'].inputs.audio = await uploadRef(refFile, `${ref}.flac`);
  Object.assign(wf['2'].inputs, { text, ...settings }, language === 'en' ? {} : { language });
  if (!wf['2'].inputs.seed) throw new Error('seed 0 is random in ChatterboxTTS; set a fixed non-zero seed');
  wf['3'].inputs.filename_prefix = `wizwar/voice/${basename(dest)}`;
  const out = await runJob(wf);
  rmSync(`${dest}.words.json`, { force: true });
  if (!out.audio.length) throw new Error('job finished without audio');
  mkdirSync(dirname(dest), { recursive: true });
  await fetchOutput(out.audio[0], `${dest}.flac`);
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
  const measured = JSON.parse(ff(['-i', raw, '-af', `${pre},loudnorm=I=${LUFS}:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-']).match(/\{[^{}]*"input_i"[^{}]*\}/)[0]);
  const ln =
    `loudnorm=I=${LUFS}:TP=-1.5:LRA=11:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}` +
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
  try {
    words = JSON.parse(readFileSync(`${rawBase}.words.json`, 'utf8')).words ?? [];
  } catch {
    /* no timings */
  }
  words = words.map((w) => ({ word: w.word, start: round(w.start - start), end: round(w.end - start) })).filter((w) => w.end > 0 && w.start < duration);
  const spoken = ((meta.spoken ?? meta.text).match(/[\p{L}\p{N}']+/gu) ?? []).length;
  const aligned = words.length > 0 && Math.abs(words.length - spoken) <= Math.max(2, spoken * 0.25);
  const lipsync = {
    key: meta.key,
    hash: meta.hash,
    text: meta.text,
    spoken: meta.spoken ?? meta.text,
    locale: LOCALE,
    duration: round(duration),
    source: aligned ? 'whisper' : 'envelope',
    words: aligned ? words : [],
    visemes: aligned ? visemesFromWords(words, duration) : visemesFromEnvelope(final, SR),
  };
  writeFileSync(`${outBase}.lipsync.json`, `${JSON.stringify(lipsync, null, 1)}\n`);
  return lipsync;
}
const round = (t) => Math.round(t * 1000) / 1000;

// --- commands ----------------------------------------------------------------------------------------------------

const refsCfg = () => JSON.parse(readFileSync(REFS, 'utf8')).refs;

/** Every candidate x exaggeration: { vid: 'chenevert@0.8', dir: 'chenevert-x0.8', candidate, exaggeration }. */
function variants(cfg, ids = []) {
  return cfg.candidates.filter((c) => !ids.length || ids.includes(c.id)).flatMap((c) => c.exaggerations.map((x) => ({ vid: `${c.id}@${x}`, dir: `${c.id}-x${x}`, candidate: c, exaggeration: x })));
}

function sampleLines(cfg) {
  const { lines } = loadLines();
  return cfg.samples.map(
    (k) =>
      lines.find((l) => l.key === k) ??
      (() => {
        throw new Error(`sample ${k} is not a spoken line`);
      })(),
  );
}

async function design(a) {
  const cfg = candidates();
  const list = variants(cfg, a._.slice(1));
  if (!list.length) throw new Error(`no candidates match ${a._.slice(1).join(', ')}`);
  await check();
  await waitIdle({ first: true, force: a.force });
  const samples = sampleLines(cfg);
  try {
    for (const v of list) {
      for (const [i, s] of samples.entries()) {
        const dest = join(RAW, 'candidates', v.dir, `sample-${i + 1}`);
        if (existsSync(`${dest}.flac`) && !a.redo) continue;
        await speak({
          text: s.spoken,
          ref: v.candidate.ref,
          settings: { ...v.candidate.speak, exaggeration: v.exaggeration },
          dest,
          force: a.force,
        });
      }
    }
  } finally {
    await unloadJob();
  }
  for (const v of list) {
    for (const [i, s] of samples.entries()) {
      processLine(join(RAW, 'candidates', v.dir, `sample-${i + 1}`), join(REVIEW, v.dir, `sample-${i + 1}`), s);
    }
  }
  review();
}

/** The chosen voice: --voice <id>[@<exaggeration>] or `chosen` in voice-candidates.json. */
function voiceId(a) {
  const want = a.voice === true ? undefined : (a.voice ?? candidates().chosen);
  if (!want) throw new Error('no voice chosen yet: pass --voice <candidate id>[@<exaggeration>], or set "chosen" in tools/audio/voice-candidates.json');
  const [id, x] = String(want).split('@');
  const c = candidates().candidates.find((v) => v.id === id);
  if (!c) throw new Error(`unknown voice ${id}`);
  const exaggeration = x !== undefined ? Number(x) : c.exaggerations[0];
  return { id: `${c.id}-x${exaggeration}`, ref: c.ref, settings: { ...c.speak, exaggeration } };
}

function selected(a) {
  const { lines } = loadLines();
  const keys = typeof a.keys === 'string' ? a.keys.split(',') : null;
  return keys ? lines.filter((l) => keys.includes(l.key) || keys.includes(l.id)) : lines;
}

async function run(a) {
  const c = voiceId(a);
  await check();
  await waitIdle({ first: true, force: a.force });
  const lines = selected(a);
  const rawDir = join(RAW, c.id, LOCALE);
  const todo = lines.filter((l) => a.redo || !existsSync(join(rawDir, `${l.id}.flac`)));
  console.log(`${lines.length} lines, ${todo.length} to generate with ${c.id}`);
  try {
    for (const l of todo) {
      await speak({
        text: l.spoken,
        ref: c.ref,
        settings: c.settings,
        dest: join(rawDir, l.id),
        force: a.force,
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
    if (!existsSync(join(rawDir, `${l.id}.flac`))) {
      console.warn(`! missing raw ${l.id}`);
      continue;
    }
    const ls = processLine(join(rawDir, l.id), join(outDir, l.id), l);
    index[l.id] = { key: l.key, hash: l.hash, duration: ls.duration, lipsync: ls.source };
    console.log(`✓ processed ${l.id} (${ls.duration.toFixed(1)} s, ${ls.source})`);
  }
  // stale takes (text changed) stay on the share; the index lists only current lines
  writeFileSync(join(outDir, 'index.json'), `${JSON.stringify({ voice: c.id, locale: LOCALE, lines: index }, null, 1)}\n`);
}

function review() {
  const cfg = candidates();
  const refs = Object.fromEntries(refsCfg().map((r) => [r.id, r]));
  const samples = sampleLines(cfg);
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const player = (src) => `<audio controls preload="none"><source src="${src}.webm" type="audio/webm"><source src="${src}.m4a" type="audio/mp4"></audio>`;
  mkdirSync(join(REVIEW, 'refs'), { recursive: true });
  const sections = cfg.candidates
    .map((c) => {
      const r = refs[c.ref];
      const refOut = join(REVIEW, 'refs', `${c.ref}.m4a`);
      const refIn = join(REFS_DIR, `${c.ref}.flac`);
      if (existsSync(refIn) && !existsSync(refOut)) ff(['-i', refIn, '-c:a', 'aac', '-b:a', '96k', refOut]);
      const vs = c.exaggerations.filter((x) => existsSync(join(REVIEW, `${c.id}-x${x}`)));
      if (!vs.length) return '';
      const head = `<tr><th>Line</th>${vs.map((x) => `<th>exaggeration ${x}</th>`).join('')}</tr>`;
      const rows = samples.map((s, i) => `<tr><td><q>${esc(s.text)}</q></td>${vs.map((x) => `<td>${player(`${c.id}-x${x}/sample-${i + 1}`)}</td>`).join('')}</tr>`);
      return `
<section><h2>${esc(c.id)}: ${esc(c.label)}</h2>
<p class="d"><b>Reference</b> <audio controls preload="none" src="refs/${esc(c.ref)}.m4a"></audio><br>
${esc(r.reader)}, <i>${esc(r.work)}</i>, chapter ${esc(r.chapter)}, ${r.start}–${r.end} s of
<a href="https://archive.org/details/${esc(r.item)}">${esc(r.file)}</a> (LibriVox). ${esc(r.licence)}.<br>
Settings: ChatterboxTTS pack chatterbox, ${esc(JSON.stringify(c.speak))}, fp32. Pick with <code>"chosen": "${esc(c.id)}@&lt;exaggeration&gt;"</code>.</p>
<table>${head}${rows.join('')}</table></section>`;
    })
    .filter(Boolean);
  writeFileSync(
    join(REVIEW, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Guide voice candidates</title>
<style>body{font:15px system-ui;max-width:72rem;margin:2rem auto;padding:0 1rem}section{border-top:1px solid #ccc;padding:.5rem 0}.d{color:#444}td,th{padding:.3rem .5rem;text-align:start;vertical-align:middle}td:first-child{max-width:28rem}audio{height:2rem}</style>
<h1>${CANDIDATES.includes('voice2') ? 'Second tutor (the Moon aunt) voice candidates (wiz-war-3e3.4.2.9.2)' : 'Guide voice candidates (wiz-war-nzy.4)'}</h1>
<p>${CANDIDATES.includes('voice2') ? 'A warm, wise, playful witch.' : 'A warm, wise, slightly mischievous old wizard.'} Each candidate clones a public-domain LibriVox reading with Chatterbox and reads the same four tutorial lines at two exaggeration levels (0.5 is neutral; higher is more theatrical). Processed as in the game: trimmed, de-essed, -16 LUFS. Pick one and set <code>chosen</code> in <code>tools/audio/${basename(CANDIDATES)}</code>.</p>
${sections.join('\n')}`,
  );
  console.log(`✓ review page: ${join(REVIEW, 'index.html')} (${sections.length} candidates)`);
}

/** Copies the chosen voice's processed lines for LOCALE into assets/audio/voice/<locale>/<guide>/ and rewrites that
 * locale's part of data/audio/voice-lines.json (the client lookup: locale -> guide -> text key). */
function importLines(a) {
  const c = voiceId(a);
  const { lines } = loadLines();
  const src = join(OUT, c.id, LOCALE);
  const dest = join(ASSETS, LOCALE, GUIDE);
  // clear only this set's files: the other sets share the folder (files are <key>-<hash>.<ext>)
  mkdirSync(dest, { recursive: true });
  // wiz-war-czh.13: an import once deleted 140 voice files; refuse to delete files it doesn't write again
  const voiced = lines.filter((l) => existsSync(join(src, `${l.id}.webm`)));
  const written = voiced.flatMap((l) => [`${l.id}.webm`, `${l.id}.m4a`, `${l.id}.lipsync.json`]);
  const inSet = (f) => setOf(f.replace(/-[0-9a-f]+\..*$/, '')) === SET;
  guardDeletions(
    `voice-gen import (${LOCALE}/${GUIDE}, set ${SET})`,
    setDeletions(readdirSync(dest), inSet, written).map((f) => join(dest, f)),
    a['allow-delete'] === true,
  );
  const before = existsSync(LOOKUP) ? Object.keys(JSON.parse(readFileSync(LOOKUP, 'utf8')).lines?.[LOCALE]?.[GUIDE] ?? {}) : [];
  const voicedKeys = new Set(voiced.map((l) => l.key));
  guardDeletions(
    `voice-gen import (${LOCALE}/${GUIDE}, set ${SET}) voice-lines.json`,
    before.filter((k) => setOf(k) === SET && !voicedKeys.has(k)).map((k) => `line ${k}`),
    a['allow-delete'] === true,
  );
  for (const f of readdirSync(dest)) if (inSet(f) && !written.includes(f)) rmSync(join(dest, f), { force: true });
  const ref = refsCfg().find((r) => r.id === c.ref);
  const lookup = existsSync(LOOKUP) ? JSON.parse(readFileSync(LOOKUP, 'utf8')) : { version: 1, guides: {}, lines: {} };
  lookup._doc =
    'Voiced tutorial lines (wiz-war-nzy.4), written by `node tools/voice-gen.mjs import --locale <code>`. lines[locale][guide][text key]: hash = sha256 of the spoken text (file names), captionHash = FNV-1a of the caption (the client plays a line only when it matches the caption it shows), files, lipsync (viseme keyframes). A locale or key that is missing means captions only; there is no fallback to another language.';
  lookup.guides[GUIDE] = {
    voice: c.id,
    ref: c.ref,
    settings: c.settings,
    // the reference clip's provenance, shown in the Library's Tutorial voice credits
    reference: { reader: ref.reader, work: ref.work, chapter: ref.chapter, start: ref.start, end: ref.end, licence: ref.licence, url: `https://archive.org/details/${ref.item}` },
    licence: `Voice generated with Chatterbox (Resemble AI, MIT) cloning ${ref.reader}'s LibriVox reading of ${ref.work}, chapter ${ref.chapter}, ${ref.start}-${ref.end} s (${ref.licence}; https://archive.org/details/${ref.item})`,
    source: `Chatterbox (ResembleAI/chatterbox, native ChatterboxTTS node); reference ${ref.reader} (LibriVox)`,
  };
  const out = {};
  for (const l of lines) {
    const base = join(src, l.id);
    if (!existsSync(`${base}.webm`)) {
      console.warn(`! ${l.id} not voiced yet; captions only`);
      continue;
    }
    const files = {};
    for (const ext of ['webm', 'm4a']) {
      writeFileSync(join(dest, `${l.id}.${ext}`), readFileSync(`${base}.${ext}`));
      files[ext] = `assets/audio/voice/${LOCALE}/${GUIDE}/${l.id}.${ext}`;
    }
    const ls = JSON.parse(readFileSync(`${base}.lipsync.json`, 'utf8'));
    const lipsync = `assets/audio/voice/${LOCALE}/${GUIDE}/${l.id}.lipsync.json`;
    writeFileSync(join(root, lipsync), `${JSON.stringify({ duration: ls.duration, source: ls.source, visemes: ls.visemes })}\n`);
    out[l.key] = { hash: l.hash, captionHash: captionHash(l.text), duration: ls.duration, files, lipsync };
  }
  // the other sets' lines for this guide stay (each set is imported separately)
  const kept = Object.fromEntries(Object.entries(lookup.lines[LOCALE]?.[GUIDE] ?? {}).filter(([k]) => setOf(k) !== SET));
  lookup.lines[LOCALE] = { ...(lookup.lines[LOCALE] ?? {}), [GUIDE]: { ...kept, ...out } };
  writeFileSync(LOOKUP, `${JSON.stringify(lookup, null, 1)}\n`);
  // imported: no longer pending
  if (existsSync(PENDING)) {
    const pending = JSON.parse(readFileSync(PENDING, 'utf8'));
    for (const k of Object.keys(out)) delete pending.lines?.[LOCALE]?.[GUIDE]?.[k];
    writeFileSync(PENDING, `${JSON.stringify(pending, null, 1)}\n`);
  }
  console.log(`✓ ${Object.keys(out).length}/${lines.length} lines for ${LOCALE}/${GUIDE} in ${relative(root, dest)}; lookup ${relative(root, LOOKUP)}`);
}

/**
 * Review copies of a set's lines (review/audio/menu-tour/<guide>/ on the share, with an index page) and their entries in
 * data/audio/voice-pending.json: listed in the art manifest as in review, not played by the game until imported.
 */
function stage(a) {
  const c = voiceId(a);
  const { lines } = loadLines();
  const dir = join(SHARE, 'review/audio', SET, GUIDE);
  mkdirSync(dir, { recursive: true });
  const ref = refsCfg().find((r) => r.id === c.ref);
  const pending = existsSync(PENDING)
    ? JSON.parse(readFileSync(PENDING, 'utf8'))
    : {
        _doc: 'Voice lines generated and waiting for approval (tools/voice-gen.mjs stage): the art manifest lists them in review; the game shows their captions only until `voice-gen import` moves them into voice-lines.json.',
        lines: {},
      };
  const mine = (pending.lines[LOCALE] ??= {})[GUIDE] ?? {};
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const rows = [];
  for (const l of lines) {
    const base = join(OUT, c.id, LOCALE, l.id);
    if (!existsSync(`${base}.webm`)) {
      console.warn(`! ${l.id} not voiced yet`);
      continue;
    }
    for (const ext of ['webm', 'm4a']) writeFileSync(join(dir, `${l.id}.${ext}`), readFileSync(`${base}.${ext}`));
    const ls = JSON.parse(readFileSync(`${base}.lipsync.json`, 'utf8'));
    mine[l.key] = {
      hash: l.hash,
      captionHash: captionHash(l.text),
      duration: ls.duration,
      audio: `assets/audio/voice/${LOCALE}/${GUIDE}/${l.id}.webm`,
      review: `review/audio/${SET}/${GUIDE}/${l.id}.webm`,
      licence: `Voice generated with Chatterbox (Resemble AI, MIT) cloning ${ref.reader}'s LibriVox reading of ${ref.work}, chapter ${ref.chapter}, ${ref.start}-${ref.end} s (${ref.licence}; https://archive.org/details/${ref.item})`,
    };
    rows.push(
      `<tr><td><code>${esc(l.key)}</code><br><small>${ls.duration.toFixed(1)} s</small></td><td>${esc(l.text)}</td><td><audio controls preload="none"><source src="${l.id}.webm" type="audio/webm"><source src="${l.id}.m4a" type="audio/mp4"></audio></td></tr>`,
    );
  }
  pending.lines[LOCALE][GUIDE] = mine;
  writeFileSync(PENDING, `${JSON.stringify(pending, null, 1)}\n`);
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>${esc(SET)} voice (${esc(GUIDE)}, ${LOCALE})</title>
<style>body{font:15px system-ui;max-width:76rem;margin:2rem auto;padding:0 1rem}td,th{padding:.35rem .5rem;text-align:start;vertical-align:top;border-top:1px solid #ddd}small{color:#666}audio{height:2rem}</style>
<h1>${GUIDE === 'guide' ? 'Star sage' : 'Moon aunt'}: ${esc(SET)} lines (${LOCALE}, ${rows.length})</h1>
<p>Voice <b>${esc(c.id)}</b>, ${esc(JSON.stringify(c.settings))}. Pending approval: the game shows captions only until <code>node tools/voice-gen.mjs import --set ${esc(SET)}${GUIDE === 'guide' ? '' : ' --guide moon'}</code>.</p>
<table><tr><th>Key</th><th>Caption</th><th>Audio</th></tr>${rows.join('\n')}</table>`,
  );
  console.log(`✓ ${rows.length}/${lines.length} lines staged in ${dir}; pending list ${relative(root, PENDING)}`);
}

/** Final review page: every voiced line with its caption (and the spoken text when it differs). */
function finalReview(a) {
  const c = voiceId(a);
  const { lines } = loadLines();
  const dir = join(REVIEW, 'final', LOCALE);
  mkdirSync(dir, { recursive: true });
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const rows = lines.map((l, i) => {
    const base = join(OUT, c.id, LOCALE, l.id);
    if (!existsSync(`${base}.webm`)) return `<tr><td>${i + 1}</td><td><code>${esc(l.key)}</code></td><td>${esc(l.text)}</td><td>not voiced</td></tr>`;
    for (const ext of ['webm', 'm4a']) writeFileSync(join(dir, `${l.id}.${ext}`), readFileSync(`${base}.${ext}`));
    const ls = JSON.parse(readFileSync(`${base}.lipsync.json`, 'utf8'));
    const spoken = l.spoken !== l.text ? `<br><small>spoken: ${esc(l.spoken)}</small>` : '';
    return `<tr><td>${i + 1}</td><td><code>${esc(l.key)}</code><br><small>${l.tutorial}, ${ls.duration.toFixed(1)} s</small></td><td>${esc(l.text)}${spoken}</td><td><audio controls preload="none"><source src="${LOCALE}/${l.id}.webm" type="audio/webm"><source src="${LOCALE}/${l.id}.m4a" type="audio/mp4"></audio></td></tr>`;
  });
  const ref = refsCfg().find((r) => r.id === c.ref);
  writeFileSync(
    join(REVIEW, 'final', 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Guide voice: final lines (${LOCALE})</title>
<style>body{font:15px system-ui;max-width:76rem;margin:2rem auto;padding:0 1rem}td,th{padding:.35rem .5rem;text-align:start;vertical-align:top;border-top:1px solid #ddd}small{color:#666}audio{height:2rem}</style>
<h1>${GUIDE === 'guide' ? 'Guide' : 'Moon aunt'} voice: every tutorial line (${LOCALE}, ${lines.length} lines)</h1>
<p>Voice <b>${esc(c.id)}</b>: Chatterbox cloning ${esc(ref.reader)}, <i>${esc(ref.work)}</i>, chapter ${esc(ref.chapter)}, ${ref.start}-${ref.end} s (LibriVox, ${esc(ref.licence)}). Settings ${esc(JSON.stringify(c.settings))}. Captions show the real card names; the spoken text drops punctuation inside card names (Zot! is read "Zot"). Lip sync: amplitude envelope.</p>
<table><tr><th>#</th><th>Key</th><th>Caption</th><th>Audio</th></tr>${rows.join('\n')}</table>`,
  );
  console.log(`✓ final review: ${join(REVIEW, 'final', 'index.html')}`);
}

const a = args(process.argv.slice(2));
const cmd = a._[0];
if (typeof a.locale === 'string') LOCALE = a.locale;
// --guide moon: the second tutor's candidates and review page (wiz-war-3e3.4.2.9.2)
if (typeof a.set === 'string') {
  if (!SETS[a.set]) throw new Error(`unknown --set ${a.set} (${Object.keys(SETS).join(', ')})`);
  SET = a.set;
}
if (a.guide === 'moon') {
  CANDIDATES = join(root, 'tools/audio/voice2-candidates.json');
  REVIEW = join(SHARE, 'review/audio/voice2');
  GUIDE = 'guide-moon';
}
if (['design', 'run', 'process', 'import', 'final-review', 'lines', 'stage'].includes(cmd)) {
  const why = localeProblem(LOCALE);
  if (why) {
    console.log(`– skipping locale ${LOCALE}: ${why}; the tutorial shows captions only`);
    process.exit(0);
  }
}
try {
  if (cmd === 'check') await check();
  else if (cmd === 'lines') for (const l of loadLines().lines) console.log(`${l.id}\t${l.spoken}`);
  else if (cmd === 'design') await design(a);
  else if (cmd === 'run') await run(a);
  else if (cmd === 'process') processAll(voiceId(a), selected(a));
  else if (cmd === 'review') review();
  else if (cmd === 'import') importLines(a);
  else if (cmd === 'final-review') finalReview(a);
  else if (cmd === 'stage') stage(a);
  else {
    console.log(
      readFileSync(fileURLToPath(import.meta.url), 'utf8')
        .split('\n')
        .slice(1, 20)
        .join('\n'),
    );
    process.exit(cmd ? 1 : 0);
  }
} catch (e) {
  console.error(`✗ ${e.message}`);
  process.exit(1);
}
