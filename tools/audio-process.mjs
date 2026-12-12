// Sound effects pipeline (wiz-war-nzy.2, docs/architecture/audio.md): deterministic from the recipes in
// tools/audio/sfx-batch1.mjs to the sprite sheets in assets/audio.
//
//   node tools/audio-process.mjs fetch    download the Kenney CC0 packs into raw/kenney/ on the share
//   node tools/audio-process.mjs raw      mix each sprite's layers (Kenney files, procedural sources) into raw/mix/
//   node tools/audio-process.mjs build    mix (as raw), master (trim, fades, room reverb, loudness, true-peak limit, mono/stereo),
//                                         pack each sheet, encode Opus .webm + AAC .m4a, write the offsets JSON and
//                                         data/audio/sounds.json
//   node tools/audio-process.mjs review   a listening page on the share: review/audio/batch1/index.html
//   node tools/audio-process.mjs fetch-freesound / dice-review   the die roll's recordings (tools/audio/sfx-dice.mjs)
//   node tools/audio-process.mjs          raw, build and review
//
// Raw material stays on the share (audio/raw/); only the encoded sheets come into the repo. ffmpeg is the
// ffmpeg-static dev dependency. Then run `npm run art:manifest` and `node tools/check-audio.mjs`.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SHARE_ART } from './artpc.mjs';
import { KENNEY, SHEETS as BATCH1 } from './audio/sfx-batch1.mjs';
import { PICKS2, READY as BATCH2, SA2, saSprite, SEEDS as SEEDS2, SHEETS2 } from './audio/sfx-batch2.mjs';
import { credit, DICE, FREESOUND, freesoundUrl, PICK as DICE_PICK, sourcesOf } from './audio/sfx-dice.mjs';
import { BEFORE_NATURAL, LICENCE as SA_LICENCE, MODEL as SA_MODEL, NATURAL, NATURAL_SEEDS, PICKS, promptFor, SA, SEEDS as SA_SEEDS, SETTINGS as SA_SETTINGS } from './audio/sfx-sa.mjs';

const require = createRequire(import.meta.url);
const FF = require('ffmpeg-static');
const root = new URL('..', import.meta.url).pathname;
const SHARE = SHARE_ART;
const RAW = join(SHARE, 'audio/raw');
const REVIEW = join(SHARE, 'review/audio/batch1');
const TMP = join(tmpdir(), 'wizwar-audio');
const OUT = join(root, 'assets/audio');
const SR = 48000;
/** silence between sprites in a sheet (covers codec priming and pre-roll) */
const GAP = 0.15;
const TRUE_PEAK = 0.79; // about -2 dBFS sample peak, leaving room for inter-sample peaks after encoding
const BITRATE = { 1: { opus: '40k', aac: '64k' }, 2: { opus: '64k', aac: '96k' } };

const ff = (args) => {
  const r = spawnSync(FF, ['-hide_banner', '-nostdin', '-y', ...args], { encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${args.join(' ')}\n${r.stderr.slice(-2000)}`);
  return r.stderr;
};

function kenneyFile(path) {
  const [pack, name] = path.split('/');
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
  const hit = walk(join(RAW, 'kenney', pack)).find(
    (f) =>
      /\.(ogg|wav)$/.test(f) &&
      f
        .split('/')
        .pop()
        .replace(/\.(ogg|wav)$/, '') === name,
  );
  if (!hit) throw new Error(`Kenney file ${path} not found under ${RAW}/kenney (run fetch)`);
  return hit;
}

// --- fetch -----------------------------------------------------------------------------------------------------
function fetchKenney() {
  const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';
  const jar = join(TMP, 'kenney-cookies');
  for (const [pack, page] of Object.entries(KENNEY)) {
    const dir = join(RAW, 'kenney', pack);
    if (existsSync(dir)) continue;
    mkdirSync(dir, { recursive: true });
    const curl = (...a) => execFileSync('curl', ['-sL', '-A', UA, '-c', jar, '-b', jar, ...a], { maxBuffer: 256 << 20 });
    curl('-o', '/dev/null', page);
    const id = Buffer.from(`assets/${pack}`).toString('hex');
    const { url } = JSON.parse(curl('-H', `Referer: ${page}`, `https://kenney.nl/download-link/${id}`).toString());
    curl('-o', `${dir}.zip`, url);
    execFileSync('unzip', ['-qo', `${dir}.zip`, '-d', dir]);
    console.log(`fetched ${pack}`);
  }
}

// --- raw: mix the layers ---------------------------------------------------------------------------------------
const STEREO = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';

// Stable Audio sources (tools/audio/sfx-sa.mjs): a candidate replaces a batch-1 recipe, keeping its loudness. The
// model pads to the requested length with near-silence, so the tail is trimmed harder (-50 dB); loops take a steady
// stretch from the middle and crossfade its end into its start.
const LOOP = { from: 0.6, length: 1.2, xfade: 0.25 };
function saRecipe(id, seed, base) {
  const s = SA[id];
  if (s.loop) return { layers: [{ sa: id, seed, trim: [LOOP.from, LOOP.length + LOOP.xfade] }], lufs: base.lufs, rev: 0, loop: true, xfade: LOOP.xfade, sa: true };
  return { layers: [{ sa: id, seed }], lufs: base.lufs, rev: 0.05, tail: -50, fadeOut: 0.12, sa: true };
}
/** Batch 1 with the Stable Audio picks swapped in (wall-thud's picks replace wall-thud-1 and -2 in order). */
const SHEETS = Object.fromEntries([
  ...Object.entries(BATCH1).map(([sheet, def]) => [
    sheet,
    {
      ...def,
      sprites: Object.fromEntries(
        Object.entries(def.sprites).map(([id, r]) => {
          const m = /^(.*)-(\d)$/.exec(id);
          const base = PICKS[id] !== undefined ? id : m && Array.isArray(PICKS[m[1]]) ? m[1] : null;
          const seed = base === id ? PICKS[id] : base ? PICKS[base][Number(m[2]) - 1] : null;
          return [id, base && seed ? saRecipe(base, seed, r) : r];
        }),
      ),
    },
  ]),
  // batch 2 (wiz-war-nzy.6)
  ...(BATCH2 ? Object.entries(SHEETS2) : []),
  // the big die's roll (wiz-war-bw5m): its own sheet, recordings, so the approved ones stay as they are while it is in review
  ['sfx-dice', { bus: 'sfx', channels: 1, sprites: { 'die-tumble': DICE[DICE_PICK] } }],
]);
const fsFile = (id) => join(RAW, 'freesound', `${id}.mp3`);
const saFile = (id, seed) => join(RAW, 'stable-audio', id, `${seed}.flac`);

function mix(id, r, dir = join(RAW, 'mix')) {
  const inputs = [];
  const chains = r.layers.map((l, i) => {
    let c;
    if (l.k || l.sa || l.fs) {
      inputs.push('-i', l.k ? kenneyFile(l.k) : l.fs ? fsFile(l.fs) : saFile(l.sa, l.seed));
      c = `[${inputs.length / 2 - 1}:a]${l.trim ? `atrim=start=${l.trim[0]}:duration=${l.trim[1]},asetpts=PTS-STARTPTS,` : ''}${STEREO}`;
    } else c = `${l.s},${STEREO}`;
    if (l.filter) c += `,${l.filter}`;
    c += `,volume=${l.gain ?? 1}`;
    if (l.delay) c += `,adelay=${l.delay * 1000}|${l.delay * 1000}`;
    return `${c}[l${i}]`;
  });
  const n = r.layers.length;
  const graph = [...chains, n > 1 ? `${r.layers.map((_, i) => `[l${i}]`).join('')}amix=inputs=${n}:normalize=0:duration=longest[out]` : '[l0]anull[out]'].join(';');
  const file = join(dir, `${id}.wav`);
  ff([...inputs, '-filter_complex', graph, '-map', '[out]', '-c:a', r.xfade ? 'pcm_s16le' : 'pcm_f32le', file]);
  if (r.xfade) loopPoint(file, r.xfade);
}

/** Makes a seamless loop: the last `xfade` seconds are crossfaded (equal power) into the start and cut off. */
function loopPoint(file, xfade) {
  const { channels, samples } = readWav(file);
  const frames = samples.length / channels;
  const x = Math.round(xfade * SR);
  const len = frames - x;
  const out = new Int16Array(len * channels);
  for (let i = 0; i < len; i++)
    for (let c = 0; c < channels; c++) {
      const a = samples[i * channels + c];
      if (i >= x) out[i * channels + c] = a;
      else {
        const t = i / x;
        const b = samples[(len + i) * channels + c];
        out[i * channels + c] = Math.max(-32768, Math.min(32767, Math.round(a * Math.sin((t * Math.PI) / 2) + b * Math.cos((t * Math.PI) / 2))));
      }
    }
  writeWav(file, channels, out);
}

function makeRaw() {
  mkdirSync(join(RAW, 'mix'), { recursive: true });
  // the shared room: a short, dark, decorrelated stereo noise tail (deterministic: aevalsrc's random is seeded)
  ff([
    '-f',
    'lavfi',
    '-i',
    `aevalsrc=exprs='exp(-t*11)*(random(0)*2-1)|exp(-t*11)*(random(1)*2-1)':s=${SR}:d=0.6`,
    '-af',
    'lowpass=f=5000,highpass=f=150',
    '-c:a',
    'pcm_f32le',
    join(RAW, 'ir-room.wav'),
  ]);
  for (const sheet of Object.values(SHEETS)) for (const [id, r] of Object.entries(sheet.sprites)) mix(id, r);
  console.log(`mixed ${Object.values(SHEETS).reduce((n, s) => n + Object.keys(s.sprites).length, 0)} sprites into ${join(RAW, 'mix')}`);
}

// --- build: master, pack, encode -------------------------------------------------------------------------------
/** reads a 16-bit PCM wav: { channels, samples (Int16Array, interleaved) } */
function readWav(file) {
  const b = readFileSync(file);
  let p = 12;
  let channels = 0;
  while (p < b.length) {
    const tag = b.toString('ascii', p, p + 4);
    const size = b.readUInt32LE(p + 4);
    if (tag === 'fmt ') channels = b.readUInt16LE(p + 10);
    if (tag === 'data') return { channels, samples: new Int16Array(b.buffer.slice(b.byteOffset + p + 8, b.byteOffset + p + 8 + size)) };
    p += 8 + size + (size & 1);
  }
  throw new Error(`${file}: no data chunk`);
}

function writeWav(file, channels, samples) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + samples.byteLength, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(samples.byteLength, 40);
  writeFileSync(file, Buffer.concat([h, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)]));
}

const duration = (file) => {
  const w = readWav(file);
  return w.samples.length / w.channels / SR;
};

/** Integrated loudness (LUFS); very short sounds (under the 400 ms gating block) use their RMS level instead. */
function loudness(file) {
  const log = ff(['-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const I = Number(/I:\s+(-?[\d.]+) LUFS/.exec(log.slice(log.lastIndexOf('Summary')))?.[1]);
  if (duration(file) >= 0.5 && Number.isFinite(I) && I > -69) return I;
  const st = ff(['-i', file, '-af', 'astats=measure_perchannel=none', '-f', 'null', '-']);
  return Number(/RMS level dB:\s+(-?[\d.]+)/.exec(st.slice(st.lastIndexOf('Overall')))?.[1]);
}

function master(id, r, channels, mixDir = join(RAW, 'mix')) {
  const src = join(mixDir, `${id}.wav`);
  const a = join(TMP, `${id}.a.wav`);
  const b = join(TMP, `${id}.b.wav`);
  const out = join(TMP, `${id}.wav`);
  const trim = r.loop ? 'anull' : `silenceremove=start_periods=1:start_threshold=-55dB,areverse,silenceremove=start_periods=1:start_threshold=${r.tail ?? -62}dB,areverse`;
  ff(['-i', src, '-af', `${trim},${STEREO}`, '-c:a', 'pcm_s16le', a]);
  const d = duration(a);
  const fin = r.fadeIn ?? 0.004;
  const fout = Math.min(r.fadeOut ?? 0.04, d / 3);
  // a crossfaded loop is seamless as it is
  const fades = r.xfade ? 'anull' : `afade=t=in:d=${fin},afade=t=out:st=${(d - fout).toFixed(4)}:d=${fout.toFixed(4)}`;
  // the shared room: dry plus a little of the convolved signal, with room for its tail
  const rev = r.rev ?? 0.12;
  const down = channels === 1 ? ',pan=mono|c0=0.5*c0+0.5*c1' : '';
  const graph =
    rev > 0
      ? `[0:a]${fades},apad=pad_dur=0.5,asplit[d][w];[w][1:a]afir=gtype=peak[r];[d][r]amix=inputs=2:weights=1 ${rev}:normalize=0,areverse,silenceremove=start_periods=1:start_threshold=-62dB,areverse${down}[out]`
      : `[0:a]${fades}${down}[out]`;
  ff(['-i', a, '-i', join(RAW, 'ir-room.wav'), '-filter_complex', graph, '-map', '[out]', '-c:a', 'pcm_f32le', b]);
  const gain = (r.lufs ?? -16) - loudness(b);
  ff(['-i', b, '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=${TRUE_PEAK}:level=false:attack=1:release=40:latency=true`, '-ar', String(SR), '-c:a', 'pcm_s16le', out]);
  rmSync(a);
  rmSync(b);
  return out;
}

function build() {
  // always mix from the current recipes and picks (a stale mix from an earlier `raw` once kept a dropped pick)
  makeRaw();
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  const soundsPath = join(root, 'data/audio/sounds.json');
  const sounds = JSON.parse(readFileSync(soundsPath, 'utf8'));
  for (const [sheet, def] of Object.entries(SHEETS)) {
    const ch = def.channels;
    const parts = [];
    const sprites = {};
    const loops = [];
    let at = Math.round(0.05 * SR);
    for (const [id, r] of Object.entries(def.sprites)) {
      const w = readWav(master(id, r, ch));
      const frames = w.samples.length / ch;
      sprites[id] = [Number((at / SR).toFixed(4)), Number((frames / SR).toFixed(4))];
      if (r.loop) loops.push(id);
      parts.push({ at, w });
      at += frames + Math.round(GAP * SR);
    }
    const all = new Int16Array(at * ch);
    for (const p of parts) all.set(p.w.samples, p.at * ch);
    const wav = join(TMP, `${sheet}.wav`);
    writeWav(wav, ch, all);
    const exact = ['-fflags', '+bitexact', '-flags:a', '+bitexact', '-map_metadata', '-1'];
    ff(['-i', wav, '-c:a', 'libopus', '-b:a', BITRATE[ch].opus, '-application', 'audio', ...exact, join(OUT, `${sheet}.webm`)]);
    ff(['-i', wav, '-c:a', 'aac', '-b:a', BITRATE[ch].aac, ...exact, '-movflags', '+faststart', join(OUT, `${sheet}.m4a`)]);
    writeFileSync(join(OUT, `${sheet}.json`), `${JSON.stringify({ sprites, ...(loops.length ? { loops } : {}) }, null, 2)}\n`);
    const packs = [...new Set(Object.values(def.sprites).flatMap((r) => r.layers.filter((l) => l.k).map((l) => l.k.split('/')[0])))];
    const synth = Object.values(def.sprites).some((r) => r.layers.some((l) => l.s));
    const from = [...packs.map((p) => `Kenney ${p} (${KENNEY[p]})`), ...(synth ? ['procedural (tools/audio/sfx-batch1.mjs)'] : [])];
    const sa = Object.entries(def.sprites).filter(([, r]) => r.sa);
    const generated = sa.length
      ? `; ${SA_LICENCE}: ${sa.map(([id, r]) => `${id} (seed ${r.layers[0].seed})`).join(', ')}; ${SA_SETTINGS.steps} steps, cfg ${SA_SETTINGS.cfg}, ${SA_SETTINGS.sampler}/${SA_SETTINGS.scheduler}, prompts in tools/audio/sfx-sa.mjs`
      : '';
    const recorded = [...new Set(Object.values(def.sprites).flatMap(sourcesOf))];
    if (recorded.length) from.push(`Freesound recordings: ${recorded.map(credit).join(', ')}`);
    sounds.sheets[sheet] = {
      bus: def.bus,
      licence: `${from.length ? `CC0 1.0: ${from.join('; ')}` : ''}${from.length ? generated : generated.slice(2)}`,
      ...(sa.length ? { source: SA_LICENCE } : {}),
      files: { webm: `assets/audio/${sheet}.webm`, m4a: `assets/audio/${sheet}.m4a` },
      offsets: `assets/audio/${sheet}.json`,
    };
    console.log(
      `${sheet}: ${Object.keys(sprites).length} sprites, ${(at / SR).toFixed(1)} s, ${(statSync(join(OUT, `${sheet}.webm`)).size / 1024).toFixed(0)} KB opus, ${(statSync(join(OUT, `${sheet}.m4a`)).size / 1024).toFixed(0)} KB aac`,
    );
  }
  writeFileSync(soundsPath, `${JSON.stringify(sounds, null, 2)}\n`);
}

// --- review: a listening page on the share ---------------------------------------------------------------------
function review() {
  mkdirSync(REVIEW, { recursive: true });
  const rows = [];
  for (const [sheet, def] of Object.entries(SHEETS)) {
    rows.push(`<h2>${sheet} <small>(${def.channels === 1 ? 'mono, positional' : 'stereo'})</small></h2><table>`);
    for (const [id, r] of Object.entries(def.sprites)) {
      const wav = join(TMP, `${id}.wav`);
      if (!existsSync(wav)) throw new Error(`${wav} missing: run build first`);
      ff(['-i', wav, '-c:a', 'aac', '-b:a', '128k', '-map_metadata', '-1', join(REVIEW, `${id}.m4a`)]);
      const src = r.layers.map((l) => (l.k ? `Kenney ${l.k}` : l.sa ? `${SA_MODEL} seed ${l.seed}` : 'procedural')).join(' + ');
      rows.push(
        `<tr><td><b>${id}</b></td><td><audio controls preload="none" src="${id}.m4a"></audio></td><td>${src}${r.loop ? ' (loop)' : ''}</td><td>${r.lufs ?? -16} LUFS, reverb ${r.rev ?? 0.12}</td></tr>`,
      );
    }
    rows.push('</table>');
  }
  for (const sheet of Object.keys(SHEETS)) for (const ext of ['webm', 'm4a', 'json']) copyFileSync(join(OUT, `${sheet}.${ext}`), join(REVIEW, `${sheet}.${ext}`));
  writeFileSync(
    join(REVIEW, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Wiz-War sound effects, batch 1</title>
<style>body{font:14px system-ui;background:#1b1410;color:#eadbc0;margin:2em}td{padding:4px 10px}small{color:#a08f74}h2{margin-top:1.5em}</style>
<h1>Wiz-War sound effects, batch 1 (wiz-war-nzy.2)</h1>
<p>Each sound as mastered (trimmed, room reverb, loudness-normalised); the packed sheets (.webm/.m4a + offsets .json) are alongside.
All CC0: Kenney packs (kenney.nl) and procedural sources from tools/audio/sfx-batch1.mjs. Also in the game: <code>?ui=gallery</code> → Sounds, and the Library.</p>
${rows.join('\n')}`,
  );
  console.log(`review page: ${join(REVIEW, 'index.html')}`);
}

// --- sa-review: every Stable Audio candidate beside the batch-1 version ------------------------------------------
function saReview() {
  const OUTD = join(SHARE, 'review/audio/batch1-sa');
  const mixDir = join(TMP, 'sa-mix');
  mkdirSync(mixDir, { recursive: true });
  mkdirSync(OUTD, { recursive: true });
  const scoresFile = join(RAW, 'stable-audio/scores.json');
  const scores = existsSync(scoresFile) ? JSON.parse(readFileSync(scoresFile, 'utf8')) : {};
  const find = (id) =>
    Object.entries(BATCH1)
      .map(([, d]) => [d, d.sprites[id] ?? d.sprites[`${id}-1`]])
      .find(([, r]) => r) ?? [];
  const rows = [];
  for (const [id, s] of Object.entries(SA)) {
    const [def, base] = find(id);
    if (!base) continue;
    const oldId = def.sprites[id] ? id : `${id}-1`;
    mix(`old-${oldId}`, base, mixDir);
    const enc = (name, wav) => ff(['-i', wav, '-c:a', 'aac', '-b:a', '128k', '-map_metadata', '-1', join(OUTD, `${name}.m4a`)]);
    enc(`old-${oldId}`, master(`old-${oldId}`, base, def.channels, mixDir));
    const picked = [PICKS[id]].flat();
    const cells = [`<td><b>batch 1</b><br><audio controls preload="none" src="old-${oldId}.m4a"></audio></td>`];
    for (const seed of SA_SEEDS) {
      if (!existsSync(saFile(id, seed))) continue;
      const r = saRecipe(id, seed, base);
      mix(`${id}-${seed}`, r, mixDir);
      enc(`${id}-${seed}`, master(`${id}-${seed}`, r, def.channels, mixDir));
      const sc = scores[id]?.find((x) => x.seed === seed);
      const note = sc ? `score ${sc.score}${sc.why.length ? `: ${sc.why.join(', ')}` : ''}` : '';
      cells.push(
        `<td class="${picked.includes(seed) ? 'pick' : ''}"><b>seed ${seed}</b>${picked.includes(seed) ? ' ★ default' : ''}<br><audio controls preload="none" src="${id}-${seed}.m4a"></audio><br><small>${note}</small></td>`,
      );
    }
    rows.push(`<tr><th>${id}${s.loop ? '<br><small>loop (plays repeated in game)</small>' : ''}<br><small>${s.prompt}</small></th>${cells.join('')}</tr>`);
  }
  writeFileSync(
    join(OUTD, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Wiz-War sound effects: Stable Audio candidates</title>
<style>body{font:14px system-ui;background:#1b1410;color:#eadbc0;margin:2em}td,th{padding:6px 10px;vertical-align:top;text-align:start}th{max-width:22em;font-weight:normal}th small,small{color:#a08f74}.pick{background:#2c2216;outline:1px solid #b08a3e}</style>
<h1>Stable Audio candidates vs batch 1 (wiz-war-nzy.2)</h1>
<p>${SA_MODEL}, ${SA_SETTINGS.steps} steps, cfg ${SA_SETTINGS.cfg}, ${SA_SETTINGS.sampler}/${SA_SETTINGS.scheduler}; all mastered the same way as the game's sheets.
★ marks the default pick (objective checks: onset, envelope, clipping; tools/audio/sa-pick.mjs). To choose another, edit PICKS in tools/audio/sfx-sa.mjs
(a seed, or delete the entry to keep batch 1) and run <code>node tools/audio-process.mjs</code>.</p>
<table>${rows.join('\n')}</table>`,
  );
  console.log(`review page: ${join(OUTD, 'index.html')}`);
}

// --- natural-review: the natural pass (wiz-war-nzy.8) beside the picks it replaces -------------------------------
function naturalReview() {
  const OUTD = join(SHARE, 'review/audio/natural');
  const mixDir = join(TMP, 'natural-mix');
  mkdirSync(mixDir, { recursive: true });
  mkdirSync(OUTD, { recursive: true });
  const scoresFile = join(RAW, 'stable-audio/scores-natural.json');
  const scores = existsSync(scoresFile) ? JSON.parse(readFileSync(scoresFile, 'utf8')) : {};
  const enc = (name, wav) => ff(['-i', wav, '-c:a', 'aac', '-b:a', '128k', '-map_metadata', '-1', join(OUTD, `${name}.m4a`)]);
  const rows = [];
  for (const [id, n] of Object.entries(NATURAL)) {
    const [def, base] =
      Object.values(BATCH1)
        .map((d) => [d, d.sprites[id]])
        .find(([, r]) => r) ?? [];
    if (!base) continue;
    const before = BEFORE_NATURAL[id];
    const old = before ? saRecipe(id, before, base) : base;
    mix(`before-${id}`, old, mixDir);
    enc(`before-${id}`, master(`before-${id}`, old, def.channels, mixDir));
    const cells = [`<td><b>before</b> (${before ? `Stable Audio seed ${before}` : 'batch 1'})<br><audio controls preload="none" src="before-${id}.m4a"></audio></td>`];
    for (const seed of NATURAL_SEEDS) {
      if (!existsSync(saFile(id, seed))) continue;
      const r = saRecipe(id, seed, base);
      mix(`${id}-${seed}`, r, mixDir);
      enc(`${id}-${seed}`, master(`${id}-${seed}`, r, def.channels, mixDir));
      const sc = scores[id]?.find((x) => x.seed === seed);
      const picked = PICKS[id] === seed;
      cells.push(
        `<td class="${picked ? 'pick' : ''}"><b>seed ${seed}</b>${picked ? ' ★ default' : ''}<br><audio controls preload="none" src="${id}-${seed}.m4a"></audio><br><small>${sc ? `score ${sc.score}${sc.why.length ? `: ${sc.why.join(', ')}` : ''}` : ''}</small></td>`,
      );
    }
    rows.push(`<tr><th>${id}${n.loop ? '<br><small>loop (plays repeated in game)</small>' : ''}<br><small>${n.prompt}</small></th>${cells.join('')}</tr>`);
  }
  const neg = promptFor('fire-whoosh', NATURAL_SEEDS[0]).negative;
  writeFileSync(
    join(OUTD, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Wiz-War sound effects: natural pass</title>
<style>body{font:14px system-ui;background:#1b1410;color:#eadbc0;margin:2em}td,th{padding:6px 10px;vertical-align:top;text-align:start}th{max-width:24em;font-weight:normal}th small,small{color:#a08f74}.pick{background:#2c2216;outline:1px solid #b08a3e}</style>
<h1>Fireball, water and lightning: natural pass (wiz-war-nzy.8)</h1>
<p>${SA_MODEL} prompted as recorded foley and field recordings; negative prompt: <i>${neg}</i>. ${SA_SETTINGS.steps} steps, cfg ${SA_SETTINGS.cfg}.
"before" is the sound in the game until now. ★ marks the new default (objective checks, tools/audio/sa-pick.mjs natural); to choose another seed (or put
"before" back) edit PICKS in tools/audio/sfx-sa.mjs and run <code>node tools/audio-process.mjs build</code>. All mastered the same way as the game's sheets.</p>
<table>${rows.join('\n')}</table>`,
  );
  console.log(`review page: ${join(OUTD, 'index.html')}`);
}

// --- batch2-review: every batch-2 sound (wiz-war-nzy.6), Stable Audio candidates side by side --------------------
function batch2Review() {
  const OUTD = join(SHARE, 'review/audio/batch2');
  const mixDir = join(TMP, 'batch2-mix');
  mkdirSync(mixDir, { recursive: true });
  mkdirSync(OUTD, { recursive: true });
  const scoresFile = join(RAW, 'stable-audio/scores-batch2.json');
  const scores = existsSync(scoresFile) ? JSON.parse(readFileSync(scoresFile, 'utf8')) : {};
  const enc = (name, wav) => ff(['-i', wav, '-c:a', 'aac', '-b:a', '128k', '-map_metadata', '-1', join(OUTD, `${name}.m4a`)]);
  const out = [];
  for (const [sheet, def] of Object.entries(SHEETS2)) {
    out.push(`<h2>${sheet} <small>(${def.bus} bus, ${def.channels === 1 ? 'mono, positional' : 'stereo'})</small></h2><table>`);
    for (const [id, r] of Object.entries(def.sprites)) {
      const cells = [];
      if (SA2[id]) {
        for (const seed of SEEDS2) {
          if (!existsSync(saFile(id, seed))) continue;
          const rr = saSprite(id, seed, r.lufs);
          const name = `${id}-${seed}`;
          mix(name, rr, mixDir);
          enc(name, master(name, rr, def.channels, mixDir));
          const sc = scores[id]?.find((x) => x.seed === seed);
          const picked = (PICKS2[id] ?? SEEDS2[0]) === seed;
          cells.push(
            `<td class="${picked ? 'pick' : ''}"><b>seed ${seed}</b>${picked ? ' ★ default' : ''}<br><audio controls ${rr.loop ? 'loop ' : ''}preload="none" src="${name}.m4a"></audio><br><small>${sc ? `score ${sc.score}${sc.why.length ? `: ${sc.why.join(', ')}` : ''}` : ''}</small></td>`,
          );
        }
      } else {
        mix(id, r, mixDir);
        enc(id, master(id, r, def.channels, mixDir));
        cells.push(`<td class="pick"><b>Kenney CC0</b><br><audio controls preload="none" src="${id}.m4a"></audio><br><small>${r.layers.map((l) => l.k).join(' + ')}</small></td>`);
      }
      out.push(`<tr><th>${id}${r.loop ? '<br><small>loop</small>' : ''}${SA2[id] ? `<br><small>${SA2[id].prompt}</small>` : ''}</th>${cells.join('')}</tr>`);
    }
    out.push('</table>');
  }
  writeFileSync(
    join(OUTD, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Wiz-War sound effects, batch 2</title>
<style>body{font:14px system-ui;background:#1b1410;color:#eadbc0;margin:2em}td,th{padding:6px 10px;vertical-align:top;text-align:start}th{max-width:24em;font-weight:normal}th small,small{color:#a08f74}.pick{background:#2c2216;outline:1px solid #b08a3e}h2{margin-top:1.5em}</style>
<h1>Sound effects batch 2 (wiz-war-nzy.6)</h1>
<p>Shields, counters, traps, treasure, items, walls, doors, portals, transform, teleport, swap, the punch, the energy boost, the other spell effects, and the
lasting effects' loops (ambience bus). ${SA_MODEL} prompted as recorded foley (three seeds each; ★ = default from the objective checks) and Kenney CC0 for
the mundane sounds; all mastered as in the game. To choose another seed, edit <code>tools/audio/sfx-batch2-picks.json</code> and run
<code>node tools/audio-process.mjs build</code>. In the game: the Library's Sounds section and its spell-effect panels.</p>
${out.join('\n')}`,
  );
  console.log(`review page: ${join(OUTD, 'index.html')}`);
}

// --- the big die's roll from recordings (wiz-war-bw5m) -----------------------------------------------------------
function fetchFreesound() {
  mkdirSync(join(RAW, 'freesound'), { recursive: true });
  for (const [id, f] of Object.entries(FREESOUND)) {
    if (existsSync(fsFile(id))) continue;
    execFileSync('curl', ['-sSfL', '-o', fsFile(id), `https://cdn.freesound.org/previews/${f.preview}`]);
    console.log(`freesound ${id}: ${f.title} by ${f.author}`);
  }
}

function diceReview() {
  const OUTD = join(SHARE, 'review/audio/dice');
  const mixDir = join(TMP, 'dice-mix');
  mkdirSync(mixDir, { recursive: true });
  mkdirSync(OUTD, { recursive: true });
  const enc = (name, wav) => ff(['-i', wav, '-c:a', 'aac', '-b:a', '128k', '-map_metadata', '-1', join(OUTD, `${name}.m4a`)]);
  const rows = [];
  for (const [id, r] of Object.entries(DICE)) {
    mix(id, r, mixDir);
    enc(id, master(id, r, 1, mixDir));
    for (const src of sourcesOf(r)) if (!existsSync(join(OUTD, `src-${src}.mp3`))) copyFileSync(fsFile(src), join(OUTD, `src-${src}.mp3`));
    const srcs = sourcesOf(r)
      .map((s) => {
        const f = FREESOUND[s];
        return `<a href="${freesoundUrl(s)}">${f.title}</a> by ${f.author}, <a href="${f.licence.url}">${f.licence.name}</a> <audio controls preload="none" src="src-${s}.mp3"></audio>`;
      })
      .join('<br>');
    rows.push(
      `<tr class="${id === DICE_PICK ? 'pick' : ''}"><th>${id}${id === DICE_PICK ? ' ★ in the game now' : ''}<br><small>${r.note}; table hit at about ${r.hit} s</small></th><td><audio controls preload="none" src="${id}.m4a"></audio></td><td><small>${srcs}</small></td></tr>`,
    );
  }
  writeFileSync(
    join(OUTD, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Wiz-War die roll sound (recordings)</title>
<style>body{font:14px system-ui;background:#1b1410;color:#eadbc0;margin:2em}a{color:#d9b26a}td,th{padding:6px 10px;vertical-align:top;text-align:start}th{max-width:24em;font-weight:normal}small{color:#a08f74}.pick{background:#2c2216;outline:1px solid #b08a3e}</style>
<h1>The big die's roll sound (wiz-war-bw5m)</h1>
<p>Dice shaken in a hand or cup, then thrown onto a wooden table: real recordings from Freesound, all CC0 (credited anyway in About &amp; Credits).
Each is trimmed to about 1 s of shake and the throw, mastered as in the game (light room, -14 LUFS, mono). The middle column is the game's version;
the right column has the untrimmed source (Freesound's high-quality preview). The die animation tumbles for 0.8 s from the roll, so the table hit
lands a little after the tumble starts. To choose one, set <code>tools/audio/sfx-dice-pick.json</code> and run <code>node tools/audio-process.mjs build</code>.</p>
<table>${rows.join('\n')}</table>`,
  );
  console.log(`review page: ${join(OUTD, 'index.html')}`);
}

const step = process.argv[2];
mkdirSync(TMP, { recursive: true });
if (step === 'fetch') fetchKenney();
else if (step === 'raw') makeRaw();
else if (step === 'build') build();
else if (step === 'review') review();
else if (step === 'sa-review') saReview();
else if (step === 'natural-review') naturalReview();
else if (step === 'batch2-review') batch2Review();
else if (step === 'fetch-freesound') fetchFreesound();
else if (step === 'dice-review') diceReview();
else {
  build();
  review();
}
