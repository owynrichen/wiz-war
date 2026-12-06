// Audio settings adapter (wiz-war-nzy.1): the mixer reads bus volumes and mutes through here. Until the settings store
// (src/settings.ts, `audio.*` keys) lands this serves defaults; swapping it in is the one `source` line below.
export const BUSES = ['master', 'music', 'sfx', 'voice', 'ambience'] as const;
export type Bus = (typeof BUSES)[number];

export interface AudioSettings {
  /** 0..1 per bus */
  volume: Record<Bus, number>;
  muted: Record<Bus, boolean>;
}

export const AUDIO_DEFAULTS: AudioSettings = {
  volume: { master: 0.8, music: 0.8, sfx: 0.8, voice: 1, ambience: 0.6 },
  muted: { master: false, music: false, sfx: false, voice: false, ambience: false },
};

export interface SettingsSource {
  get(key: string): unknown;
  subscribe(fn: () => void): () => void;
}

const defaultsSource: SettingsSource = { get: () => undefined, subscribe: () => () => {} };
// main.tsx wires the settings store in with setSettingsSource; tests use their own source
let source: SettingsSource = defaultsSource;

/** For tests, and for wiring the real store. */
export function setSettingsSource(s: SettingsSource | null) {
  source = s ?? defaultsSource;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Current settings: `audio.<bus>` (0..1) and `audio.<bus>Muted`, falling back to the defaults. */
export function readAudioSettings(): AudioSettings {
  const out: AudioSettings = { volume: { ...AUDIO_DEFAULTS.volume }, muted: { ...AUDIO_DEFAULTS.muted } };
  for (const b of BUSES) {
    const v = source.get(`audio.${b}`);
    if (typeof v === 'number' && Number.isFinite(v)) out.volume[b] = clamp01(v);
    const m = source.get(`audio.${b}Muted`);
    if (typeof m === 'boolean') out.muted[b] = m;
  }
  return out;
}

export const onAudioSettings = (fn: () => void) => source.subscribe(fn);

/** A boolean audio setting (`audio.muteHidden`, `audio.ambienceOn`, `audio.tutorialVoice`), or its default. */
export function audioFlag(key: 'muteHidden' | 'ambienceOn' | 'tutorialVoice', fallback = true): boolean {
  const v = source.get(`audio.${key}`);
  return typeof v === 'boolean' ? v : fallback;
}
