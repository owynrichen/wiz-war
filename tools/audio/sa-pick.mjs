// Scores the Stable Audio candidates (tools/audio/sfx-sa.mjs) by objective checks and writes the default picks into
// PICKS there, plus the scores to the share (audio/raw/stable-audio/scores.json) for the review page.
// Checks, on the decoded audio (mono, 48 kHz):
//  - clipping: samples at full scale (disqualifying above 50; when every candidate clips, batch 1 is kept);
//  - onset: the first 20 ms window within 30 dB of the loudest; a 'start' sound should begin at once, a 'swell'
//    should begin early and peak late (its loudest window in the back half of its sound);
//  - envelope: the sound should end (fall 40 dB below its peak) well before the padded length, not trail on;
//  - loops: steady level through the middle (low spread of the window levels).
// Usage: node tools/audio/sa-pick.mjs [natural|batch2]   (natural: update just those picks; batch2: tools/audio/sfx-batch2-picks.json)
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { SA2, SEEDS as SEEDS2 } from './sfx-batch2.mjs';
import { NATURAL, NATURAL_SEEDS, PICKS, SA, SEEDS } from './sfx-sa.mjs';

const require = createRequire(import.meta.url);
const FF = require('ffmpeg-static');
const root = new URL('../..', import.meta.url).pathname;
const share = JSON.parse(readFileSync(join(root, 'data/art/share.json'), 'utf8'));
const RAW = join(process.env.WIZWAR_ART_SHARE_DEV ?? share.roots.dev, share.folder, 'audio/raw/stable-audio');
const SR = 48000;
const WIN = SR / 50;

function decode(file) {
  const r = spawnSync(FF, ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 256 << 20 });
  if (r.status !== 0) throw new Error(`${file}: ${r.stderr}`);
  return new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.byteLength / 4);
}

const db = (x) => 20 * Math.log10(Math.max(x, 1e-9));

export function measure(x, s) {
  let clipped = 0;
  for (const v of x) if (Math.abs(v) >= 0.999) clipped++;
  const win = [];
  for (let i = 0; i + WIN <= x.length; i += WIN) {
    let e = 0;
    for (let j = i; j < i + WIN; j++) e += x[j] * x[j];
    win.push(db(Math.sqrt(e / WIN)));
  }
  const peak = Math.max(...win);
  const peakAt = win.indexOf(peak) / 50;
  const onset = win.findIndex((w) => w > peak - 30) / 50;
  let end = win.length - 1;
  while (end > 0 && win[end] < peak - 40) end--;
  const endAt = (end + 1) / 50;
  const mid = win.slice(25, Math.min(win.length, 125));
  const mean = mid.reduce((a, b) => a + b, 0) / (mid.length || 1);
  const spread = Math.sqrt(mid.reduce((a, b) => a + (b - mean) ** 2, 0) / (mid.length || 1));
  // lower is better
  let score = 0;
  const why = [];
  if (clipped > 50) {
    score += 100;
    why.push(`${clipped} clipped samples`);
  }
  if (peak < -35) {
    score += 50;
    why.push('very quiet');
  }
  if (s.loop) {
    score += spread * 2;
    if (mean < peak - 15) {
      score += 10;
      why.push('loop sags');
    }
  } else if (s.expect === 'swell') {
    score += Math.max(0, onset - 0.3) * 20;
    const late = peakAt / Math.max(endAt, 0.1);
    score += Math.max(0, 0.5 - late) * 30;
    if (late < 0.5) why.push('peaks early');
  } else {
    score += Math.max(0, onset - 0.1) * 40;
    if (onset > 0.15) why.push(`late onset ${onset.toFixed(2)} s`);
  }
  // should finish inside the padded length (trailing on to the end suggests a cut-off or a drone)
  if (!s.loop && endAt > s.seconds - 0.15) {
    score += 8;
    why.push('runs to the end');
  }
  return { clipped, peak: +peak.toFixed(1), peakAt, onset, endAt, spread: +spread.toFixed(1), score: +score.toFixed(1), why };
}

const mode = process.argv[2] ?? 'batch1';
const natural = mode === 'natural';
const batch2 = mode === 'batch2';
const scoresFile = join(RAW, mode === 'batch1' ? 'scores.json' : `scores-${mode}.json`);
const scores = {};
const picks = natural ? { ...PICKS } : {};
for (const [id, s] of Object.entries(natural ? NATURAL : batch2 ? SA2 : SA)) {
  const c = (natural ? NATURAL_SEEDS : batch2 ? SEEDS2 : SEEDS)
    .filter((seed) => existsSync(join(RAW, id, `${seed}.flac`)))
    .map((seed) => ({ seed, ...measure(decode(join(RAW, id, `${seed}.flac`)), s) }));
  if (!c.length) continue;
  c.sort((a, b) => a.score - b.score);
  scores[id] = c;
  if (c[0].score >= 100) continue;
  picks[id] = id === 'wall-thud' ? c.slice(0, 2).map((x) => x.seed) : c[0].seed;
  console.log(`${id}: ${c.map((x) => `${x.seed} ${x.score}${x.why.length ? ` (${x.why.join(', ')})` : ''}`).join(' | ')}`);
}
writeFileSync(scoresFile, `${JSON.stringify(scores, null, 2)}\n`);
if (batch2) {
  writeFileSync(join(root, 'tools/audio/sfx-batch2-picks.json'), `${JSON.stringify(picks, null, 2)}\n`);
  process.exit(0);
}
const f = join(root, 'tools/audio/sfx-sa.mjs');
// (run prettier on sfx-sa.mjs afterwards)
const src = readFileSync(f, 'utf8');
writeFileSync(f, src.replace(/export const PICKS = [\s\S]*?\n};?\n|export const PICKS = \{\};\n/, `export const PICKS = ${JSON.stringify(picks, null, 2)};\n`));
