// Music pipeline (wiz-war-nzy.3, docs/architecture/audio.md): MusicGen candidates (tools/audio/music-batch.mjs) to
// seamless, loudness-normalised loops and stingers in assets/audio.
//
//   node tools/audio/music-process.mjs pick     score every candidate (loop seam, clipping) and write default picks
//                                               to tools/audio/music-picks.json (keeps hand edits: "auto": false)
//   node tools/audio/music-process.mjs build    master the picks, encode Opus .webm (96 kbps) + AAC .m4a (128 kbps)
//                                               into assets/audio/music-<id>.*, and write data/audio/sounds.json
//   node tools/audio/music-process.mjs review   every candidate on the share: review/audio/music/index.html
//   node tools/audio/music-process.mjs          all three
//
// Loops: the tempo is estimated from the onset envelope (the prompt's bpm when it agrees), the loop length is a whole
// number of bars, the start is the beat-aligned point whose bar best matches the bar one loop later, and the last
// beat is crossfaded (equal power) into the start. A gameplay pair's tension layer uses its base's length so the two
// stay in sync. Loudness -18 LUFS, true peak about -1 dBTP. Then `npm run art:manifest` and `node tools/check-audio.mjs`.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SHARE_ART } from '../artpc.mjs';
import { LICENCE, MODEL, rawFile, SEEDS, SETTINGS, TRACKS } from './music-batch.mjs';

const require = createRequire(import.meta.url);
const FF = require('ffmpeg-static');
const root = new URL('../..', import.meta.url).pathname;
const OUT = join(root, 'assets/audio');
const REVIEW = join(SHARE_ART, 'review/audio/music');
const TMP = join(tmpdir(), 'wizwar-music');
const PICKS_FILE = join(root, 'tools/audio/music-picks.json');
const SR = 48000;
const LUFS = -18;
const LIMIT = 0.84; // about -1.5 dBFS sample peak, so the true peak stays near -1 dBTP after encoding
const BITRATE = { opus: '96k', aac: '128k' };

const ff = (args) => {
  const r = spawnSync(FF, ['-hide_banner', '-nostdin', '-y', ...args], { encoding: 'utf8', maxBuffer: 256 << 20 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${args.join(' ')}\n${r.stderr.slice(-2000)}`);
  return r.stderr;
};

/** decodes to 48 kHz stereo float32 planar-free interleaved */
function decode(file) {
  const r = spawnSync(FF, ['-hide_banner', '-nostdin', '-i', file, '-ac', '2', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`decode ${file}: ${r.stderr}`);
  return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.byteLength));
}

function writeF32(file, x) {
  const raw = `${file}.f32`;
  writeFileSync(raw, Buffer.from(x.buffer, x.byteOffset, x.byteLength));
  ff(['-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', raw, '-c:a', 'pcm_f32le', file]);
  rmSync(raw);
}

// --- analysis ----------------------------------------------------------------------------------------------------
const HOP = 512;
/** onset strength per hop: positive change in log energy */
function onsets(x) {
  const n = Math.floor(x.length / 2 / HOP);
  const e = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i * HOP * 2; j < (i + 1) * HOP * 2; j++) s += x[j] * x[j];
    e[i] = Math.log(1e-9 + s);
  }
  const o = new Float32Array(n);
  for (let i = 1; i < n; i++) o[i] = Math.max(0, e[i] - e[i - 1]);
  return o;
}

/** beat period in seconds: the autocorrelation peak of the onset envelope in 70..150 bpm, nudged to the prompt's bpm */
function tempo(x, bpm) {
  const o = onsets(x);
  const hopS = HOP / SR;
  let best = { score: -Infinity, bpm: bpm ?? 100 };
  for (let b = 70; b <= 150; b += 0.5) {
    const lag = 60 / b / hopS;
    let s = 0;
    for (let i = Math.ceil(lag); i < o.length; i++) s += o[i] * (o[i - Math.floor(lag)] * (1 - (lag % 1)) + o[i - Math.ceil(lag)] * (lag % 1));
    s /= o.length - lag;
    // prefer the prompt's tempo (and its half/double) a little
    if (bpm && [bpm, bpm / 2, bpm * 2].some((p) => Math.abs(p - b) < 3)) s *= 1.15;
    if (s > best.score) best = { score: s, bpm: b };
  }
  // phase: the hop offset whose beat grid collects the most onset energy
  const lag = 60 / best.bpm / hopS;
  let phase = 0;
  let pBest = -1;
  for (let p = 0; p < lag; p++) {
    let s = 0;
    for (let t = p; t < o.length; t += lag) s += o[Math.round(t)] ?? 0;
    if (s > pBest) [pBest, phase] = [s, p];
  }
  return { bpm: best.bpm, beat: 60 / best.bpm, phase: phase * hopS };
}

/** how alike two stretches are (0 = identical): spectral-ish distance from short-frame energies in two bands */
function distance(x, a, b, len) {
  const F = 1024;
  let d = 0;
  let n = 0;
  for (let f = 0; f + F <= len; f += F) {
    let ea = 0,
      eb = 0,
      ha = 0,
      hb = 0;
    for (let i = 0; i < F; i++) {
      const ia = (a + f + i) * 2,
        ib = (b + f + i) * 2;
      const va = x[ia] + x[ia + 1],
        vb = x[ib] + x[ib + 1];
      ea += va * va;
      eb += vb * vb;
      if (i) {
        const da = va - (x[ia - 2] + x[ia - 1]),
          db = vb - (x[ib - 2] + x[ib - 1]);
        ha += da * da;
        hb += db * db;
      }
    }
    d += Math.abs(Math.log(1e-9 + ea) - Math.log(1e-9 + eb)) + Math.abs(Math.log(1e-9 + ha) - Math.log(1e-9 + hb));
    n++;
  }
  return d / Math.max(1, n);
}

/** a beat-aligned loop: { start, length, xfade } in seconds, with its seam distance */
function findLoop(x, t, fixedLength) {
  const dur = x.length / 2 / SR;
  const bar = 4 * t.beat;
  const xfade = t.beat;
  const minStart = 0.5;
  const lengths = fixedLength ? [fixedLength] : [];
  if (!fixedLength) for (let bars = Math.floor((dur - minStart - bar - 0.2) / bar); bars >= 2 && lengths.length < 3; bars--) lengths.push(bars * bar);
  let best = null;
  for (const length of lengths)
    for (let s = t.phase; s + length + xfade < dur - 0.1; s += t.beat) {
      if (s < minStart) continue;
      // compare a bar after each point (less near the end, for a tension layer held to its base's length)
      const win = Math.min(bar, dur - 0.1 - s - length);
      const a = Math.round(s * SR);
      const d = distance(x, a, a + Math.round(length * SR), Math.round(win * SR));
      // longer loops repeat less: a small bonus for length
      const score = d - 0.02 * (length / bar);
      if (!best || score < best.score) best = { start: s, length, xfade, seam: Number(d.toFixed(3)), score };
    }
  if (!best) throw new Error('no loop fits');
  return best;
}

function cutLoop(x, l) {
  const a = Math.round(l.start * SR);
  const n = Math.round(l.length * SR);
  const xf = Math.round(l.xfade * SR);
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 2; c++) {
      const v = x[(a + i) * 2 + c];
      if (i >= xf) out[i * 2 + c] = v;
      else {
        const k = i / xf;
        out[i * 2 + c] = v * Math.sin((k * Math.PI) / 2) + x[(a + n + i) * 2 + c] * Math.cos((k * Math.PI) / 2);
      }
    }
  return out;
}

const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const clipped = (x) => x.reduce((n, v) => n + (Math.abs(v) > 0.999 ? 1 : 0), 0);

function loudness(file) {
  const log = ff(['-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const s = log.slice(log.lastIndexOf('Summary'));
  return { I: Number(/I:\s+(-?[\d.]+) LUFS/.exec(s)[1]), TP: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(s)?.[1]) };
}

/** -18 LUFS and a gentle limiter; a stinger is trimmed and faded out */
function master(id, x, kind) {
  mkdirSync(TMP, { recursive: true });
  const a = join(TMP, `${id}.in.wav`);
  const out = join(TMP, `${id}.wav`);
  writeF32(a, x);
  const pre =
    kind === 'stinger' ? 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,afade=t=in:d=0.8,areverse,afade=t=in:d=0.005,' : '';
  const b = join(TMP, `${id}.pre.wav`);
  ff(['-i', a, '-af', `${pre}anull`, '-c:a', 'pcm_f32le', b]);
  const gain = LUFS - loudness(b).I;
  ff(['-i', b, '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=${LIMIT}:level=false:attack=5:release=80`, '-c:a', 'pcm_s16le', out]);
  rmSync(a);
  rmSync(b);
  return out;
}

function encode(wav, base) {
  const exact = ['-fflags', '+bitexact', '-flags:a', '+bitexact', '-map_metadata', '-1'];
  ff(['-i', wav, '-c:a', 'libopus', '-b:a', BITRATE.opus, ...exact, `${base}.webm`]);
  ff(['-i', wav, '-c:a', 'aac', '-b:a', BITRATE.aac, ...exact, '-movflags', '+faststart', `${base}.m4a`]);
}

// --- candidates ----------------------------------------------------------------------------------------------------
const cache = new Map();
function candidate(id, seed, fixedLength) {
  const key = `${id}-${seed}-${fixedLength ?? ''}`;
  if (cache.has(key)) return cache.get(key);
  const t = TRACKS[id];
  const x = decode(rawFile(id, seed));
  const c = { id, seed, rawPeak: Number(peak(x).toFixed(3)), clipped: clipped(x) };
  if (t.kind === 'loop') {
    const tp = tempo(x, t.bpm);
    const l = findLoop(x, tp, fixedLength);
    Object.assign(c, { bpm: tp.bpm, loop: { start: Number(l.start.toFixed(4)), length: Number(l.length.toFixed(4)), xfade: Number(l.xfade.toFixed(4)) }, seam: l.seam });
    c.audio = cutLoop(x, l);
  } else c.audio = x;
  cache.set(key, c);
  return c;
}

const readPicks = () => (existsSync(PICKS_FILE) ? JSON.parse(readFileSync(PICKS_FILE, 'utf8')) : {});

function pick() {
  const picks = readPicks();
  for (const [id, t] of Object.entries(TRACKS)) {
    if (t.base) continue; // follows its base's seed
    if (picks[id]?.auto === false) continue;
    const scored = SEEDS.filter((s) => existsSync(rawFile(id, s))).map((s) => {
      const c = candidate(id, s);
      return { seed: s, score: (c.seam ?? 0) + c.clipped / 1000 };
    });
    if (!scored.length) continue;
    scored.sort((a, b) => a.score - b.score);
    picks[id] = { seed: scored[0].seed, auto: true };
  }
  writeFileSync(PICKS_FILE, `${JSON.stringify(picks, null, 2)}\n`);
  console.log(
    `picks: ${Object.entries(picks)
      .map(([k, v]) => `${k}=${v.seed}`)
      .join(', ')}`,
  );
}

/** the seed for a track: its own pick, or its base's for a tension layer (matching pairs) */
const seedFor = (picks, id) => picks[TRACKS[id].base ?? id]?.seed ?? picks[id]?.seed;

function build() {
  const picks = readPicks();
  const soundsPath = join(root, 'data/audio/sounds.json');
  const sounds = JSON.parse(readFileSync(soundsPath, 'utf8'));
  sounds.music = {};
  for (const [id, t] of Object.entries(TRACKS)) {
    const seed = seedFor(picks, id);
    if (!seed || !existsSync(rawFile(id, seed))) continue;
    const length = t.base ? candidate(t.base, seedFor(picks, t.base)).loop.length : undefined;
    const c = candidate(id, seed, length);
    const wav = master(`${id}-${seed}`, c.audio, t.kind);
    const name = `music-${id}`;
    encode(wav, join(OUT, name));
    const lo = loudness(wav);
    sounds.music[name] = {
      files: { webm: `assets/audio/${name}.webm`, m4a: `assets/audio/${name}.m4a` },
      loop: t.kind === 'loop',
      ...(t.layer ? { layer: `music-${t.layer}` } : {}),
      licence: `${LICENCE}; seed ${seed}; prompt in tools/audio/music-batch.mjs`,
      source: `MusicGen (${MODEL})`,
      prompt: t.prompt,
      seed,
      ...(c.loop ? { bpm: c.bpm, loopFrom: c.loop } : {}),
    };
    console.log(`${name}: seed ${seed}, ${(c.audio.length / 2 / SR).toFixed(1)} s, ${lo.I} LUFS, peak ${lo.TP} dBTP${c.loop ? `, ${c.bpm} bpm, seam ${c.seam}` : ''}`);
  }
  writeFileSync(soundsPath, `${JSON.stringify(sounds, null, 2)}\n`);
}

// --- review --------------------------------------------------------------------------------------------------------
function review() {
  mkdirSync(REVIEW, { recursive: true });
  const picks = readPicks();
  const enc = (wav, name) => ff(['-i', wav, '-c:a', 'aac', '-b:a', '160k', '-map_metadata', '-1', join(REVIEW, `${name}.m4a`)]);
  const rows = [];
  for (const [id, t] of Object.entries(TRACKS)) {
    const cells = [];
    for (const seed of SEEDS) {
      if (!existsSync(rawFile(id, seed))) continue;
      const length = t.base ? candidate(t.base, seed).loop.length : undefined;
      const c = candidate(id, seed, length);
      const wav = master(`rev-${id}-${seed}`, c.audio, t.kind);
      enc(wav, `${id}-${seed}`);
      let seamPlayer = '';
      if (t.kind === 'loop') {
        // the last 6 s into the first 6 s, twice: hear the seam twice
        const L = c.loop.length;
        const seg = `atrim=start=${(L - 6).toFixed(3)},asetpts=PTS-STARTPTS[t];[1:a]atrim=end=6,asetpts=PTS-STARTPTS[h]`;
        const seamWav = join(TMP, `seam-${id}-${seed}.wav`);
        ff([
          '-i',
          wav,
          '-i',
          wav,
          '-filter_complex',
          `[0:a]${seg};[t][h][t][h]concat=n=4:v=0:a=1[o]`.replace('[t][h][t][h]', '[t]asplit[t1][t2];[h]asplit[h1][h2];[t1][h1][t2][h2]'),
          '-map',
          '[o]',
          '-c:a',
          'pcm_s16le',
          seamWav,
        ]);
        enc(seamWav, `${id}-${seed}-seam`);
        seamPlayer = `<br><small>seam ×2:</small> <audio controls preload="none" src="${id}-${seed}-seam.m4a"></audio>`;
      }
      let layered = '';
      if (t.layer && existsSync(rawFile(t.layer, seed))) {
        const tw = master(`rev-${t.layer}-${seed}`, candidate(t.layer, seed, c.loop.length).audio, 'loop');
        const mixWav = join(TMP, `mix-${id}-${seed}.wav`);
        // base alone, then the tension layer crossfades in over 4 s halfway through (as in the game)
        const half = (c.loop.length / 2).toFixed(2);
        ff([
          '-i',
          wav,
          '-i',
          tw,
          '-filter_complex',
          `[0:a]volume='if(lt(t,${half}),1,max(0.55,1-(t-${half})/8))':eval=frame[a];[1:a]volume='if(lt(t,${half}),0,min(0.9,(t-${half})/4))':eval=frame[b];[a][b]amix=inputs=2:normalize=0[o]`,
          '-map',
          '[o]',
          '-c:a',
          'pcm_s16le',
          mixWav,
        ]);
        enc(mixWav, `${id}-${seed}-layered`);
        layered = `<br><small>base → tension:</small> <audio controls preload="none" src="${id}-${seed}-layered.m4a"></audio>`;
      }
      const chosen = seedFor(picks, id) === seed;
      const info = c.loop ? `${c.bpm} bpm, loop ${c.loop.length.toFixed(1)} s from ${c.loop.start.toFixed(1)} s, seam ${c.seam}` : `${(c.audio.length / 2 / SR).toFixed(1)} s raw`;
      cells.push(
        `<td class="${chosen ? 'pick' : ''}"><b>seed ${seed}</b>${chosen ? ' ★ default' : ''}<br><audio controls ${t.kind === 'loop' ? 'loop ' : ''}preload="none" src="${id}-${seed}.m4a"></audio>${seamPlayer}${layered}<br><small>${info}${c.clipped ? `, ${c.clipped} clipped samples` : ''}</small></td>`,
      );
    }
    rows.push(`<tr><th><b>${id}</b><br><small>${t.kind}${t.base ? ` (tension layer of ${t.base}; same seed as its base)` : ''}<br>${t.prompt}</small></th>${cells.join('')}</tr>`);
  }
  writeFileSync(
    join(REVIEW, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Wiz-War music candidates</title>
<style>body{font:14px system-ui;background:#1b1410;color:#eadbc0;margin:2em}td,th{padding:6px 10px;vertical-align:top;text-align:start}th{max-width:24em;font-weight:normal}small{color:#a08f74}.pick{background:#2c2216;outline:1px solid #b08a3e}</style>
<h1>Music candidates (wiz-war-nzy.3)</h1>
<p>${MODEL} (CC-BY-NC 4.0), guidance ${SETTINGS.guidance}, temperature ${SETTINGS.temperature}, top-k ${SETTINGS.topK}. Every candidate is mastered as in the game
(-18 LUFS, true peak about -1 dB); loops are cut on the beat with a one-beat crossfade, and the main player loops. "seam ×2" plays the end of the
loop into its start twice; "base → tension" fades the gameplay tension layer in halfway. ★ marks the default pick (best-matching seam).
To choose another, edit <code>tools/audio/music-picks.json</code> (set the seed and <code>"auto": false</code>) and run <code>node tools/audio/music-process.mjs build</code>.</p>
<table>${rows.join('\n')}</table>`,
  );
  console.log(`review page: ${join(REVIEW, 'index.html')}`);
}

const step = process.argv[2];
if (step === 'pick') pick();
else if (step === 'build') build();
else if (step === 'review') review();
else {
  pick();
  build();
  review();
}
