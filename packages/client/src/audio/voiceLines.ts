// Voiced tutorial lines (wiz-war-nzy.4, docs/architecture/audio-voice.md): the lookup from a guide line's text key
// to its audio and lip-sync keyframes, per locale and guide. data/audio/voice-lines.json is written by
// `node tools/voice-gen.mjs import --locale <code>`. A line plays only when its locale has it and its caption hash
// matches the caption on screen; otherwise the UI shows captions only. There is no fallback to another language.
import data from '../../../../data/audio/voice-lines.json';
import { assetUrl } from '@wizwar/engine/src/art.js';
// the voice lines' revs are in the game's part of the art index
import '../gameArt';
import { VISEMES, type Viseme } from '../guide';

export interface VoiceLineEntry {
  /** sha256 (10 hex) of the spoken text: part of the file names */
  hash: string;
  /** FNV-1a of the caption, see captionHash */
  captionHash: string;
  duration: number;
  files: Partial<Record<'webm' | 'm4a', string>>;
  lipsync: string;
}
export interface VoiceLineTable {
  lines: Record<string, Record<string, Record<string, VoiceLineEntry>>>;
}
export interface VisemeKey {
  t: number;
  v: Viseme;
}

const TABLE = data as unknown as VoiceLineTable;
export const DEFAULT_GUIDE = 'guide';

/** FNV-1a (32-bit, hex) over code points; the same function as tools/audio/voice-lines.mjs captionHash. */
export function captionHash(text: string): string {
  let h = 0x811c9dc5;
  for (const ch of text) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * The voiced line for a text key, or null: no voice for this locale (pseudo locales included) or guide, no such key,
 * or a stale recording (the caption shown no longer matches the one that was voiced).
 */
export function voiceLine(locale: string, key: string, caption: string, guide = DEFAULT_GUIDE, table: VoiceLineTable = TABLE): VoiceLineEntry | null {
  const e = table.lines[locale]?.[guide]?.[key];
  if (!e) return null;
  return e.captionHash === captionHash(caption) ? e : null;
}

/** The mouth shape at `t` seconds: the last keyframe at or before t (keyframes are sorted), rest outside. */
export function visemeAt(keys: readonly VisemeKey[], t: number | null): Viseme {
  if (t === null || !keys.length || t < 0) return 'rest';
  let lo = 0;
  let hi = keys.length - 1;
  if (t < keys[0].t) return 'rest';
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (keys[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return keys[lo].v;
}

const cache = new Map<string, Promise<VisemeKey[]>>();

/** The line's viseme keyframes (fetched once); [] if they can't load, so the mouth stays at rest. */
export function loadVisemes(line: VoiceLineEntry, fetcher: typeof fetch = (...a) => fetch(...a)): Promise<VisemeKey[]> {
  let p = cache.get(line.lipsync);
  if (!p) {
    p = fetcher(assetUrl(line.lipsync))
      .then((r) => (r.ok ? (r.json() as Promise<{ visemes: VisemeKey[] }>) : { visemes: [] }))
      .then((j) => j.visemes.filter((k) => (VISEMES as readonly string[]).includes(k.v)))
      .catch(() => []);
    cache.set(line.lipsync, p);
  }
  return p;
}
