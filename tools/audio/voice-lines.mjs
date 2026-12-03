// Pure helpers for tools/voice-gen.mjs (wiz-war-nzy.4): which tutorial lines are spoken, their text and hash, and
// lip-sync viseme keyframes from word timings or an amplitude envelope. Tested in
// packages/server/test/voiceLines.test.ts.
import { createHash } from 'node:crypto';

/** The guide's mouth shapes (packages/client/src/guide.ts VISEMES). */
export const VISEMES = ['rest', 'A', 'E', 'O', 'MBP'];

/** Minimal ICU: {x}, {x, plural, one {...} other {...}} with #. Enough for the tutorial lines. */
export function formatIcu(msg, params, locale = 'en') {
  const rules = new Intl.PluralRules(locale);
  let out = '';
  for (let i = 0; i < msg.length; ) {
    if (msg[i] !== '{') { out += msg[i++]; continue; }
    let depth = 0, j = i;
    for (; j < msg.length; j++) {
      if (msg[j] === '{') depth++;
      else if (msg[j] === '}' && --depth === 0) break;
    }
    const body = msg.slice(i + 1, j);
    i = j + 1;
    const m = body.match(/^\s*(\w+)\s*(?:,\s*plural\s*,([\s\S]*))?$/);
    if (!m) { out += `{${body}}`; continue; }
    const v = params[m[1]];
    if (!m[2]) { out += v ?? `{${m[1]}}`; continue; }
    const forms = {};
    for (const f of m[2].matchAll(/(=\d+|\w+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) forms[f[1]] = f[2];
    const n = Number(v);
    const form = forms[`=${n}`] ?? forms[rules.select(n)] ?? forms.other ?? '';
    out += formatIcu(form.replace(/#/g, String(n)), params, locale);
  }
  return out;
}

export const textHash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 10);

/**
 * Every spoken line: each `say` in the tutorial scripts, with the nearest step's params (names resolved through
 * `tutorial.name.<id>`). The same key with different params gives separate lines (different hashes).
 */
export function tutorialLines(tutorials, strings) {
  const seen = new Map();
  const walk = (node, params, tutorial) => {
    if (Array.isArray(node)) { for (const n of node) walk(n, params, tutorial); return; }
    if (!node || typeof node !== 'object') return;
    const p = node.say && node.params && typeof node.params === 'object' ? node.params : params;
    if (typeof node.say === 'string' && strings[node.say] !== undefined) {
      const resolved = Object.fromEntries(
        Object.entries(p ?? {}).map(([k, v]) => [k, strings[`tutorial.name.${v}`] ?? v]),
      );
      const text = formatIcu(strings[node.say], resolved).replace(/\s+/g, ' ').trim();
      const hash = textHash(text);
      const id = `${node.say}-${hash}`;
      if (!seen.has(id)) seen.set(id, { key: node.say, hash, id, text, tutorial });
    }
    for (const [k, v] of Object.entries(node)) if (k !== 'params') walk(v, p, tutorial);
  };
  for (const t of tutorials) walk(t.json, undefined, t.id);
  return [...seen.values()];
}

const LETTER = { a: 'A', e: 'E', i: 'E', y: 'E', o: 'O', u: 'O', w: 'O', m: 'MBP', b: 'MBP', p: 'MBP' };

/** Rough grapheme-to-viseme classes for one word: vowels and lip closures, consonants folded into neighbours. */
export function wordVisemes(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '').replace(/ee|ea|ie/g, 'i').replace(/oo|ou|ow/g, 'o').replace(/ph/g, 'f');
  const seq = [];
  for (const ch of w) {
    const v = LETTER[ch];
    if (v && seq[seq.length - 1] !== v) seq.push(v);
  }
  return seq.length ? seq : ['E'];
}

/** Keyframes [{t, v}] from word timings [{word, start, end}]; rest in pauses and at the end. */
export function visemesFromWords(words, duration, { pause = 0.15 } = {}) {
  const keys = [{ t: 0, v: 'rest' }];
  const push = (t, v) => {
    const last = keys[keys.length - 1];
    if (last.v === v) return;
    if (t - last.t < 0.04 && keys.length > 1) { last.v = v; return; }
    keys.push({ t: Math.max(last.t, round(t)), v });
  };
  words.forEach((w, i) => {
    const seq = wordVisemes(w.word);
    const len = Math.max(0.05, w.end - w.start);
    seq.forEach((v, k) => push(w.start + (len * k) / seq.length, v));
    const next = words[i + 1];
    if (!next || next.start - w.end > pause) push(w.end, 'rest');
  });
  push(Math.min(duration, keys[keys.length - 1].t + 0.05), 'rest');
  return keys;
}

/** Fallback: keyframes from the amplitude envelope of mono samples. */
export function visemesFromEnvelope(samples, sampleRate, { fps = 30, minHold = 0.06 } = {}) {
  const hop = Math.max(1, Math.round(sampleRate / fps));
  const rms = [];
  for (let i = 0; i < samples.length; i += hop) {
    let s = 0;
    const end = Math.min(samples.length, i + hop);
    for (let j = i; j < end; j++) s += samples[j] * samples[j];
    rms.push(Math.sqrt(s / Math.max(1, end - i)));
  }
  const peak = Math.max(1e-6, ...rms);
  const keys = [{ t: 0, v: 'rest' }];
  rms.forEach((r, i) => {
    const l = r / peak;
    const v = l > 0.55 ? 'A' : l > 0.3 ? 'O' : l > 0.1 ? 'E' : 'rest';
    const t = round(i / fps);
    const last = keys[keys.length - 1];
    if (v !== last.v && t - last.t >= minHold) keys.push({ t, v });
  });
  if (keys[keys.length - 1].v !== 'rest') keys.push({ t: round(samples.length / sampleRate), v: 'rest' });
  return keys;
}

/** First and last sample above `threshold` (linear), padded, as [startSeconds, endSeconds]. */
export function speechBounds(samples, sampleRate, { threshold = 10 ** (-45 / 20), padStart = 0.05, padEnd = 0.15 } = {}) {
  let a = 0, b = samples.length - 1;
  while (a < samples.length && Math.abs(samples[a]) < threshold) a++;
  while (b > a && Math.abs(samples[b]) < threshold) b--;
  if (a >= samples.length) return [0, samples.length / sampleRate];
  return [Math.max(0, a / sampleRate - padStart), Math.min(samples.length / sampleRate, b / sampleRate + padEnd)];
}

const round = (t) => Math.round(t * 1000) / 1000;
