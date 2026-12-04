// The guide's voice lines (docs/architecture/audio-voice.md, tutorial.md): per locale, each spoken line is
// `assets/audio/voice/<voice>/<locale>/<text key>-<first 10 hex of sha256(the line's text in that locale)>` with
// `.lipsync.json` beside its audio. A line plays only when the current locale has it and its hash matches the text on
// screen (so a reworded line, or English audio under another language, never plays). Pure helpers; the overlay
// (TutorialGame.tsx) plays the line and passes the current mouth shape to GuideWizard.
import { VISEMES, type Viseme } from './guide';

export const VOICE_ROOT = 'assets/audio/voice';
/** The guide's voice (the share's audio/voice/<voice>/<locale>). */
export const GUIDE_VOICE = 'guide';

/** The text a line's hash is taken over, as tools/audio/voice-lines.mjs makes it. */
export const spokenText = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * The voice line to play for `id` (key-hash) in `locale`, as a path without extension, or null: none for this
 * locale (pseudo-locales included), or none whose hash matches. `available` lists the lip-sync files there are.
 */
export function voiceLineFor(available: Iterable<string>, locale: string, id: string | null): string | null {
  if (!id || !/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(locale) || locale.startsWith('pseudo')) return null;
  const base = `${VOICE_ROOT}/${GUIDE_VOICE}/${locale}/${id}`;
  for (const f of available) if (f.endsWith(`${base}.lipsync.json`)) return base;
  return null;
}

export interface LipSync {
  duration: number;
  visemes: { t: number; v: Viseme }[];
}

/** The line's id, as tools/audio/voice-lines.mjs names it; null where the browser has no SubtleCrypto (plain http). */
export async function voiceId(key: string, text: string): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const buf = await subtle.digest('SHA-256', new TextEncoder().encode(spokenText(text)));
  const hex = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${key}-${hex.slice(0, 10)}`;
}

/** A lip-sync file, checked: null if it isn't one (a missing line served as the app page, say). */
export function parseLipSync(x: unknown): LipSync | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as { duration?: unknown; visemes?: unknown };
  if (typeof o.duration !== 'number' || !Array.isArray(o.visemes)) return null;
  const visemes = o.visemes.filter(
    (k): k is { t: number; v: Viseme } => !!k && typeof k.t === 'number' && (VISEMES as readonly string[]).includes(k.v),
  );
  return { duration: o.duration, visemes: visemes.sort((a, b) => a.t - b.t) };
}

/** The mouth shape at `t` seconds: each keyframe holds until the next; rest before the first and after the end. */
export function visemeAt(ls: LipSync, t: number | null): Viseme {
  if (t === null || t < 0 || t > ls.duration) return 'rest';
  let v: Viseme = 'rest';
  for (const k of ls.visemes) {
    if (k.t > t) break;
    v = k.v;
  }
  return v;
}

/** How long the guide talks (the talk clip) for a line with no voice: about reading speed, 2 to 8 seconds. */
export function talkSeconds(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.min(8, Math.max(2, words * 0.3));
}
