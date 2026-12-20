// The always-loaded audio facade (wiz-war-nzy.1, docs/architecture/audio.md): tiny, so the main bundle doesn't grow.
// The AudioContext is created inside the first user gesture (autoplay policy) and the engine (./engine.ts) is
// imported then. Calls before that are dropped, except the wanted music track, which starts once unlocked.
import { useMemo } from 'react';
import type { AudioEngine, BedOptions, MusicOptions, PlayOptions, SpokenLine } from './engine';
import type { Listener } from './spatial';
import { audioFlag, onAudioSettings, readAudioSettings, type Bus } from './audioSettings';

export type { BedOptions, MusicOptions, PlayOptions, SpokenLine };

let engine: AudioEngine | null = null;
let loading: Promise<AudioEngine | null> | null = null;
let installed = false;
let mutedAll = false;
let scale = 1;
let listener: Listener | null = null;
let wantMusic: { id: string; o?: MusicOptions } | null = null;
let intensity = 0;
/** the ambience beds wanted now, started once audio unlocks */
const wantBeds = new Map<string, BedOptions>();

const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const;
let early: AudioContext | null = null;

/** Automation (tests, e2e) and ?audio=off start muted; ?audio=on plays even under automation (the audio e2e). */
function defaultMuted() {
  if (typeof window === 'undefined') return true;
  const q = new URLSearchParams(location.search).get('audio');
  if (q === 'on') {
    (window as unknown as { __wizwarAudio: unknown }).__wizwarAudio = {
      musicTime: () => musicTime(),
      seekMusic: (t: number) => seekMusic(t),
      wanted: () => music.current(),
      gains: () => audioGains(),
    };
    return false;
  }
  return navigator.webdriver === true || new URLSearchParams(location.search).get('audio') === 'off';
}

function unlock() {
  if (loading) return;
  for (const g of GESTURES) window.removeEventListener(g, unlock, true);
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) {
    loading = Promise.resolve(null);
    return;
  }
  // resumed synchronously inside the gesture (made ahead in idle time: creating one took 270 ms of the first tap's
  // handler on a Mac, wiz-war-tk7o), then the engine code loads
  const ctx = early ?? new Ctx({ latencyHint: 'interactive' });
  void ctx.resume();
  loading = import('./engine').then(({ AudioEngine }) => {
    AudioEngine.debug = DEBUG();
    const e = new AudioEngine(ctx);
    e.mixer.muteAll(mutedAll);
    e.setTimeScale(scale);
    e.setListener(listener);
    // a hidden tab goes quiet unless the Audio setting "mute when the tab is hidden" is off
    document.addEventListener('visibilitychange', () => (!document.hidden || audioFlag('muteHidden')) && e.visibility(document.hidden));
    engine = e;
    ambienceWas = audioFlag('ambienceOn');
    onAudioSettings(syncAmbience);
    onAudioSettings(() => (lastSettings = readAudioSettings().volume));
    if (DEBUG() || navigator.webdriver) onAudioSettings(() => setTimeout(() => console.info('[wizwar.audio.gains]', JSON.stringify(audioDebug())), 300));
    e.setMusicIntensity(intensity, 0);
    if (wantMusic && !mutedAll) e.playMusic(wantMusic.id, wantMusic.o);
    if (!mutedAll && audioFlag('ambienceOn')) for (const [id, o] of wantBeds) e.playBed(id, o);
    return e;
  });
}

/** Listens for the first gesture. Called once at startup (main.tsx); safe to call again. */
export function installAudio() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  mutedAll = mutedAll || defaultMuted();
  for (const g of GESTURES) window.addEventListener(g, unlock, { capture: true, passive: true });
  // a context made before any gesture starts suspended; the gesture only resumes it
  const make = () => {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx && !loading && !early) early = new Ctx({ latencyHint: 'interactive' });
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(make, { timeout: 5000 });
  else setTimeout(make, 1000);
}

/** Plays a sound effect sprite. `at` is a board position for positional sound. */
export function play(id: string, o?: PlayOptions): Promise<void> {
  return engine && !mutedAll ? engine.play(id, o) : Promise.resolve();
}

/** Plays a voiced line (see ./voiceLines.ts for the lookup). Null when audio is locked, muted or the line can't
 * load; the caption is shown either way. */
export function speak(files: Partial<Record<'webm' | 'm4a', string>>): Promise<SpokenLine | null> {
  return engine && !mutedAll ? engine.speakLine(files) : Promise.resolve(null);
}

export const music = {
  play(id: string, o?: MusicOptions) {
    wantMusic = { id, o };
    // muted (automation, ?audio=off) streams nothing
    if (!mutedAll) engine?.playMusic(id, o);
  },
  stop(fade?: number) {
    wantMusic = null;
    engine?.stopMusic(fade);
  },
  /** Adaptive intensity, 0 calm .. 1 tense: fades a gameplay track's tension layer in. */
  intensity(x: number) {
    if (x === intensity) return;
    intensity = x;
    engine?.setMusicIntensity(x);
  },
  /** The track wanted now (the Library's play/stop toggle). */
  current: () => wantMusic?.id ?? null,
};

/** Ambience beds (wiz-war-nzy.5): long loops on the ambience bus, positional when given a board position. */
export const ambience = {
  play(id: string, o?: BedOptions) {
    wantBeds.set(id, o ?? {});
    if (!mutedAll && audioFlag('ambienceOn')) engine?.playBed(id, o);
  },
  stop(id: string, fade?: number) {
    wantBeds.delete(id);
    engine?.stopBed(id, fade);
  },
  /** The beds wanted now. */
  current: () => [...wantBeds.keys()],
};

/** Silences everything (tests, automation). */
export function muteAll(on: boolean) {
  mutedAll = on;
  engine?.mixer.muteAll(on);
  if (on) {
    engine?.stopMusic(0.1);
    for (const id of engine?.bedIds() ?? []) engine?.stopBed(id, 0.1);
  } else {
    if (wantMusic) engine?.playMusic(wantMusic.id, wantMusic.o);
    if (audioFlag('ambienceOn')) for (const [id, o] of wantBeds) engine?.playBed(id, o);
  }
}

/** The Audio "ambience" setting: off stops the beds (nothing streams), on starts the wanted ones again. */
let ambienceWas: boolean | null = null;
function syncAmbience() {
  const on = audioFlag('ambienceOn');
  if (on === ambienceWas) return;
  ambienceWas = on;
  if (!engine || mutedAll) return;
  if (on) for (const [id, o] of wantBeds) engine.playBed(id, o);
  else for (const id of engine.bedIds()) engine.stopBed(id, 0.3);
}

/** The camera, for positional board sounds: call per frame (or when it moves) with the camera's listener. */
export function setListener(l: Listener | null) {
  listener = l;
  engine?.setListener(l);
}

/** Replay slow motion: sound effects follow the camera's time scale (1 = normal). */
export function setTimeScale(s: number) {
  scale = s;
  engine?.setTimeScale(s);
}

/** The mixer's bus gains and the context state, for the debug readout (?audiodebug=1) and e2e; null while locked. */
export function audioGains() {
  return engine ? { state: engine.ctx.state, muted: engine.mixer.muted, ...engine.mixer.gains() } : null;
}

const DEBUG = () => typeof location !== 'undefined' && new URLSearchParams(location.search).has('audiodebug');
let lastSettings: Record<Bus, number> | null = null;

/** The ?audiodebug readout (wiz-war-ki2u): context, bus gains, the last slider values the engine received, and every
 * streamed source with its context, routing and the level it puts into the graph. */
export function audioDebug() {
  if (!engine) return { engine: loading ? 'loading' : 'locked (tap anywhere)' };
  return {
    state: engine.ctx.state,
    rate: engine.ctx.sampleRate,
    mutedAll: engine.mixer.muted,
    gains: engine.mixer.gains(),
    settings: lastSettings,
    sources: engine.sources(),
  };
}

/** The engine once unlocked (the Library's audio test waits on it). */
export const audioReady = () => loading ?? Promise.resolve(null);

/** An AnalyserNode on a bus (master by default), for visualisers: null before audio is unlocked. Created on first use,
 * so it costs nothing otherwise; call releaseAnalyser with the same bus when done. */
export function getAnalyser(bus?: Bus): AnalyserNode | null {
  return engine?.analyser(bus) ?? null;
}
export function releaseAnalyser(bus?: Bus) {
  engine?.releaseAnalyser(bus);
}

/** The playing music track's position (seconds), or null (nothing playing, muted, or not unlocked). */
export const musicTime = () => (mutedAll ? null : (engine?.musicTime() ?? null));
/** Jumps the playing music track to `t` seconds. */
export const seekMusic = (t: number) => engine?.seekMusic(t);

export function useSound() {
  return useMemo(() => ({ play, music, muteAll, setListener, setTimeScale }), []);
}
