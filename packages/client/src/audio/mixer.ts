// The mixer (wiz-war-nzy.1): master, music, sfx, voice and ambience buses, each a GainNode set from the audio
// settings (volume x not muted), plus a duck stage on music and ambience that drops while any voice line plays.
import { BUSES, type AudioSettings, type Bus } from './audioSettings';

/** Music and ambience level while a voice line plays. */
export const DUCK_LEVEL = 0.3;
/** Time constants (seconds) for the duck going down and coming back. */
export const DUCK_ATTACK = 0.08;
export const DUCK_RELEASE = 0.4;
/** Smoothing for volume changes, so sliders don't click. */
const VOLUME_SMOOTH = 0.03;

const DUCKED: readonly Bus[] = ['music', 'ambience'];

/** Just the parts of AudioContext the mixer uses (a fake one is enough in tests). */
export type MixContext = Pick<BaseAudioContext, 'createGain' | 'currentTime' | 'destination'>;

export function busGain(s: AudioSettings, bus: Bus, mutedAll = false): number {
  if (mutedAll || s.muted[bus]) return 0;
  return s.volume[bus];
}

export class Mixer {
  readonly buses: Record<Bus, GainNode>;
  readonly duck: Partial<Record<Bus, GainNode>> = {};
  private voices = 0;
  private settings: AudioSettings;
  private mutedAll = false;

  constructor(
    private ctx: MixContext,
    settings: AudioSettings,
  ) {
    this.settings = settings;
    const g = () => ctx.createGain();
    this.buses = Object.fromEntries(BUSES.map((b) => [b, g()])) as Record<Bus, GainNode>;
    this.buses.master.connect(ctx.destination);
    for (const b of BUSES) {
      if (b === 'master') continue;
      if (DUCKED.includes(b)) {
        const d = g();
        this.duck[b] = d;
        this.buses[b].connect(d);
        d.connect(this.buses.master);
      } else this.buses[b].connect(this.buses.master);
    }
    this.apply(true);
  }

  /** The node a sound on `bus` connects to. */
  input(bus: Bus): AudioNode {
    return this.buses[bus];
  }

  setSettings(s: AudioSettings) {
    this.settings = s;
    this.apply();
  }

  muteAll(on: boolean) {
    this.mutedAll = on;
    this.apply(true);
  }

  get muted() {
    return this.mutedAll;
  }

  private apply(now = false) {
    for (const b of BUSES) {
      const v = busGain(this.settings, b, b === 'master' && this.mutedAll);
      const p = this.buses[b].gain;
      if (now) {
        p.cancelScheduledValues(0);
        p.value = v;
      } else {
        const t = this.ctx.currentTime;
        // WebKit can leave a bare setTargetAtTime unapplied (a stalled or interrupted context clock): anchor the
        // ramp with an explicit event and settle on the exact value afterwards (wiz-war-ki2u)
        p.cancelScheduledValues(t);
        p.setValueAtTime(p.value, t);
        p.setTargetAtTime(v, t, VOLUME_SMOOTH);
        this.settle(b, v);
      }
    }
  }

  private timers: Partial<Record<Bus, ReturnType<typeof setTimeout>>> = {};
  private settle(b: Bus, v: number) {
    if (typeof setTimeout === 'undefined') return;
    clearTimeout(this.timers[b]);
    this.timers[b] = setTimeout(
      () => {
        const p = this.buses[b].gain;
        p.cancelScheduledValues(0);
        p.value = v;
      },
      VOLUME_SMOOTH * 1000 * 6,
    );
  }

  /** The bus gain values now (the debug readout, e2e). */
  gains(): Record<Bus, number> {
    return Object.fromEntries(BUSES.map((b) => [b, this.buses[b].gain.value])) as Record<Bus, number>;
  }

  /** A voice line started: music and ambience duck until every voice has ended. Returns the matching end. */
  voiceStart(): () => void {
    this.voices++;
    if (this.voices === 1) this.setDuck(DUCK_LEVEL, DUCK_ATTACK);
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.voices--;
      if (this.voices === 0) this.setDuck(1, DUCK_RELEASE);
    };
  }

  get ducking() {
    return this.voices > 0;
  }

  private setDuck(level: number, tau: number) {
    for (const d of Object.values(this.duck)) {
      d.gain.cancelScheduledValues(this.ctx.currentTime);
      d.gain.setTargetAtTime(level, this.ctx.currentTime, tau);
    }
  }
}
