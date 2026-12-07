import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { advance as r3fAdvance } from '@react-three/fiber';
import { makeTicker, pace } from '../src/FramePacer';

// wiz-war-klv: a walk (or any clip) must take the same wall time whatever the display rate or frame skipping.
function playFor(fps: number, seconds: number, busy = true) {
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  // as r3f leaves it for frameloop="never": stopped
  const clock = new THREE.Clock(false);
  let walked = 0;
  const state = {
    clock,
    frameloop: 'never',
    internal: { subscribers: [{ ref: { current: (_: unknown, delta: number) => (walked += delta) }, store: { getState: () => state } }], priority: 0, frames: 0 },
    gl: { render() {} },
  };
  pace.busyUntil = busy ? Infinity : 0;
  const tick = makeTicker(0, clock, () => (r3fAdvance as unknown as (t: undefined, g: boolean, s: unknown) => void)(undefined, false, state));
  tick(now);
  for (let i = 1; i <= fps * seconds; i++) {
    now = 1000 + (i * 1000) / fps;
    tick(now);
  }
  return { walked, elapsed: clock.elapsedTime };
}

describe('frame pacing', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    pace.busyUntil = 0;
  });

  it.each([30, 60, 120])('advances the scene by wall time at %i fps', (fps) => {
    const { walked, elapsed } = playFor(fps, 2);
    expect(walked).toBeCloseTo(2, 2);
    expect(elapsed).toBeCloseTo(2, 2);
  });

  it('keeps wall time when the quiet board skips frames on a 120 Hz display', () => {
    const { walked } = playFor(120, 2, false);
    expect(walked).toBeCloseTo(2, 1);
  });
});
