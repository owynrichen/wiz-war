// PLACEHOLDER audio (wiz-war-nzy.1): writes assets/audio/placeholder-sfx.wav, a tiny sprite sheet of two sine
// blips, so the audio pipeline (manifest, budget check, loading, sprites, buses) is exercised end to end. Not real
// sound design: replace with recorded/licensed Opus (.webm) + AAC (.m4a) sheets. Usage: node tools/make-audio-placeholder.mjs
import { writeFileSync } from 'node:fs';

const RATE = 8000;
const tones = [
  { id: 'placeholder-blip', freq: 660, secs: 0.15 },
  { id: 'placeholder-low', freq: 330, secs: 0.25 },
];
const GAP = 0.05;
const samples = [];
const sprites = {};
for (const t of tones) {
  sprites[t.id] = [Number((samples.length / RATE).toFixed(3)), t.secs];
  const n = Math.round(t.secs * RATE);
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, i / 80, (n - i) / 400);
    samples.push(Math.round(Math.sin((2 * Math.PI * t.freq * i) / RATE) * env * 0.4 * 127) + 128);
  }
  for (let i = 0; i < GAP * RATE; i++) samples.push(128);
}
const data = Buffer.from(samples);
const head = Buffer.alloc(44);
head.write('RIFF', 0);
head.writeUInt32LE(36 + data.length, 4);
head.write('WAVEfmt ', 8);
head.writeUInt32LE(16, 16);
head.writeUInt16LE(1, 20); // PCM
head.writeUInt16LE(1, 22); // mono
head.writeUInt32LE(RATE, 24);
head.writeUInt32LE(RATE, 28);
head.writeUInt16LE(1, 32);
head.writeUInt16LE(8, 34); // 8-bit
head.write('data', 36);
head.writeUInt32LE(data.length, 40);
const root = new URL('..', import.meta.url).pathname;
writeFileSync(`${root}assets/audio/placeholder-sfx.wav`, Buffer.concat([head, data]));
console.log('sprites', JSON.stringify(sprites));
