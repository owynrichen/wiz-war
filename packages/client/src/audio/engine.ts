// The audio engine (wiz-war-nzy.1), loaded only after the first user gesture (see ./index.ts): lazy, cached sound
// loading (decoded once), SFX sprite sheets, positional board sounds, voice with ducking, streamed music with
// crossfades, and the replay time scale. Sounds that fail to load are logged once and then stay silent.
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
}
interface Catalogue {
  sheets: Record<string, Sheet>;
  music: Record<string, Track>;
}
const CAT = catalogue as unknown as Catalogue;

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

const url = (path: string) => encodeURI(`/${path}`);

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
  private music: { el: HTMLAudioElement; gain: GainNode; id: string } | null = null;
  private canPlay: (mime: string) => string;

  constructor(
    readonly ctx: AudioContext,
    private fetcher: typeof fetch = (...a) => fetch(...a),
  ) {
    this.mixer = new Mixer(ctx, readAudioSettings());
    onAudioSettings(() => this.mixer.setSettings(readAudioSettings()));
    const probe = typeof document !== 'undefined' ? document.createElement('audio') : null;
    this.canPlay = (m) => probe?.canPlayType(m) ?? '';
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
    const file = t && pickFile(t.files, this.canPlay);
    if (!file) {
      if (t) this.fail(id, id, 'no playable format');
      this.stopMusic(o.fade);
      return;
    }
    const fade = o.fade ?? 1.5;
    const el = new Audio(url(file));
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    // HTMLMediaElement loops are gapless for Opus/AAC encoded with proper priming; tracks are cut at loop points
    el.loop = o.loop ?? t.loop ?? true;
    el.onerror = () => this.fail(id, file, el.error?.message ?? 'media error');
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    this.ctx.createMediaElementSource(el).connect(gain);
    gain.connect(this.mixer.input('music'));
    this.stopMusic(fade);
    gain.gain.setTargetAtTime(1, this.ctx.currentTime, fade / 3);
    el.play().catch((e) => this.fail(id, file, e));
    this.music = { el, gain, id };
  }

  stopMusic(fade = 1.5) {
    const m = this.music;
    if (!m) return;
    this.music = null;
    m.gain.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3);
    setTimeout(
      () => {
        m.el.pause();
        m.el.removeAttribute('src');
        m.gain.disconnect();
      },
      fade * 1000 + 200,
    );
  }

  /** Page hidden: suspend everything; visible again: resume. */
  visibility(hidden: boolean) {
    if (hidden) {
      this.music?.el.pause();
      void this.ctx.suspend();
    } else {
      void this.ctx.resume();
      void this.music?.el.play().catch(() => {});
    }
  }
}
