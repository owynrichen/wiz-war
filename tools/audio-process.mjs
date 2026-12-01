// Sound effects pipeline (wiz-war-nzy.2, docs/architecture/audio.md): deterministic from the recipes in
// tools/audio/sfx-batch1.mjs to the sprite sheets in assets/audio.
//
//   node tools/audio-process.mjs fetch    download the Kenney CC0 packs into raw/kenney/ on the share
//   node tools/audio-process.mjs raw      mix each sprite's layers (Kenney files, procedural sources) into raw/mix/
//   node tools/audio-process.mjs build    master (trim, fades, room reverb, loudness, true-peak limit, mono/stereo),
//                                         pack each sheet, encode Opus .webm + AAC .m4a, write the offsets JSON and
//                                         data/audio/sounds.json
//   node tools/audio-process.mjs review   a listening page on the share: review/audio/batch1/index.html
//   node tools/audio-process.mjs          raw, build and review
//
// Raw material stays on the share (audio/raw/); only the encoded sheets come into the repo. ffmpeg is the
// ffmpeg-static dev dependency. Then run `npm run art:manifest` and `node tools/check-audio.mjs`.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KENNEY, SHEETS } from './audio/sfx-batch1.mjs';

const require = createRequire(import.meta.url);
const FF = require('ffmpeg-static');
const root = new URL('..', import.meta.url).pathname;
const share = JSON.parse(readFileSync(join(root, 'data/art/share.json'), 'utf8'));
const SHARE = join(process.env.WIZWAR_ART_SHARE_DEV ?? share.roots.dev, share.folder);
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

function mix(id, r) {
  const inputs = [];
  const chains = r.layers.map((l, i) => {
    let c;
    if (l.k) {
      inputs.push('-i', kenneyFile(l.k));
      c = `[${inputs.length / 2 - 1}:a]${l.trim ? `atrim=start=${l.trim[0]}:duration=${l.trim[1]},asetpts=PTS-STARTPTS,` : ''}${STEREO}`;
    } else c = `${l.s},${STEREO}`;
    if (l.filter) c += `,${l.filter}`;
    c += `,volume=${l.gain ?? 1}`;
    if (l.delay) c += `,adelay=${l.delay * 1000}|${l.delay * 1000}`;
    return `${c}[l${i}]`;
  });
  const n = r.layers.length;
  const graph = [...chains, n > 1 ? `${r.layers.map((_, i) => `[l${i}]`).join('')}amix=inputs=${n}:normalize=0:duration=longest[out]` : '[l0]anull[out]'].join(';');
  ff([...inputs, '-filter_complex', graph, '-map', '[out]', '-c:a', 'pcm_f32le', join(RAW, 'mix', `${id}.wav`)]);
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

function master(id, r, channels) {
  const src = join(RAW, 'mix', `${id}.wav`);
  const a = join(TMP, `${id}.a.wav`);
  const b = join(TMP, `${id}.b.wav`);
  const out = join(TMP, `${id}.wav`);
  const trim = r.loop ? 'anull' : 'silenceremove=start_periods=1:start_threshold=-55dB,areverse,silenceremove=start_periods=1:start_threshold=-62dB,areverse';
  ff(['-i', src, '-af', `${trim},${STEREO}`, '-c:a', 'pcm_s16le', a]);
  const d = duration(a);
  const fin = r.fadeIn ?? 0.004;
  const fout = Math.min(r.fadeOut ?? 0.04, d / 3);
  const fades = `afade=t=in:d=${fin},afade=t=out:st=${(d - fout).toFixed(4)}:d=${fout.toFixed(4)}`;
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
    sounds.sheets[sheet] = {
      bus: def.bus,
      licence: `CC0 1.0: ${from.join('; ')}`,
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
      const src = r.layers.map((l) => (l.k ? `Kenney ${l.k}` : 'procedural')).join(' + ');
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

const step = process.argv[2];
mkdirSync(TMP, { recursive: true });
if (step === 'fetch') fetchKenney();
else if (step === 'raw') makeRaw();
else if (step === 'build') build();
else if (step === 'review') review();
else {
  makeRaw();
  build();
  review();
}
