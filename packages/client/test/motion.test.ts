// The motion tokens (specs/007-ui-redesign FR-005): one set of durations for CSS and script, scaled by the animation
// speed setting and zeroed by reduced motion.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { animate, dur, quietAborts, motionScale, MOTION_MS, EASE } from '../src/ui/motion';
import { flipDelta } from '../src/ui/flip';

const tokens = readFileSync(join(__dirname, '../src/ui/tokens.css'), 'utf8');

describe('motion tokens', () => {
  it('script durations and easings match tokens.css', () => {
    for (const [name, ms] of Object.entries(MOTION_MS)) {
      const token = name === 'stagger' ? '--ui-stagger' : `--ui-dur-${name}`;
      expect(tokens).toContain(`${token}: calc(${ms}ms * var(--ui-anim-scale));`);
    }
    for (const [name, value] of Object.entries(EASE)) expect(tokens).toContain(`--ui-ease-${name}: ${value};`);
  });

  it('every --ui-dur-* token scales with --ui-anim-scale', () => {
    const durs = [...tokens.matchAll(/(--ui-dur-[\w-]+):\s*([^;]+);/g)];
    expect(durs.length).toBeGreaterThan(5);
    for (const [, , value] of durs) expect(value).toContain('var(--ui-anim-scale)');
  });

  it('the speed setting scales durations', () => {
    expect(motionScale(false, 'normal')).toBe(1);
    expect(motionScale(false, 'fast')).toBeCloseTo(1 / 1.5);
    expect(motionScale(false, 'faster')).toBe(0.5);
    expect(dur('panel', 1)).toBe(240);
    expect(dur('panel', 0.5)).toBe(120);
    // the CSS scale matches the script one
    expect(tokens).toMatch(/\[data-anim-speed='fast'\]\s*\{\s*--ui-anim-scale: 0\.6667;/);
    expect(tokens).toMatch(/\[data-anim-speed='faster'\]\s*\{\s*--ui-anim-scale: 0\.5;/);
  });

  it('reduced motion makes everything instant', () => {
    expect(motionScale(true, 'normal')).toBe(0);
    expect(motionScale(true, 'faster')).toBe(0);
    for (const name of Object.keys(MOTION_MS) as (keyof typeof MOTION_MS)[]) expect(dur(name, 0)).toBe(0);
    // both the system query and the in-app attribute zero the scale, over any speed
    expect(tokens).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*:root,\s*:root\[data-anim-speed\]\s*\{\s*--ui-anim-scale: 0;/);
    // (after the speed rules, at the same specificity, so it wins over any speed)
    expect(tokens).toMatch(/:root\[data-reduce-motion\] \{\s*--ui-anim-scale: 0;/);
    expect(tokens.indexOf(':root[data-reduce-motion]')).toBeGreaterThan(tokens.indexOf("[data-anim-speed='faster']"));
  });

  it('script animations skip missing elements and browsers without WAAPI', () => {
    expect(animate(null, [])).toBeNull();
    expect(animate({} as Element, [])).toBeNull();
  });

  it('FLIP inverts the move between two boxes', () => {
    const a = new DOMRectLike(0, 0, 100, 200);
    const b = new DOMRectLike(50, 100, 50, 100);
    expect(flipDelta(a, b)).toEqual({ x: -25, y: -50, sx: 2, sy: 2 });
  });
});

class DOMRectLike {
  constructor(
    public left: number,
    public top: number,
    public width: number,
    public height: number,
  ) {}
  get right() {
    return this.left + this.width;
  }
  get bottom() {
    return this.top + this.height;
  }
  get x() {
    return this.left;
  }
  get y() {
    return this.top;
  }
  toJSON() {
    return this;
  }
}

describe('view transitions', () => {
  it('an aborted transition leaves no unhandled rejection', async () => {
    const seen: unknown[] = [];
    const on = (e: unknown) => seen.push(e);
    process.on('unhandledRejection', on);
    const abort = () => Promise.reject(new Error('Transition was aborted because of timeout in DOM update'));
    quietAborts({ ready: abort(), finished: abort(), updateCallbackDone: abort() });
    quietAborts(undefined);
    quietAborts({});
    await new Promise((r) => setTimeout(r, 20));
    process.off('unhandledRejection', on);
    expect(seen).toEqual([]);
  });
});
