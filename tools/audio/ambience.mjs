// Ambience beds (wiz-war-nzy.5): long seamless loops on the ambience bus, generated with Stable Audio Open 1.0
// (tools/audio/stable-audio.mjs --set ambience) and prompted as natural field and foley recordings like the
// natural SFX pass (sfx-sa.mjs NATURAL). Candidates live on the share in audio/raw/stable-audio/amb-<id>/<seed>.flac.
//
//   node tools/audio/ambience.mjs review   process every candidate into a loop, review/audio/ambience/index.html
//   node tools/audio/ambience.mjs build    the picks (AMB_PICKS) to assets/audio/amb-<id>.{webm,m4a} and the
//                                          "ambience" section of data/audio/sounds.json
//
// Loops: skip the model's fade-in, keep a steady stretch, crossfade (equal power) its last XFADE seconds into its
// start. Loudness: an ambience bed sits well under music (-18 LUFS) and SFX (-16): LUFS below, per bed. The
// sector beds were lowered from -34 to -42 LUFS on Owyn's review (2026-12-04: too loud).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SHARE_ART } from '../artpc.mjs';
import { LICENCE, MODEL, SETTINGS } from './sfx-sa.mjs';

const FOLEY = 'real field recording, natural organic acoustic ambience, stereo, high quality, steady, continuous, no music';
export const AMB_NEGATIVE =
  'music, melody, synth, synthesizer, electronic, sci-fi, drone pad, video game, beeps, speech, voice, talking, footsteps, birdsong chorus, thunder, sudden loud noises, low quality, distortion, clipping';
export const AMB_SEEDS = [7101, 7202, 7303];
/** id: prompt, generated seconds, loop length, loudness, where it plays */
export const AMB = {
  'amb-study': {
    prompt: `quiet cosy old library study room tone at night, a crackling fireplace far away, an old clock ticking softly, gentle wooden creaks, ${FOLEY}`,
    seconds: 47,
    loop: 36,
    lufs: -32,
    about: 'room tone under the table (menu, lobby, game)',
  },
  'amb-candle': {
    prompt: `close up of a single candle flame burning, soft wax sizzle and tiny gentle crackles and flutters of the flame, quiet room, ${FOLEY}`,
    seconds: 30,
    loop: 20,
    lufs: -42,
    about: 'positional, at the table candle',
  },
  'amb-ember': {
    prompt: `warm stone hall with a forge glowing, low rumble of embers and soft crackling coals, distant bellows breathing, ${FOLEY}`,
    seconds: 47,
    loop: 36,
    lufs: -42,
    about: 'sector bed: red and yellow sectors',
  },
  'amb-arcane': {
    prompt: `vast echoing stone crypt, slow water drips, faint low wind moaning through corridors, distant chains creaking, ${FOLEY}`,
    seconds: 47,
    loop: 36,
    lufs: -42,
    about: 'sector bed: purple sectors',
  },
  'amb-tide': { prompt: `damp sea cave, gentle waves lapping and washing on rocks inside a cavern, trickling water, ${FOLEY}`, seconds: 47, loop: 36, lufs: -42, about: 'sector bed: blue sectors' },
  'amb-grove': {
    prompt: `quiet overgrown stone ruin in a forest, soft breeze through leaves, rustling foliage, a few insects, distant single bird, ${FOLEY}`,
    seconds: 47,
    loop: 36,
    lufs: -42,
    about: 'sector bed: green sectors',
  },
};
/** the sector colour each bed plays in (data/boards/sectors.json colours) */
export const SECTOR_BED = { red: 'amb-ember', yellow: 'amb-ember', purple: 'amb-arcane', blue: 'amb-tide', green: 'amb-grove' };
/** chosen seed per bed: defaults are the strongest raw take (least noise lifted by the gain) until Owyn listens */
export const AMB_PICKS = { 'amb-study': 7303, 'amb-candle': 7101, 'amb-ember': 7202, 'amb-arcane': 7202, 'amb-tide': 7303, 'amb-grove': 7202 };
const SKIP = 4; // seconds of the model's fade-in to drop
const XFADE = 3;

const require = createRequire(import.meta.url);
const FF = require('ffmpeg-static');
const root = new URL('../..', import.meta.url).pathname;
const RAW = join(SHARE_ART, 'audio/raw/stable-audio');
const REVIEW = join(SHARE_ART, 'review/audio/ambience');
const TMP = join(tmpdir(), 'wizwar-ambience');
const OUT = join(root, 'assets/audio');
const SR = 48000;
const LIMIT = 0.7;

const ff = (args) => {
  const r = spawnSync(FF, ['-hide_banner', '-nostdin', '-y', ...args], { encoding: 'utf8', maxBuffer: 256 << 20 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${args.join(' ')}\n${r.stderr.slice(-2000)}`);
  return r.stderr;
};

function readF32(file) {
  const r = spawnSync(FF, ['-hide_banner', '-nostdin', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', String(SR), '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`decode ${file}`);
  return new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.byteLength / 4);
}

/** A seamless loop of `length` seconds: the stretch after SKIP, its tail crossfaded (equal power) into its head. */
function loop(src, length) {
  const s = readF32(src);
  const frames = s.length / 2;
  const n = Math.min(Math.round(length * SR), frames - Math.round((SKIP + XFADE) * SR));
  const x = Math.round(XFADE * SR);
  const a = Math.round(SKIP * SR);
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 2; c++) {
      const v = s[(a + i) * 2 + c];
      if (i < x) {
        const t = i / x;
        const tail = s[(a + n + i) * 2 + c];
        out[i * 2 + c] = v * Math.sin((t * Math.PI) / 2) + tail * Math.cos((t * Math.PI) / 2);
      } else out[i * 2 + c] = v;
    }
  return out;
}

function master(id, seed, dir, name) {
  const d = AMB[id];
  mkdirSync(TMP, { recursive: true });
  const pcm = join(TMP, `${name}.f32`);
  writeFileSync(pcm, Buffer.from(loop(join(RAW, id, `${seed}.flac`), d.loop).buffer));
  const wav = join(TMP, `${name}.wav`);
  // a gentle high-pass for rumble, then loudness (linear gain, measured first so the loop seam is untouched) and a limit
  const meas = ff(['-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', pcm, '-af', 'highpass=f=40,ebur128=framelog=quiet', '-f', 'null', '-']);
  const I = Number(/I:\s+(-?[\d.]+) LUFS/.exec(meas.split('Summary:').pop())[1]);
  ff([
    '-f',
    'f32le',
    '-ar',
    String(SR),
    '-ac',
    '2',
    '-i',
    pcm,
    '-af',
    `highpass=f=40,volume=${(d.lufs - I).toFixed(2)}dB,alimiter=limit=${LIMIT}:level=false:attack=20:release=200`,
    '-c:a',
    'pcm_s16le',
    wav,
  ]);
  mkdirSync(dir, { recursive: true });
  ff(['-i', wav, '-c:a', 'libopus', '-b:a', '64k', join(dir, `${name}.webm`)]);
  ff(['-i', wav, '-c:a', 'aac', '-b:a', '96k', join(dir, `${name}.m4a`)]);
  rmSync(pcm);
  return { lufs: d.lufs, measured: I, seconds: Math.min(d.loop, readF32(wav).length / 2 / SR) };
}

function review() {
  const rows = [];
  for (const [id, d] of Object.entries(AMB)) {
    const cells = AMB_SEEDS.map((seed) => {
      if (!existsSync(join(RAW, id, `${seed}.flac`))) return '<td>missing</td>';
      const r = master(id, seed, REVIEW, `${id}-${seed}`);
      const pick = AMB_PICKS[id] === seed;
      return `<td class="${pick ? 'pick' : ''}"><b>seed ${seed}</b>${pick ? ' ★ default' : ''}<br><audio controls loop preload="none" src="${id}-${seed}.m4a"></audio><br><small>${r.seconds.toFixed(1)} s loop, ${d.lufs} LUFS (raw ${r.measured.toFixed(1)})</small></td>`;
    });
    rows.push(`<tr><th>${id}<br><small>${d.about}</small><br><small>${d.prompt}</small></th>${cells.join('')}</tr>`);
  }
  writeFileSync(
    join(REVIEW, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Wiz-War ambience</title>
<style>body{font-family:sans-serif;background:#1d1a16;color:#eee;margin:20px}td,th{border:1px solid #555;padding:8px;vertical-align:top;text-align:start}th{max-width:340px}small{color:#bbb}.pick{background:#24402c}</style>
<h1>Ambience beds (wiz-war-nzy.5)</h1><p>${MODEL}, prompted as natural field recordings; three seeds each, processed into seamless loops
(${XFADE} s equal-power crossfade; press play, the players loop, listen across the seam). ★ = the default wired in the branch.
Sector beds: ${Object.entries(SECTOR_BED)
      .map(([k, v]) => `${k} → ${v}`)
      .join(', ')}.</p>
<table>${rows.join('\n')}</table>`,
  );
  console.log(`review: ${join(REVIEW, 'index.html')}`);
}

function build() {
  const file = join(root, 'data/audio/sounds.json');
  const cat = JSON.parse(readFileSync(file, 'utf8'));
  const amb = {};
  for (const [id, d] of Object.entries(AMB)) {
    const seed = AMB_PICKS[id];
    const r = master(id, seed, OUT, id);
    amb[id] = {
      files: { webm: `assets/audio/${id}.webm`, m4a: `assets/audio/${id}.m4a` },
      loop: true,
      licence: `${LICENCE}: seed ${seed}; ${SETTINGS.steps} steps, cfg ${SETTINGS.cfg}, ${SETTINGS.sampler}/${SETTINGS.scheduler}; prompt in tools/audio/ambience.mjs`,
      source: MODEL,
      prompt: d.prompt,
      seed,
      lufs: r.lufs,
    };
  }
  cat.ambience = amb;
  cat.sectorBeds = SECTOR_BED;
  writeFileSync(file, `${JSON.stringify(cat, null, 2)}\n`);
  console.log('built', Object.keys(amb).join(', '));
}

const cmd = import.meta.url === pathToFileURL(process.argv[1] ?? '').href ? process.argv[2] : null;
if (cmd === 'review') review();
else if (cmd === 'build') build();
else if (cmd) throw new Error(`unknown command ${cmd}`);
