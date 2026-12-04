// Decoded clips for the Library's visualisers (wiz-war-nzy.9): a sprite (a slice of its sheet, by the offsets
// JSON) or a music track, decoded once with an OfflineAudioContext (no user gesture needed, works while muted) and
// cached; waveform peaks are cached per clip and width.
import { assetUrl } from '@wizwar/engine/src/art.js';
import { audioCatalogue, pickFile } from '../engine';
import { extractPeaks, spriteSlice, type Peaks } from './dsp';

export interface Clip {
  id: string;
  buffer: AudioBuffer;
  /** sample range of the clip in the buffer */
  start: number;
  end: number;
  duration: number;
  /** a music loop: where it loops and the length of the crossfaded seam before the loop point (seconds) */
  loop: { start: number; end: number; seam: number } | null;
  music: boolean;
}

const url = assetUrl;
const probe = typeof document !== 'undefined' ? document.createElement('audio') : null;
const canPlay = (m: string) => probe?.canPlayType(m) ?? '';

let decoder: BaseAudioContext | null = null;
function decode(data: ArrayBuffer): Promise<AudioBuffer> {
  decoder ??= new OfflineAudioContext(1, 1, 48000);
  return decoder.decodeAudioData(data);
}

async function fetchBuffer(file: string): Promise<AudioBuffer> {
  const r = await fetch(url(file));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return decode(await r.arrayBuffer());
}

const sheets = new Map<string, Promise<{ buffer: AudioBuffer; sprites: Record<string, [number, number]> } | null>>();
let index: Promise<Map<string, string>> | null = null;
const offsets = (sheet: string) =>
  fetch(url(audioCatalogue.sheets[sheet].offsets))
    .then((r) => r.json() as Promise<{ sprites: Record<string, [number, number]> }>)
    .then((j) => j.sprites);

function sheetOf(id: string) {
  index ??= Promise.all(Object.keys(audioCatalogue.sheets).map(async (s) => [s, await offsets(s).catch(() => ({}))] as const)).then((all) => {
    const m = new Map<string, string>();
    for (const [s, sprites] of all) for (const k of Object.keys(sprites)) m.set(k, s);
    return m;
  });
  return index.then((m) => m.get(id));
}

function loadSheet(sheet: string) {
  let p = sheets.get(sheet);
  if (!p) {
    const file = pickFile(audioCatalogue.sheets[sheet].files, canPlay);
    p = file
      ? Promise.all([fetchBuffer(file), offsets(sheet)])
          .then(([buffer, sprites]) => ({ buffer, sprites }))
          .catch(() => null)
      : Promise.resolve(null);
    sheets.set(sheet, p);
  }
  return p;
}

// music tracks are large once decoded: keep the last few
const tracks = new Map<string, Promise<Clip | null>>();
const KEEP_TRACKS = 3;

const clips = new Map<string, Promise<Clip | null>>();

/** A sprite id or music track id, decoded (once). Null if it can't be loaded. */
export function loadClip(id: string): Promise<Clip | null> {
  const music = audioCatalogue.music[id] as (typeof audioCatalogue.music)[string] & { loopFrom?: { xfade?: number } };
  if (music) {
    let p = tracks.get(id);
    if (!p) {
      const file = pickFile(music.files, canPlay);
      p = file
        ? fetchBuffer(file).then(
            (buffer): Clip => ({
              id,
              buffer,
              start: 0,
              end: buffer.length,
              duration: buffer.duration,
              music: true,
              // the file is cut at its loop points: it loops whole, the end crossfaded into the start
              loop: music.loop ? { start: 0, end: buffer.duration, seam: Math.min(buffer.duration, music.loopFrom?.xfade ?? 0) } : null,
            }),
            () => null,
          )
        : Promise.resolve(null);
      tracks.set(id, p);
      while (tracks.size > KEEP_TRACKS) tracks.delete(tracks.keys().next().value!);
    }
    return p;
  }
  let p = clips.get(id);
  if (!p) {
    p = sheetOf(id).then(async (sheet) => {
      const s = sheet ? await loadSheet(sheet) : null;
      const sp = s?.sprites[id];
      if (!s || !sp) return null;
      const [start, end] = spriteSlice(sp, s.buffer.sampleRate, s.buffer.length);
      return { id, buffer: s.buffer, start, end, duration: (end - start) / s.buffer.sampleRate, loop: null, music: false };
    });
    clips.set(id, p);
  }
  return p;
}

/** A voiced tutorial line (its own file, not a sprite), decoded once; `id` names it in the caches. */
export function loadVoiceClip(id: string, files: Partial<Record<'webm' | 'm4a', string>>): Promise<Clip | null> {
  let p = clips.get(id);
  if (!p) {
    const file = pickFile(files, canPlay);
    p = file
      ? fetchBuffer(file).then(
          (buffer): Clip => ({ id, buffer, start: 0, end: buffer.length, duration: buffer.duration, loop: null, music: false }),
          () => null,
        )
      : Promise.resolve(null);
    clips.set(id, p);
  }
  return p;
}

const peakCache = new Map<string, Peaks>();
/** The clip's waveform at `columns` pixel columns (cached). */
export function clipPeaks(c: Clip, columns: number): Peaks {
  const key = `${c.id}@${columns}`;
  let p = peakCache.get(key);
  if (!p) {
    const ch = Array.from({ length: c.buffer.numberOfChannels }, (_, i) => c.buffer.getChannelData(i));
    p = extractPeaks(ch, c.start, c.end, columns);
    peakCache.set(key, p);
  }
  return p;
}
