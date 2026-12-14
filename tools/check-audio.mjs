// Audio budgets and manifest sanity (wiz-war-nzy.1): every sheet and track in data/audio/sounds.json must exist,
// have an offsets file (sheets), a manifest entry (kind 'audio'), a known format, and stay within its size budget.
// Usage: node tools/check-audio.mjs
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const KB = 1024;
/** per file: short SFX sheets are small; music streams, but a loop should still stay compact */
const BUDGET = { sheet: 512 * KB, music: 3 * 1024 * KB, voice: 128 * KB };
// 22 MB since 2026-12-11 (Owyn): room for the Bestial Forces creature and relic sounds; 24 MB since 2026-12-13
// (Owyn): the Mythology creature and relic sheet (sfx-creatures)
const TOTAL = 24 * 1024 * KB;
const FORMATS = ['webm', 'm4a', 'ogg', 'mp3', 'wav'];
const sounds = JSON.parse(readFileSync(join(root, 'data/audio/sounds.json'), 'utf8'));
const manifest = new Map(
  JSON.parse(readFileSync(join(root, 'data/art/manifest.json'), 'utf8'))
    .entries.filter((e) => e.kind === 'audio')
    .map((e) => [e.id, e]),
);
let total = 0;
let failed = false;
const bad = (msg) => {
  console.error(`✗ ${msg}`);
  failed = true;
};
const check = (id, def, kind) => {
  const m = manifest.get(id);
  if (!m) bad(`${id}: no manifest entry (run npm run art:manifest)`);
  else if (!m.licence) bad(`${id}: manifest entry has no licence`);
  if (!def.placeholder && !def.files.webm) bad(`${id}: real sounds need an Opus (.webm) file`);
  if (!def.placeholder && !def.files.m4a) bad(`${id}: real sounds need an AAC (.m4a) fallback`);
  for (const [fmt, path] of Object.entries(def.files)) {
    if (!FORMATS.includes(fmt) || !path.endsWith(`.${fmt}`)) bad(`${id}: ${path} is not a known format (${FORMATS.join(', ')})`);
    const file = join(root, path);
    if (!existsSync(file)) {
      bad(`${id}: ${path} not found`);
      continue;
    }
    const size = statSync(file).size;
    total += size;
    if (size > BUDGET[kind]) bad(`${id}: ${path} is ${(size / KB).toFixed(0)} KB, over the ${BUDGET[kind] / KB} KB budget`);
  }
};
for (const [id, s] of Object.entries(sounds.sheets)) {
  check(id, s, 'sheet');
  const off = join(root, s.offsets);
  if (!existsSync(off)) bad(`${id}: offsets ${s.offsets} not found`);
  else if (!Object.keys(JSON.parse(readFileSync(off, 'utf8')).sprites ?? {}).length) bad(`${id}: offsets file has no sprites`);
}
for (const [id, t] of Object.entries(sounds.music)) check(id, t, 'music');
// voiced tutorial lines (wiz-war-nzy.4): data/audio/voice-lines.json, one manifest entry per line
const voiceFile = join(root, 'data/audio/voice-lines.json');
const voice = existsSync(voiceFile) ? JSON.parse(readFileSync(voiceFile, 'utf8')) : { lines: {} };
let voiced = 0;
for (const [locale, guides] of Object.entries(voice.lines)) {
  for (const [guide, lines] of Object.entries(guides)) {
    for (const [key, l] of Object.entries(lines)) {
      voiced++;
      check(`voice-${locale}-${guide}-${key}`, l, 'voice');
      if (!existsSync(join(root, l.lipsync))) bad(`voice ${locale}/${guide}/${key}: lip sync ${l.lipsync} not found`);
    }
  }
}
if (total > TOTAL) bad(`audio total ${(total / KB).toFixed(0)} KB is over the ${TOTAL / KB} KB budget`);
console.log(
  `${failed ? '✗' : '✓'} audio: ${Object.keys(sounds.sheets).length} sheets, ${Object.keys(sounds.music).length} tracks, ${voiced} voice lines, ${(total / KB).toFixed(1)} KB of ${TOTAL / KB} KB`,
);
if (failed) process.exit(1);
