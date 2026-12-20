// The audio engine (wiz-war-nzy.1), loaded only after the first user gesture (see ./index.ts): lazy, cached sound
// loading (decoded once), SFX sprite sheets, positional board sounds, voice with ducking, streamed music with
// crossfades, and the replay time scale. Sounds that fail to load are logged once and then stay silent.
import { assetUrl } from '@wizwar/engine/src/art.js';
import { warn } from '../telemetry';
import { onAudioSettings, readAudioSettings, type Bus } from './audioSettings';
import { Mixer } from './mixer';
import { spatialize, type Listener, type V3 } from './spatial';
import catalogue from '../../../../data/audio/sounds.json';

export interface PlayOptions {
  /** board position (world units); pans and attenuates relative to the camera */
  at?: V3;
  /** 0..1, on top of the bus volume */
  volume?: number;
  /** playback rate (pitch); multiplied by the time scale */
  rate?: number;
  /** override the sheet's bus (the Library's audio test) */
  bus?: Bus;
  /** start this many seconds from now (an effect's impact) */
  delay?: number;
  /** loop the sprite for this many seconds (a projectile's travel), fading out at the end */
  loop?: number;
}

export interface BedOptions {
  /** board position (world units): pans and attenuates with the camera, like a board sound */
  at?: V3;
  /** 0..1, on top of the ambience bus volume */
  volume?: number;
  /** fade seconds (default 2) */
  fade?: number;
}

export interface MusicOptions {
  /** crossfade seconds (default 1.5) */
  fade?: number;
  loop?: boolean;
}

type Files = Partial<Record<'webm' | 'm4a' | 'ogg' | 'mp3' | 'wav', string>>;
interface Sheet {
  bus: Bus;
  files: Files;
  offsets: string;
}
interface Track {
  files: Files;
  loop?: boolean;
  /** a tension layer cut to the same length, played in sync and faded in by setMusicIntensity */
  layer?: string;
}
interface Catalogue {
  sheets: Record<string, Sheet>;
  music: Record<string, Track>;
  /** long looping beds on the ambience bus, streamed like music (wiz-war-nzy.5) */
  ambience?: Record<string, Track>;
  /** the bed for each sector colour */
  sectorBeds?: Record<string, string>;
}
const CAT = catalogue as unknown as Catalogue;
/** The sound catalogue (sheets and music tracks), for the Library's visualisers. */
export const audioCatalogue: Readonly<Catalogue> = CAT;

/** Formats in order of preference, with the MIME type canPlayType is asked about. */
export const FORMATS: [keyof Files, string][] = [
  ['webm', 'audio/webm; codecs="opus"'],
  ['m4a', 'audio/mp4; codecs="mp4a.40.2"'],
  ['ogg', 'audio/ogg; codecs="vorbis"'],
  ['mp3', 'audio/mpeg'],
  ['wav', 'audio/wav'],
];

/** The best file this browser can play, or null. */
export function pickFile(files: Files, canPlay: (mime: string) => string): string | null {
  for (const [ext, mime] of FORMATS) if (files[ext] && canPlay(mime) !== '') return files[ext]!;
  return null;
}

/** Apple's WebKit (every iOS browser, macOS Safari). */
export const isAppleWebKit = (nav: { vendor?: string; userAgent?: string } | undefined = typeof navigator === 'undefined' ? undefined : navigator) =>
  !!nav && (nav.vendor === 'Apple Computer, Inc.' || /iP(hone|ad|od)/.test(nav.userAgent ?? ''));

/** The file a streamed track (music, beds) plays through a MediaElementSource. Apple WebKit plays WebM with its own
 * renderer, which has no audio tap: a MediaElementSource on it gets nothing and the element plays straight to the
 * speaker, past every gain node, so the volume sliders did nothing on iPhone (wiz-war-ki2u). AAC goes through the
 * tapped player there; with no such file the track stays silent rather than playing past the sliders. */
export function pickStream(files: Files, canPlay: (mime: string) => string, appleWebKit = isAppleWebKit()): string | null {
  if (!appleWebKit) return pickFile(files, canPlay);
  const { webm: _w, ogg: _o, ...tapped } = files;
  return pickFile(tapped, canPlay);
}

/** One streamed source, for the ?audiodebug readout. */
export interface SourceInfo {
  kind: 'music' | 'layer' | 'bed';
  id: string;
  /** the file's extension */
  format: string;
  /** which context the source node is on (1 = the engine's own) */
  ctx: number;
  connected: boolean;
  paused: boolean;
  t: number;
  /** peak level reaching the graph from this source, 0..1 (0 while it plays = it bypasses the graph) */
  level: number;
}

const url = assetUrl;

interface Voice {
  el: HTMLAudioElement;
  gain: GainNode;
  /** the MediaElementSource, its context and a level probe (debug) */
  src?: MediaElementAudioSourceNode;
  probe?: AnalyserNode;
  file?: string;
}
interface Bed extends Voice {
  pan: StereoPannerNode | null;
  at?: V3;
  volume: number;
}
interface Playing extends Voice {
  id: string;
  layer: Voice | null;
}

/** How loud the base and tension layers are at an intensity (0 calm .. 1 tense): the base dips a little, subtly. */
export function layerGains(x: number): [number, number] {
  const k = Math.max(0, Math.min(1, x));
  return [1 - 0.45 * k, 0.9 * k];
}

/** What the watchdog sees of a streamed track (wiz-war-7pa). */
export interface TrackHealth {
  paused: boolean;
  ended: boolean;
  /** a looping track (a stinger that ended is done, not stopped) */
  loop: boolean;
  /** the element has a media error */
  error: boolean;
  /** HTMLMediaElement.readyState */
  readyState: number;
  /** seconds the playhead hasn't moved while it should be playing */
  stuckFor: number;
}
/** How long a playing track may sit without its playhead moving before it's reloaded. */
export const STUCK_SECONDS = 8;
/** How often the watchdog looks (ms). */
export const WATCHDOG_MS = 2000;
/** The first watchdog restart waits this long after the last one, doubling each time up to RELOAD_MAX_MS. */
export const RELOAD_BASE_MS = 4000;
export const RELOAD_MAX_MS = 60000;
/** Playing this long without a restart resets the back-off. */
export const HEALTHY_RESET_MS = 60000;

/** The browser refused play() for want of a user gesture (iOS Safari's autoplay policy, wiz-war-dom). */
export const isPolicyBlock = (e: unknown) => (e as { name?: string } | null)?.name === 'NotAllowedError';

/** Milliseconds to wait before the next watchdog restart after `n` restarts. */
export const reloadDelay = (n: number) => Math.min(RELOAD_MAX_MS, RELOAD_BASE_MS * 2 ** n);

/** What a track that should be playing needs: nothing, the context resumed, play() again, or a fresh element.
 * `ctx` is the AudioContext state ('interrupted' is iOS Safari after a call or a Siri prompt). */
export function musicAction(h: TrackHealth, ctx: string, hidden: boolean, blocked = false): 'ok' | 'resume' | 'play' | 'reload' {
  // the page asked for quiet (hidden tab with "mute when hidden"), or the browser paused us until a gesture: leave it be
  if (hidden || blocked) return 'ok';
  if (ctx !== 'running' && ctx !== 'closed') return 'resume';
  if (h.error) return 'reload';
  if (h.ended) return h.loop ? 'play' : 'ok';
  if (h.paused) return 'play';
  // still loading (HAVE_FUTURE_DATA not reached) counts as stuck too: a stalled stream never recovers on its own
  if (h.stuckFor >= STUCK_SECONDS) return 'reload';
  return 'ok';
}

/** Seconds of drift between a layer and its base before it is nudged back. */
const DRIFT = 0.06;

/** A voiced line that is playing: `time()` is seconds since it started (null once stopped), for lip sync. */
export interface SpokenLine {
  duration: number;
  time(): number | null;
  stop(): void;
  done: Promise<void>;
}

interface Loaded {
  buffer: AudioBuffer;
  sprites: Record<string, [number, number]>;
  bus: Bus;
}

export class AudioEngine {
  readonly mixer: Mixer;
  private sheets = new Map<string, Promise<Loaded | null>>();
  private index: Promise<Map<string, string>> | null = null;
  private failed = new Set<string>();
  private live = new Set<{ src: AudioBufferSourceNode; rate: number }>();
  private listener: Listener | null = null;
  private scale = 1;
  private music: Playing | null = null;
  private beds = new Map<string, Bed>();
  private intensity = 0;
  private canPlay: (mime: string) => string;
  private taps = new Map<Bus, { node: AnalyserNode; users: number }>();
  /** suspended for a hidden page: the watchdog leaves things paused */
  private hidden = false;
  private watch: ReturnType<typeof setInterval> | null = null;
  private progress = new WeakMap<HTMLAudioElement, { t: number; at: number }>();
  private reloads = 0;
  private nextReload = 0;
  private lastReload = 0;
  /** play() was refused by the autoplay policy: wait for the next user gesture (wiz-war-dom) */
  private blocked = false;
  private unhookGesture: (() => void) | null = null;

  constructor(
    readonly ctx: AudioContext,
    private fetcher: typeof fetch = (...a) => fetch(...a),
  ) {
    this.mixer = new Mixer(ctx, readAudioSettings());
    onAudioSettings(() => this.mixer.setSettings(readAudioSettings()));
    const probe = typeof document !== 'undefined' ? document.createElement('audio') : null;
    this.canPlay = (m) => probe?.canPlayType(m) ?? '';
    // iOS Safari interrupts the context (a call, Siri, the lock screen) and doesn't resume it by itself
    ctx.onstatechange = () => {
      if (!this.hidden && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
    };
  }

  /** Starts an element; a policy refusal parks the engine until the next gesture instead of counting as a failure. */
  private start(el: HTMLAudioElement, id?: string, file?: string) {
    el.play().catch((e) => {
      if (isPolicyBlock(e)) this.block();
      else if (id && file) this.fail(id, file, e);
    });
  }

  /** Whether audio is waiting for a user gesture (the autoplay policy refused it). */
  get waitingForGesture() {
    return this.blocked;
  }

  private block() {
    if (this.blocked) return;
    this.blocked = true;
    warn('wizwar.client.audio.blocked', 'audio is waiting for a tap (autoplay policy)', {});
    if (typeof window === 'undefined' || this.unhookGesture) return;
    const kinds = ['pointerdown', 'touchend', 'keydown'] as const;
    const on = () => this.gesture();
    for (const k of kinds) window.addEventListener(k, on, { capture: true, passive: true });
    this.unhookGesture = () => {
      for (const k of kinds) window.removeEventListener(k, on, { capture: true });
      this.unhookGesture = null;
    };
  }

  /** The next user gesture after a policy refusal: resume once (public for tests). */
  gesture() {
    this.unhookGesture?.();
    if (!this.blocked) return;
    this.blocked = false;
    if (this.hidden) return;
    void this.ctx.resume().catch(() => {});
    const m = this.music;
    for (const el of [m?.el, m?.layer?.el, ...[...this.beds.values()].map((b) => b.el)]) {
      if (el && el.paused && !(el.ended && !el.loop)) this.start(el);
    }
  }

  /** The watchdog (wiz-war-7pa): music and beds that should be playing but aren't are started again. */
  private ensureWatchdog() {
    if (this.watch || typeof setInterval === 'undefined') return;
    this.watch = setInterval(() => this.check(), WATCHDOG_MS);
  }

  private health(el: HTMLAudioElement, now: number): TrackHealth {
    const p = this.progress.get(el);
    let stuckFor = 0;
    // a context that isn't running (iOS interrupts it) freezes the playhead: that isn't a stuck stream
    if (!p || p.t !== el.currentTime || el.paused || this.ctx.state !== 'running') this.progress.set(el, { t: el.currentTime, at: now });
    else stuckFor = (now - p.at) / 1000;
    return { paused: el.paused, ended: el.ended, loop: el.loop, error: !!el.error, readyState: el.readyState, stuckFor };
  }

  /** One watchdog pass (public for tests). `now` is ms. */
  check(now = Date.now()) {
    const m = this.music;
    const els: [HTMLAudioElement, () => void][] = [];
    if (m) {
      els.push([m.el, () => this.reloadMusic()]);
      if (m.layer) els.push([m.layer.el, () => this.reloadMusic()]);
    }
    for (const [id, b] of this.beds) els.push([b.el, () => this.reloadBed(id)]);
    if (!els.length) {
      if (this.watch) clearInterval(this.watch);
      this.watch = null;
      return;
    }
    let reload: (() => void) | null = null;
    for (const [el, re] of els) {
      const a = musicAction(this.health(el, now), this.ctx.state, this.hidden, this.blocked);
      if (a === 'resume') void this.ctx.resume().catch(() => {});
      else if (a === 'play') {
        if (el.ended) el.currentTime = 0;
        this.start(el);
      } else if (a === 'reload') reload ??= re;
    }
    if (!reload) {
      if (this.reloads && now - this.lastReload >= HEALTHY_RESET_MS) this.reloads = 0;
      return;
    }
    if (now < this.nextReload) return;
    this.reloads++;
    this.lastReload = now;
    this.nextReload = now + reloadDelay(this.reloads);
    warn('wizwar.client.audio.restart', 'music restarted by the watchdog', {
      'wizwar.audio.restarts': this.reloads,
      'wizwar.audio.ctx': this.ctx.state,
      'wizwar.audio.ready': this.music?.el.readyState ?? -1,
      'wizwar.audio.paused': this.music?.el.paused ?? false,
      'wizwar.audio.time': this.music?.el.currentTime ?? -1,
    });
    reload();
  }

  private reloadMusic() {
    const m = this.music;
    if (!m) return;
    const at = m.el.currentTime || 0;
    const d = m.el.duration;
    this.stopMusic(0.2);
    this.playMusic(m.id, { fade: 0.5, loop: m.el.loop });
    // back where it was, unless that is where it stuck again, or the last moments before the loop point: a stream
    // frozen there froze again after the same seek, restart after restart (wiz-war-wb9)
    const nearEnd = Number.isFinite(d) && at > d - 2;
    if (Number.isFinite(at) && at > 0 && !nearEnd && this.reloads < 2) this.seekMusic(at);
  }

  private reloadBed(id: string) {
    const b = this.beds.get(id);
    if (!b) return;
    this.stopBed(id, 0.2);
    this.playBed(id, { at: b.at, volume: b.volume, fade: 0.5 });
  }

  private fail(id: string, file: string, err: unknown) {
    if (this.failed.has(file)) return;
    this.failed.add(file);
    warn('wizwar.client.asset.failed', `sound ${id} failed to load`, { 'wizwar.asset.kind': 'audio', 'wizwar.asset.id': id, 'wizwar.reason': String(err).slice(0, 120) });
  }

  /** Which sheet each sprite id is on (the small offsets files, fetched once). */
  private spriteIndex() {
    return (this.index ??= Promise.all(
      Object.entries(CAT.sheets).map(async ([sheet, s]) => {
        try {
          const r = await this.fetcher(url(s.offsets));
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const j = (await r.json()) as { sprites: Record<string, [number, number]> };
          return [sheet, j.sprites] as const;
        } catch (e) {
          this.fail(sheet, s.offsets, e);
          return [sheet, {}] as const;
        }
      }),
    ).then((all) => {
      const m = new Map<string, string>();
      for (const [sheet, sprites] of all) for (const id of Object.keys(sprites)) m.set(id, sheet);
      return m;
    }));
  }

  /** Loads (once) and decodes (once) a sheet. */
  load(sheet: string): Promise<Loaded | null> {
    let p = this.sheets.get(sheet);
    if (p) return p;
    const s = CAT.sheets[sheet];
    p = (async () => {
      if (!s) return null;
      const file = pickFile(s.files, this.canPlay);
      if (!file) {
        this.fail(sheet, sheet, 'no playable format');
        return null;
      }
      try {
        const [r, offsets] = await Promise.all([this.fetcher(url(file)), this.fetcher(url(s.offsets)).then((o) => o.json() as Promise<{ sprites: Record<string, [number, number]> }>)]);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const buffer = await this.ctx.decodeAudioData(await r.arrayBuffer());
        return { buffer, sprites: offsets.sprites, bus: s.bus };
      } catch (e) {
        this.fail(sheet, file, e);
        return null;
      }
    })();
    this.sheets.set(sheet, p);
    return p;
  }

  /** Plays a sprite. Resolves when it ends (immediately if it couldn't play). */
  async play(id: string, o: PlayOptions = {}): Promise<void> {
    const sheet = (await this.spriteIndex()).get(id);
    if (!sheet) return;
    const l = await this.load(sheet);
    const sp = l?.sprites[id];
    if (!l || !sp) return;
    const { ctx } = this;
    const src = ctx.createBufferSource();
    src.buffer = l.buffer;
    const rate = o.rate ?? 1;
    src.playbackRate.value = rate * this.scale;
    const gain = ctx.createGain();
    let g = o.volume ?? 1;
    let node: AudioNode = src;
    if (o.at && this.listener) {
      const s = spatialize(o.at, this.listener);
      g *= s.gain;
      if (ctx.createStereoPanner) {
        const pan = ctx.createStereoPanner();
        pan.pan.value = s.pan;
        node.connect(pan);
        node = pan;
      }
    }
    gain.gain.value = g;
    const when = o.delay ? ctx.currentTime + o.delay : 0;
    if (o.loop) {
      src.loop = true;
      src.loopStart = sp[0];
      src.loopEnd = sp[0] + sp[1];
      const end = (when || ctx.currentTime) + o.loop;
      gain.gain.setValueAtTime(g, Math.max(when, end - 0.08));
      gain.gain.linearRampToValueAtTime(0, end);
    }
    node.connect(gain);
    const bus = o.bus ?? l.bus;
    gain.connect(this.mixer.input(bus));
    const entry = { src, rate };
    this.live.add(entry);
    const endVoice = bus === 'voice' ? this.mixer.voiceStart() : null;
    return new Promise((resolve) => {
      src.onended = () => {
        this.live.delete(entry);
        endVoice?.();
        gain.disconnect();
        resolve();
      };
      src.start(when, sp[0], o.loop ?? sp[1]);
    });
  }

  setListener(l: Listener | null) {
    this.listener = l;
    for (const b of this.beds.values()) this.placeBed(b, 0.3);
  }

  /** Pans and levels a positional bed for the current listener (unplaced beds sit at their volume, centred). */
  private placeBed(b: Bed, glide: number) {
    const s = b.at && this.listener ? spatialize(b.at, this.listener) : { pan: 0, gain: 1 };
    const t = this.ctx.currentTime;
    b.gain.gain.setTargetAtTime(b.volume * s.gain, t, glide / 3);
    b.pan?.pan.setTargetAtTime(s.pan, t, glide / 3);
  }

  /** Starts (or moves, or re-levels) a looping ambience bed, streamed on the ambience bus and faded in. */
  playBed(id: string, o: BedOptions = {}) {
    const fade = o.fade ?? 2;
    const old = this.beds.get(id);
    if (old) {
      old.at = o.at;
      old.volume = o.volume ?? 1;
      this.placeBed(old, fade);
      return;
    }
    const t = CAT.ambience?.[id];
    const file = t && pickStream(t.files, this.canPlay);
    if (!file) {
      if (t) this.fail(id, id, 'no playable format');
      return;
    }
    const el = new Audio(url(file));
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.loop = true;
    el.onerror = () => this.fail(id, file, el.error?.message ?? 'media error');
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    const src = this.ctx.createMediaElementSource(el);
    let node: AudioNode = src;
    const pan = o.at && this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    if (pan) {
      node.connect(pan);
      node = pan;
    }
    node.connect(gain);
    gain.connect(this.mixer.input('ambience'));
    const b: Bed = { el, gain, pan, at: o.at, volume: o.volume ?? 1, src, file, probe: this.probe(src) };
    this.beds.set(id, b);
    this.placeBed(b, fade);
    this.start(el, id, file);
    this.ensureWatchdog();
  }

  /** Fades a bed out and releases it. */
  stopBed(id: string, fade = 2) {
    const b = this.beds.get(id);
    if (!b) return;
    this.beds.delete(id);
    b.gain.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3);
    setTimeout(
      () => {
        b.el.pause();
        b.el.removeAttribute('src');
        b.gain.disconnect();
      },
      fade * 1000 + 200,
    );
  }

  /** The beds playing now. */
  bedIds(): string[] {
    return [...this.beds.keys()];
  }

  private lines = new Map<string, Promise<AudioBuffer | null>>();
  private speaking: SpokenLine | null = null;

  /** Plays one voiced line (a tutorial guide line) on the voice bus, ducking music and ambience. One line at a
   * time: a new line stops the previous one. Resolves to a handle once it starts, or null if it can't play. */
  async speakLine(files: Partial<Record<'webm' | 'm4a', string>>): Promise<SpokenLine | null> {
    const file = pickFile(files, this.canPlay);
    if (!file) return null;
    let p = this.lines.get(file);
    if (!p) {
      p = (async () => {
        try {
          const r = await this.fetcher(url(file));
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return await this.ctx.decodeAudioData(await r.arrayBuffer());
        } catch (e) {
          this.fail(file, file, e);
          return null;
        }
      })();
      this.lines.set(file, p);
    }
    const buffer = await p;
    if (!buffer) return null;
    this.speaking?.stop();
    const { ctx } = this;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.mixer.input('voice'));
    const endVoice = this.mixer.voiceStart();
    const started = ctx.currentTime;
    let stopped = false;
    const done = new Promise<void>((resolve) => {
      src.onended = () => {
        endVoice();
        src.disconnect();
        if (this.speaking === handle) this.speaking = null;
        resolve();
      };
    });
    const handle: SpokenLine = {
      duration: buffer.duration,
      time: () => (stopped ? null : Math.min(buffer.duration, ctx.currentTime - started)),
      stop: () => {
        if (stopped) return;
        stopped = true;
        try {
          src.stop();
        } catch {
          /* not started */
        }
      },
      done,
    };
    this.speaking = handle;
    src.start();
    return handle;
  }

  /** Replay slow motion: SFX (playing and new) follow the camera's time scale. */
  setTimeScale(s: number) {
    this.scale = Math.max(0.0625, s);
    for (const e of this.live) e.src.playbackRate.setTargetAtTime(e.rate * this.scale, this.ctx.currentTime, 0.05);
  }

  /** Streams a music track (HTMLAudioElement -> MediaElementSource), crossfading from the current one. */
  playMusic(id: string, o: MusicOptions = {}) {
    if (this.music?.id === id) return;
    const t = CAT.music[id];
    const file = t && pickStream(t.files, this.canPlay);
    if (!file) {
      if (t) this.fail(id, id, 'no playable format');
      this.stopMusic(o.fade);
      return;
    }
    const fade = o.fade ?? 1.5;
    const loop = o.loop ?? t.loop ?? true;
    this.stopMusic(fade);
    const [g0, g1] = layerGains(this.intensity);
    const base = this.voice(id, file, loop, g0, fade);
    const lt = t.layer ? CAT.music[t.layer] : undefined;
    const lfile = lt && pickStream(lt.files, this.canPlay);
    const layer = lfile ? this.voice(t.layer!, lfile, loop, g1, fade) : null;
    const m: Playing = { ...base, id, layer };
    if (layer) {
      // keep the layer on the base's clock (both are cut to the same length)
      const sync = () => {
        if (this.music !== m) return;
        if (Math.abs(layer.el.currentTime - base.el.currentTime) > DRIFT) layer.el.currentTime = base.el.currentTime;
      };
      base.el.addEventListener('timeupdate', sync);
      base.el.addEventListener('playing', sync);
    }
    // a loop the browser didn't honour (a stream without range support ends instead): go round again
    for (const v of [base, layer]) {
      if (!v || !loop) continue;
      v.el.addEventListener('ended', () => {
        if (this.music !== m) return;
        v.el.currentTime = 0;
        this.start(v.el);
      });
    }
    this.music = m;
    this.ensureWatchdog();
  }

  private voice(id: string, file: string, loop: boolean, level: number, fade: number): Voice {
    const el = new Audio(url(file));
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    // HTMLMediaElement loops are gapless for Opus/AAC encoded with proper priming; tracks are cut at loop points
    el.loop = loop;
    el.onerror = () => this.fail(id, file, el.error?.message ?? 'media error');
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    const src = this.ctx.createMediaElementSource(el);
    src.connect(gain);
    gain.connect(this.mixer.input('music'));
    gain.gain.setTargetAtTime(level, this.ctx.currentTime, fade / 3);
    this.start(el, id, file);
    return { el, gain, src, file, probe: this.probe(src) };
  }

  /** ?audiodebug: a level meter on a source, before any gain (none otherwise). */
  private probe(src: AudioNode): AnalyserNode | undefined {
    if (!AudioEngine.debug || !this.ctx.createAnalyser) return undefined;
    const a = this.ctx.createAnalyser();
    a.fftSize = 256;
    src.connect(a);
    return a;
  }

  /** Probes new sources (the ?audiodebug readout). */
  static debug = false;

  /** Every streamed source now: its context, whether it feeds the graph, and the level it puts into it. */
  sources(): SourceInfo[] {
    const out: SourceInfo[] = [];
    const add = (kind: SourceInfo['kind'], id: string, v: Voice | undefined | null) => {
      if (!v) return;
      let level = -1;
      if (v.probe) {
        const d = new Float32Array(v.probe.fftSize);
        v.probe.getFloatTimeDomainData(d);
        level = 0;
        for (const x of d) level = Math.max(level, Math.abs(x));
      }
      out.push({
        kind,
        id,
        format: (v.file ?? '').split('.').pop() ?? '',
        ctx: v.src ? (v.src.context === this.ctx ? 1 : 2) : 0,
        connected: !!v.src && v.src.numberOfOutputs > 0 && v.gain.context === this.ctx,
        paused: v.el.paused,
        t: Math.round(v.el.currentTime * 10) / 10,
        level: Math.round(level * 1000) / 1000,
      });
    };
    add('music', this.music?.id ?? '', this.music);
    add('layer', this.music?.id ?? '', this.music?.layer);
    for (const [id, b] of this.beds) add('bed', id, b);
    return out;
  }

  /** Adaptive music: 0 calm .. 1 tense; crossfades the playing track's tension layer in or out. */
  setMusicIntensity(x: number, fade = 3) {
    this.intensity = Math.max(0, Math.min(1, x));
    const m = this.music;
    if (!m?.layer) return;
    const [g0, g1] = layerGains(this.intensity);
    m.gain.gain.setTargetAtTime(g0, this.ctx.currentTime, fade / 3);
    m.layer.gain.gain.setTargetAtTime(g1, this.ctx.currentTime, fade / 3);
  }

  stopMusic(fade = 1.5) {
    const m = this.music;
    if (!m) return;
    this.music = null;
    for (const v of [m, m.layer]) {
      if (!v) continue;
      v.gain.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3);
      setTimeout(
        () => {
          v.el.pause();
          v.el.removeAttribute('src');
          v.gain.disconnect();
        },
        fade * 1000 + 200,
      );
    }
  }

  /** An AnalyserNode tapping a bus (master by default), created on first use; release it when done. */
  analyser(bus: Bus = 'master'): AnalyserNode {
    let tap = this.taps.get(bus);
    if (!tap) {
      const node = this.ctx.createAnalyser();
      node.fftSize = 2048;
      node.smoothingTimeConstant = 0.6;
      this.mixer.buses[bus].connect(node);
      tap = { node, users: 0 };
      this.taps.set(bus, tap);
    }
    tap.users++;
    return tap.node;
  }

  releaseAnalyser(bus: Bus = 'master') {
    const tap = this.taps.get(bus);
    if (!tap || --tap.users > 0) return;
    this.mixer.buses[bus].disconnect(tap.node);
    this.taps.delete(bus);
  }

  /** The playing track's position and length (seconds), or null. */
  musicTime(): { id: string; t: number; duration: number } | null {
    const m = this.music;
    return m ? { id: m.id, t: m.el.currentTime, duration: m.el.duration } : null;
  }

  /** Jumps the playing track (and its tension layer) to `t` seconds. */
  seekMusic(t: number) {
    const m = this.music;
    if (!m) return;
    m.el.currentTime = t;
    if (m.layer) m.layer.el.currentTime = t;
  }

  /** Page hidden: suspend everything; visible again: resume. */
  visibility(hidden: boolean) {
    this.hidden = hidden;
    if (hidden) {
      this.music?.el.pause();
      this.music?.layer?.el.pause();
      for (const b of this.beds.values()) b.el.pause();
      void this.ctx.suspend();
    } else {
      void this.ctx.resume().catch(() => {});
      if (this.blocked) return;
      if (this.music) this.start(this.music.el);
      if (this.music?.layer) this.start(this.music.layer.el);
      for (const b of this.beds.values()) this.start(b.el);
    }
  }
}
