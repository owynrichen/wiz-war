#!/usr/bin/env node
// Cuts the cloning reference clips for the tutorial guide (wiz-war-nzy.4) from public-domain / CC0 LibriVox
// chapters listed in tools/audio/voice-refs.json (docs/architecture/audio-voice.md).
//
//   node tools/audio/voice-refs.mjs [id ...] [--repick]
//
// Downloads each chapter MP3 from archive.org (cached in <share>/audio/voice-refs/src/), finds the cleanest 8-12 s
// of continuous narration inside `window` (pauses at both ends, no internal pause over 0.7 s, highest speech ratio),
// pins `start`/`end` in voice-refs.json, and writes <share>/audio/voice-refs/<id>.flac (mono 44.1 kHz, -20 LUFS,
// 30 ms fades) plus credits.json with the provenance.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { ROOT, SHARE_ART } from '../artpc.mjs';

const require = createRequire(import.meta.url);
const FF = require('ffmpeg-static');
const CFG = join(ROOT, 'tools/audio/voice-refs.json');
export const REFS_DIR = join(SHARE_ART, 'audio/voice-refs');
const SR = 16000;
const FRAME = 0.02;

const ff = (a) => {
  const r = spawnSync(FF, ['-hide_banner', '-nostdin', '-y', ...a], { encoding: 'utf8', maxBuffer: 256 << 20 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${a.join(' ')}\n${r.stderr.slice(-1500)}`);
  return r.stderr;
};

function decode(file, from, to) {
  const r = spawnSync(FF, ['-hide_banner', '-nostdin', '-ss', String(from), '-to', String(to), '-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`decode ${file}: ${r.stderr}`);
  return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.byteLength));
}

/** Best [start, end] (seconds from `offset`) of continuous speech, or null. Exported for tests. */
export function findSegment(samples, sr, { offset = 0, min = 8, max = 12, maxGap = 0.7, minPause = 0.25 } = {}) {
  const hop = Math.round(sr * FRAME);
  const db = [];
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let s = 0;
    for (let j = i; j < i + hop; j++) s += samples[j] * samples[j];
    db.push(10 * Math.log10(s / hop + 1e-12));
  }
  const sorted = [...db].sort((a, b) => a - b);
  const thr = sorted[Math.floor(sorted.length * 0.9)] - 28;
  const voiced = db.map((d) => d > thr);
  // pauses: runs of unvoiced frames
  const pauses = [];
  for (let i = 0; i < voiced.length;) {
    if (voiced[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < voiced.length && !voiced[j]) j++;
    pauses.push([i, j]);
    i = j;
  }
  const long = pauses.filter(([a, b]) => (b - a) * FRAME >= minPause);
  let best = null;
  for (let p = 0; p < long.length; p++) {
    const s = long[p][1];
    for (let q = p + 1; q < long.length; q++) {
      const e = long[q][0];
      const dur = (e - s) * FRAME;
      if (dur > max) break;
      if (dur < min) continue;
      const inner = pauses.filter(([a, b]) => a >= s && b <= e);
      if (inner.some(([a, b]) => (b - a) * FRAME > maxGap)) continue;
      let v = 0;
      for (let k = s; k < e; k++) v += voiced[k] ? 1 : 0;
      const score = v / (e - s) - Math.abs(dur - 10) * 0.01;
      if (!best || score > best.score) best = { score, start: offset + s * FRAME - 0.05, end: offset + e * FRAME + 0.1 };
    }
  }
  return best && { start: round(best.start), end: round(best.end), speech: round(best.score) };
}
const round = (t) => Math.round(t * 100) / 100;

async function main() {
  const args = process.argv.slice(2);
  const ids = args.filter((a) => !a.startsWith('--'));
  const repick = args.includes('--repick');
  const cfg = JSON.parse(readFileSync(CFG, 'utf8'));
  const src = join(REFS_DIR, 'src');
  mkdirSync(src, { recursive: true });
  for (const r of cfg.refs.filter((x) => !ids.length || ids.includes(x.id))) {
    const mp3 = join(src, r.file);
    if (!existsSync(mp3)) {
      const url = `https://archive.org/download/${r.item}/${r.file}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      writeFileSync(mp3, Buffer.from(await res.arrayBuffer()));
      console.log(`✓ downloaded ${url}`);
    }
    if (r.start === undefined || repick) {
      const seg = findSegment(decode(mp3, r.window[0], r.window[1]), SR, { offset: r.window[0] });
      if (!seg) throw new Error(`${r.id}: no clean 8-12 s stretch in ${r.window}`);
      Object.assign(r, { start: seg.start, end: seg.end });
      console.log(`  ${r.id}: ${seg.start}-${seg.end} s (speech ${seg.speech})`);
    }
    const out = join(REFS_DIR, `${r.id}.flac`);
    const len = r.end - r.start;
    ff([
      '-ss',
      String(r.start),
      '-to',
      String(r.end),
      '-i',
      mp3,
      '-af',
      `highpass=f=60,afade=t=in:d=0.03,afade=t=out:st=${(len - 0.03).toFixed(3)}:d=0.03,loudnorm=I=-20:TP=-2`,
      '-ac',
      '1',
      '-ar',
      '44100',
      out,
    ]);
    console.log(`✓ ${out} (${len.toFixed(1)} s)`);
  }
  writeFileSync(CFG, `${JSON.stringify(cfg, null, 2)}\n`);
  writeFileSync(
    join(REFS_DIR, 'credits.json'),
    `${JSON.stringify(
      cfg.refs.map((r) => ({
        id: r.id,
        file: `${r.id}.flac`,
        reader: r.reader,
        work: r.work,
        chapter: r.chapter,
        licence: r.licence,
        source: `https://archive.org/details/${r.item}`,
        sourceFile: `https://archive.org/download/${r.item}/${r.file}`,
        start: r.start,
        end: r.end,
      })),
      null,
      2,
    )}\n`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(`✗ ${e.message}`);
    process.exit(1);
  });
}
