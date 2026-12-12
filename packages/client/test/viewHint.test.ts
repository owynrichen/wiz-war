// The one-time 2D suggestion (wiz-war-egf): which devices count as weak, and that it shows once and never over a choice.
import { afterEach, describe, expect, it } from 'vitest';
import { noteFrame, noteResize, noteSlow, onSlow, RESIZE_QUIET_MS, resizing, type SlowKind } from '../src/diagnostics';
import { OFFER_EVERY_MS, shouldOffer2D } from '../src/SlowOffer';
import { HINT_KEY, lowPerfReasons, markHintShown, shouldSuggest2D, type HintState } from '../src/viewHint';

describe('lowPerfReasons', () => {
  it('flags software and weak GPUs', () => {
    expect(lowPerfReasons({ renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)' })).toEqual(['gpu']);
    expect(lowPerfReasons({ renderer: 'llvmpipe (LLVM 15.0.7, 256 bits)' })).toEqual(['gpu']);
    expect(lowPerfReasons({ renderer: 'Mali-G52 MC2' })).toEqual(['gpu']);
    expect(lowPerfReasons({ renderer: 'Adreno (TM) 506' })).toEqual(['gpu']);
    expect(lowPerfReasons({ renderer: 'ANGLE (Intel, Intel(R) HD Graphics 520 Direct3D11)' })).toEqual(['gpu']);
  });
  it('passes capable devices', () => {
    expect(lowPerfReasons({ renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11)', memory: 8, cores: 16 })).toEqual([]);
    expect(lowPerfReasons({ renderer: 'Apple M2', memory: 8, cores: 8 })).toEqual([]);
    expect(lowPerfReasons({ renderer: 'Adreno (TM) 740', memory: 8, cores: 8, phone: true })).toEqual([]);
    expect(lowPerfReasons({})).toEqual([]);
  });
  it('flags little memory or few cores, stricter on phones, and Save-Data', () => {
    expect(lowPerfReasons({ memory: 2, cores: 2 })).toEqual(['memory', 'cores']);
    expect(lowPerfReasons({ memory: 4, cores: 4 })).toEqual([]);
    expect(lowPerfReasons({ memory: 4, cores: 4, phone: true })).toEqual(['memory', 'cores']);
    expect(lowPerfReasons({ saveData: true })).toEqual(['saveData']);
  });
});

describe('shouldSuggest2D', () => {
  const base: HintState = { view: null, hint: null, canUse3D: true, tier: null, low: () => true };
  it('suggests on a weak device with no choice yet', () => {
    expect(shouldSuggest2D(base)).toBe(true);
    expect(shouldSuggest2D({ ...base, low: () => false })).toBe(false);
  });
  it('never over an explicit choice, a shown hint, or without 3D', () => {
    expect(shouldSuggest2D({ ...base, view: '3d' })).toBe(false);
    expect(shouldSuggest2D({ ...base, view: '2d' })).toBe(false);
    expect(shouldSuggest2D({ ...base, hint: 'shown' })).toBe(false);
    expect(shouldSuggest2D({ ...base, canUse3D: false })).toBe(false);
    expect(shouldSuggest2D({ ...base, tier: 'low', view: '3d' })).toBe(false);
  });
  it('takes the test override', () => {
    expect(shouldSuggest2D({ ...base, tier: 'high' })).toBe(false);
    expect(shouldSuggest2D({ ...base, tier: 'low', low: () => false })).toBe(true);
  });
});

describe('persistence', () => {
  const g = globalThis as { localStorage?: unknown };
  afterEach(() => delete g.localStorage);
  it('remembers that the hint was shown, so it shows once', () => {
    const map = new Map<string, string>();
    g.localStorage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    markHintShown();
    expect(map.get(HINT_KEY)).toBe('shown');
    expect(shouldSuggest2D({ view: null, hint: map.get(HINT_KEY) ?? null, canUse3D: true, tier: 'low', low: () => true })).toBe(false);
  });
  it('survives storage that throws', () => {
    g.localStorage = {
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(() => markHintShown()).not.toThrow();
  });
});

describe('the 2D offer after a slow board (wiz-war-iyf)', () => {
  const base = { hint: null, last: 0, now: 10 * OFFER_EVERY_MS };
  it('offers only if the dialog was never shown (App.tsx offers in a 3D game, once a page)', () => {
    expect(shouldOffer2D(base)).toBe(true);
    expect(shouldOffer2D({ ...base, hint: 'shown' })).toBe(false);
  });
  it('waits a few days after the toast was dismissed', () => {
    expect(shouldOffer2D({ ...base, last: base.now - OFFER_EVERY_MS + 1 })).toBe(false);
    expect(shouldOffer2D({ ...base, last: base.now - OFFER_EVERY_MS })).toBe(true);
  });
  it('a run of slow frames or a freeze is reported to the listeners', () => {
    const seen: SlowKind[] = [];
    const off = onSlow((k) => seen.push(k));
    const t0 = 9_000_000_000;
    for (let i = 0; i < 29; i++) noteFrame(80, t0 + i * 100);
    expect(seen).toEqual([]);
    noteFrame(80, t0 + 2900);
    expect(seen).toEqual(['slow_frames']);
    noteSlow('frozen');
    expect(seen).toEqual(['slow_frames', 'frozen']);
    off();
  });
  it('frames while the window is resized never count as slow (wiz-war-fzqp)', () => {
    const seen: SlowKind[] = [];
    const off = onSlow((k) => seen.push(k));
    const t0 = 9_100_000_000;
    noteResize(t0);
    expect(resizing(t0 + RESIZE_QUIET_MS - 1)).toBe(true);
    for (let i = 0; i < 40; i++) noteFrame(400, t0 + i * 30);
    expect(seen).toEqual([]);
    expect(resizing(t0 + RESIZE_QUIET_MS)).toBe(false);
    off();
  });
});
