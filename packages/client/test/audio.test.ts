import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUDIO_DEFAULTS, readAudioSettings, setSettingsSource } from '../src/audio/audioSettings';
import { busGain, DUCK_LEVEL, Mixer, type MixContext } from '../src/audio/mixer';
import { listenerFromMatrix, listenerSync, MAX_PAN, MIN_GAIN, spatialize, type Listener } from '../src/audio/spatial';
import { AudioEngine, musicAction, pickFile, pickStream, reloadDelay, RELOAD_MAX_MS, STUCK_SECONDS, type TrackHealth } from '../src/audio/engine';
import catalogue from '../../../data/audio/sounds.json';

/** A fake AudioParam that settles instantly, so tests read the target. */
class Param {
  value = 1;
  setTargetAtTime(v: number) {
    this.value = v;
  }
  cancelScheduledValues() {}
  setValueAtTime(v: number) {
    this.value = v;
  }
}
class Node {
  out: unknown[] = [];
  connect(n: unknown) {
    this.out.push(n);
    return n;
  }
  disconnect() {
    this.out = [];
  }
}
class Gain extends Node {
  gain = new Param();
}
class Source extends Node {
  buffer: unknown = null;
  playbackRate = new Param();
  onended: (() => void) | null = null;
  started: number[] = [];
  start(...a: number[]) {
    this.started = a;
  }
}
class Panner extends Node {
  pan = new Param();
}
function fakeCtx() {
  const sources: Source[] = [];
  const panners: Panner[] = [];
  const ctx = {
    currentTime: 0,
    destination: new Node(),
    createGain: () => new Gain(),
    createBufferSource: () => {
      const s = new Source();
      sources.push(s);
      return s;
    },
    createStereoPanner: () => {
      const p = new Panner();
      panners.push(p);
      return p;
    },
    decodeAudioData: vi.fn(async () => ({ duration: 1 })),
    suspend: vi.fn(async () => {}),
    resume: vi.fn(async () => {}),
  };
  return { ctx, sources, panners };
}

afterEach(() => setSettingsSource(null));

describe('audio settings adapter', () => {
  it('uses defaults until a store is wired, then reads audio.* keys', () => {
    expect(readAudioSettings()).toEqual(AUDIO_DEFAULTS);
    const store: Record<string, unknown> = { 'audio.music': 0.25, 'audio.sfxMuted': true, 'audio.voice': 7 };
    setSettingsSource({ get: (k) => store[k], subscribe: () => () => {} });
    const s = readAudioSettings();
    expect(s.volume.music).toBe(0.25);
    expect(s.muted.sfx).toBe(true);
    expect(s.volume.voice).toBe(1);
  });
});

describe('mixer', () => {
  it('sets each bus gain from volume and mute, and mute-all silences master', () => {
    const { ctx } = fakeCtx();
    const s = { volume: { ...AUDIO_DEFAULTS.volume, sfx: 0.5 }, muted: { ...AUDIO_DEFAULTS.muted, music: true } };
    const m = new Mixer(ctx as unknown as MixContext, s);
    expect(m.buses.sfx.gain.value).toBe(0.5);
    expect(m.buses.music.gain.value).toBe(0);
    expect(m.buses.master.gain.value).toBe(AUDIO_DEFAULTS.volume.master);
    m.muteAll(true);
    expect(m.buses.master.gain.value).toBe(0);
    m.muteAll(false);
    m.setSettings({ ...s, volume: { ...s.volume, sfx: 0.1 } });
    expect(m.buses.sfx.gain.value).toBe(0.1);
    expect(busGain(s, 'voice', true)).toBe(0);
  });

  it('each slider moves its own bus gain (and the settle timer lands the exact value)', async () => {
    vi.useFakeTimers();
    const { ctx } = fakeCtx();
    const m = new Mixer(ctx as unknown as MixContext, AUDIO_DEFAULTS);
    for (const b of ['master', 'music', 'sfx', 'voice', 'ambience'] as const) {
      const others = { ...m.gains() };
      m.setSettings({ ...AUDIO_DEFAULTS, volume: { ...AUDIO_DEFAULTS.volume, [b]: 0.37 } });
      vi.advanceTimersByTime(500);
      expect(m.buses[b].gain.value).toBe(0.37);
      for (const o of ['master', 'music', 'sfx', 'voice', 'ambience'] as const) if (o !== b) expect(m.gains()[o]).toBe(others[o]);
      m.setSettings(AUDIO_DEFAULTS);
      vi.advanceTimersByTime(500);
    }
    vi.useRealTimers();
  });

  it('routes every bus into master, and music and ambience through a duck stage', () => {
    const { ctx } = fakeCtx();
    const m = new Mixer(ctx as unknown as MixContext, AUDIO_DEFAULTS);
    expect((m.buses.master as unknown as Node).out).toContain(ctx.destination);
    expect((m.buses.sfx as unknown as Node).out).toContain(m.buses.master);
    expect((m.buses.music as unknown as Node).out).toContain(m.duck.music);
    expect(m.duck.sfx).toBeUndefined();
  });

  it('ducks music and ambience while any voice plays', () => {
    const { ctx } = fakeCtx();
    const m = new Mixer(ctx as unknown as MixContext, AUDIO_DEFAULTS);
    const a = m.voiceStart();
    const b = m.voiceStart();
    expect(m.duck.music!.gain.value).toBe(DUCK_LEVEL);
    expect(m.duck.ambience!.gain.value).toBe(DUCK_LEVEL);
    a();
    a();
    expect(m.ducking).toBe(true);
    b();
    expect(m.ducking).toBe(false);
    expect(m.duck.music!.gain.value).toBe(1);
  });
});

describe('positional sound', () => {
  const l: Listener = { position: [0, 10, 0], right: [1, 0, 0], forward: [0, 0, -1] };
  it('pans by side relative to the camera, capped', () => {
    expect(spatialize([5, 10, 0], l).pan).toBeCloseTo(MAX_PAN);
    expect(spatialize([-5, 10, 0], l).pan).toBeCloseTo(-MAX_PAN);
    expect(spatialize([0, 10, -5], l).pan).toBeCloseTo(0);
    expect(spatialize([3, 10, -3], l).pan).toBeCloseTo(MAX_PAN / Math.SQRT2);
    expect(spatialize([0, 10, 0], l).pan).toBe(0);
  });
  it('is full gain nearby and falls off to a floor far away', () => {
    expect(spatialize([1, 10, -1], l).gain).toBe(1);
    expect(spatialize([0, 10, -12], l).gain).toBeCloseTo(0.5);
    expect(spatialize([0, 10, -1000], l).gain).toBe(MIN_GAIN);
  });
  it('reads a listener from a camera world matrix', () => {
    // identity: camera at origin looking down -z, right is +x
    const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 3, 4, 1];
    expect(listenerFromMatrix(m)).toEqual({ position: [2, 3, 4], right: [1, 0, 0], forward: [-0, -0, -1] });
  });
});

describe('engine', () => {
  const okFetch = vi.fn(async (u: string) => ({
    ok: true,
    status: 200,
    json: async () => ({ sprites: { 'placeholder-blip': [0, 0.15], 'placeholder-low': [0.2, 0.25] } }),
    arrayBuffer: async () => new ArrayBuffer(8),
    url: u,
  }));
  vi.stubGlobal('document', undefined);

  it('prefers Opus, falls back to AAC, then anything playable', () => {
    const files = { webm: 'a.webm', m4a: 'a.m4a', wav: 'a.wav' };
    expect(pickFile(files, () => 'probably')).toBe('a.webm');
    expect(pickFile(files, (m) => (m.includes('webm') ? '' : 'maybe'))).toBe('a.m4a');
    expect(pickFile({ wav: 'a.wav' }, (m) => (m === 'audio/wav' ? 'maybe' : ''))).toBe('a.wav');
    expect(pickFile(files, () => '')).toBeNull();
  });

  it('plays sprites from a sheet decoded once, with pan, and follows the time scale', async () => {
    const { ctx, sources, panners } = fakeCtx();
    const e = new AudioEngine(ctx as unknown as AudioContext, okFetch as unknown as typeof fetch);
    (e as unknown as { canPlay: () => string }).canPlay = () => 'maybe';
    e.setListener({ position: [0, 0, 0], right: [1, 0, 0], forward: [0, 0, -1] });
    e.setTimeScale(0.5);
    const p1 = e.play('placeholder-blip', { at: [4, 0, 0], rate: 2 });
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    expect(sources[0].started).toEqual([0, 0, 0.15]);
    expect(sources[0].playbackRate.value).toBe(1);
    expect(panners[0].pan.value).toBeCloseTo(MAX_PAN);
    e.setTimeScale(0.25);
    expect(sources[0].playbackRate.value).toBe(0.5);
    void e.play('placeholder-low');
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(sources[1].started).toEqual([0, 0.2, 0.25]);
    expect(ctx.decodeAudioData).toHaveBeenCalledTimes(1);
    sources[0].onended!();
    await p1;
  });

  it('ducks music while a voice-bus sound plays', async () => {
    const { ctx, sources } = fakeCtx();
    const e = new AudioEngine(ctx as unknown as AudioContext, okFetch as unknown as typeof fetch);
    (e as unknown as { canPlay: () => string }).canPlay = () => 'maybe';
    void e.play('placeholder-blip', { bus: 'voice' });
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    expect(e.mixer.ducking).toBe(true);
    sources[0].onended!();
    expect(e.mixer.ducking).toBe(false);
  });

  it('loops a sprite for a set time after a delay (a projectile in flight)', async () => {
    const { ctx, sources } = fakeCtx();
    const base = ctx.createGain;
    ctx.createGain = () => Object.assign(base(), { gain: Object.assign(new Param(), { setValueAtTime() {}, linearRampToValueAtTime() {} }) });
    const e = new AudioEngine(ctx as unknown as AudioContext, okFetch as unknown as typeof fetch);
    (e as unknown as { canPlay: () => string }).canPlay = () => 'maybe';
    void e.play('placeholder-blip', { delay: 0.3, loop: 2 });
    await vi.waitFor(() => expect(sources).toHaveLength(1));
    const s = sources[0] as unknown as { loop: boolean; loopStart: number; loopEnd: number; started: number[] };
    expect(s.loop).toBe(true);
    expect([s.loopStart, s.loopEnd]).toEqual([0, 0.15]);
    expect(s.started).toEqual([0.3, 0, 2]);
  });

  it('stays silent (and does not retry) when a sheet fails to load', async () => {
    const { ctx, sources } = fakeCtx();
    const bad = vi.fn(async () => ({ ok: false, status: 404, json: async () => ({ sprites: {} }) }));
    const e = new AudioEngine(ctx as unknown as AudioContext, bad as unknown as typeof fetch);
    await e.play('placeholder-blip');
    await e.play('placeholder-blip');
    expect(sources).toHaveLength(0);
    // each sheet's offsets fetched once, never retried
    expect(bad).toHaveBeenCalledTimes(Object.keys(catalogue.sheets).length);
  });
});

describe('music watchdog (wiz-war-7pa)', () => {
  const ok: TrackHealth = { paused: false, ended: false, loop: true, error: false, readyState: 4, stuckFor: 0 };
  it('decides what a track that should be playing needs', () => {
    expect(musicAction(ok, 'running', false)).toBe('ok');
    // iOS Safari after a call, or a suspend nobody undid
    expect(musicAction(ok, 'interrupted', false)).toBe('resume');
    expect(musicAction(ok, 'suspended', false)).toBe('resume');
    expect(musicAction({ ...ok, paused: true }, 'running', false)).toBe('play');
    expect(musicAction({ ...ok, paused: true, ended: true }, 'running', false)).toBe('play');
    // a stinger that ended is done
    expect(musicAction({ ...ok, paused: true, ended: true, loop: false }, 'running', false)).toBe('ok');
    expect(musicAction({ ...ok, error: true }, 'running', false)).toBe('reload');
    expect(musicAction({ ...ok, stuckFor: STUCK_SECONDS }, 'running', false)).toBe('reload');
    expect(musicAction({ ...ok, stuckFor: STUCK_SECONDS - 1 }, 'running', false)).toBe('ok');
    // a hidden page asked for quiet
    expect(musicAction({ ...ok, paused: true }, 'suspended', true)).toBe('ok');
  });

  class FakeAudio {
    static all: FakeAudio[] = [];
    paused = true;
    ended = false;
    loop = false;
    error: unknown = null;
    readyState = 4;
    currentTime = 0;
    duration = 60;
    crossOrigin = '';
    preload = '';
    onerror: (() => void) | null = null;
    plays = 0;
    static refuse = false;
    listeners: Record<string, (() => void)[]> = {};
    constructor(public src: string) {
      FakeAudio.all.push(this);
    }
    play() {
      this.plays++;
      if (FakeAudio.refuse) return Promise.reject(Object.assign(new Error('not allowed'), { name: 'NotAllowedError' }));
      this.paused = false;
      this.ended = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
    removeAttribute() {}
    addEventListener(k: string, f: () => void) {
      (this.listeners[k] ??= []).push(f);
    }
    fire(k: string) {
      for (const f of this.listeners[k] ?? []) f();
    }
  }
  function musicEngine() {
    FakeAudio.all = [];
    FakeAudio.refuse = false;
    vi.stubGlobal('Audio', FakeAudio);
    const { ctx } = fakeCtx();
    const c = Object.assign(ctx, { state: 'running', createMediaElementSource: () => new Node() });
    const e = new AudioEngine(c as unknown as AudioContext);
    (e as unknown as { canPlay: () => string }).canPlay = () => 'maybe';
    return { e, c };
  }
  const track = Object.keys(catalogue.music).find((k) => !(catalogue.music as Record<string, { layer?: string }>)[k].layer)!;

  it('goes round again when a looping track ends instead of looping', () => {
    const { e } = musicEngine();
    e.playMusic(track, { loop: true });
    const el = FakeAudio.all[0];
    el.currentTime = 59;
    el.paused = true;
    el.ended = true;
    el.fire('ended');
    expect(el.currentTime).toBe(0);
    expect(el.paused).toBe(false);
  });

  it('starts music that should be playing but was paused, resumes an interrupted context, and reloads a stall', () => {
    const { e, c } = musicEngine();
    e.playMusic(track);
    const el = FakeAudio.all[0];
    el.pause();
    e.check(0);
    expect(el.paused).toBe(false);
    c.state = 'interrupted';
    e.check(1000);
    expect(c.resume).toHaveBeenCalled();
    c.state = 'running';
    el.currentTime = 5;
    e.check(2000);
    e.check(2000 + STUCK_SECONDS * 1000);
    expect(FakeAudio.all.length).toBeGreaterThan(1);
    expect(e.musicTime()?.id).toBe(track);
  });

  it('restarts a track stuck just before its loop point from the top, not at the same spot (wiz-war-wb9)', () => {
    const { e } = musicEngine();
    e.playMusic(track, { loop: true });
    const el = FakeAudio.all[0];
    el.duration = 64;
    el.currentTime = 63.3;
    e.check(0);
    e.check(STUCK_SECONDS * 1000 + 1);
    expect(FakeAudio.all.length).toBe(2);
    expect(FakeAudio.all[1].currentTime).toBe(0);
  });

  it('leaves a hidden page quiet, and plays again when it is shown', () => {
    const { e } = musicEngine();
    e.playMusic(track);
    const el = FakeAudio.all[0];
    e.visibility(true);
    e.check(0);
    expect(el.paused).toBe(true);
    e.visibility(false);
    expect(el.paused).toBe(false);
  });

  it('waits for a gesture when the autoplay policy refuses play(), without thrashing (wiz-war-dom)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { e } = musicEngine();
    FakeAudio.refuse = true;
    e.playMusic(track);
    const el = FakeAudio.all[0];
    await Promise.resolve();
    await Promise.resolve();
    expect(e.waitingForGesture).toBe(true);
    for (let t = 0; t <= 120_000; t += 2000) e.check(t);
    expect(el.plays).toBe(1);
    expect(FakeAudio.all.length).toBe(1);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('audio.blocked')).length).toBe(1);
    expect(warn.mock.calls.some((c) => String(c[0]).includes('asset.failed'))).toBe(false);
    FakeAudio.refuse = false;
    e.gesture();
    expect(el.plays).toBe(2);
    expect(el.paused).toBe(false);
    expect(e.waitingForGesture).toBe(false);
    e.gesture();
    expect(el.plays).toBe(2);
    warn.mockRestore();
  });

  it('backs off between watchdog restarts', () => {
    expect(reloadDelay(1)).toBeLessThan(reloadDelay(2));
    expect(reloadDelay(20)).toBe(RELOAD_MAX_MS);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { e } = musicEngine();
    e.playMusic(track);
    // a stream whose playhead never moves: without back-off this restarted every few seconds
    for (let t = 0; t <= 120_000; t += 2000) {
      for (const a of FakeAudio.all) a.currentTime = 1;
      e.check(t);
    }
    const restarts = warn.mock.calls.filter((c) => String(c[0]).includes('audio.restart')).length;
    expect(restarts).toBeGreaterThan(0);
    expect(restarts).toBeLessThanOrEqual(5);
    warn.mockRestore();
  });

  it('routes every element it plays, first start and watchdog restarts alike, through the music bus on its own context, in a format iOS can tap (wiz-war-ki2u)', () => {
    vi.stubGlobal('navigator', { vendor: 'Apple Computer, Inc.', userAgent: 'iPhone' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { e, c } = musicEngine();
    const routed = new Map<unknown, Node>();
    c.createMediaElementSource = ((el: unknown) => {
      const n = new Node();
      routed.set(el, n);
      return n;
    }) as never;
    const play = FakeAudio.prototype.play;
    const unrouted: string[] = [];
    FakeAudio.prototype.play = function (this: FakeAudio) {
      if (!routed.has(this)) unrouted.push(this.src);
      return play.call(this);
    };
    try {
      e.playMusic(track);
      for (let t = 0; t <= 60_000; t += 2000) {
        for (const a of FakeAudio.all) a.currentTime = 1;
        e.check(t);
      }
      expect(FakeAudio.all.length).toBeGreaterThan(1);
      expect(unrouted).toEqual([]);
      const bus = e.mixer.input('music');
      for (const el of FakeAudio.all) {
        expect(el.src).toMatch(/\.m4a(\?|$)/);
        const gain = routed.get(el)!.out[0] as Node;
        expect(gain.out).toContain(bus);
      }
    } finally {
      FakeAudio.prototype.play = play;
      warn.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('does not replay a stinger that ended', () => {
    const { e } = musicEngine();
    e.playMusic(track, { loop: false });
    const el = FakeAudio.all[0];
    const n = el.plays;
    el.paused = el.ended = true;
    e.check(0);
    expect(el.plays).toBe(n);
  });
});

describe('listenerSync', () => {
  it('passes the camera on only when it moved', () => {
    const set = vi.fn();
    const sync = listenerSync(set);
    const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 3, 4, 1];
    sync(m);
    sync([...m]);
    expect(set).toHaveBeenCalledTimes(1);
    expect(set.mock.calls[0][0].position).toEqual([2, 3, 4]);
    m[12] = 5;
    sync(m);
    expect(set).toHaveBeenCalledTimes(2);
    expect(set.mock.calls[1][0].position).toEqual([5, 3, 4]);
  });
});

describe('streamed formats (wiz-war-ki2u)', () => {
  const files = { webm: 'a.webm', m4a: 'a.m4a' };
  const all = () => 'maybe';
  it('streams AAC on Apple WebKit, whose WebM player bypasses a MediaElementSource', () => {
    expect(pickStream(files, all, false)).toBe('a.webm');
    expect(pickStream(files, all, true)).toBe('a.m4a');
    // nothing tappable: silence, never a track past the sliders
    expect(pickStream({ webm: 'a.webm' }, all, true)).toBeNull();
  });
});
