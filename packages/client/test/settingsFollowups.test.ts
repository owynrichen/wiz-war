// Settings follow-ups (wiz-war-ce5): team patterns beside the team colours, and the 2D board's CSS animations paced by
// the animation speed setting and reduced motion.
import { describe, expect, it } from 'vitest';
import { inkFor, PATTERN_KINDS, PATTERN_OF, patternBackground, patternFor, patternImage, patternsOn, TILE_PATH } from '../src/teamPatterns';
import { paceAnimation } from '../src/boardMotion';
import { createSettingsStore, migrate } from '../src/settings';

describe('team patterns', () => {
  it('give every team colour its own pattern, each with a tile', () => {
    const kinds = Object.values(PATTERN_OF);
    expect(new Set(kinds).size).toBe(kinds.length);
    for (const k of PATTERN_KINDS) expect(TILE_PATH[k]).toMatch(/^M/);
    for (const c of ['red', 'blue', 'green', 'yellow', 'purple']) expect(patternFor(c)).not.toBeNull();
    expect(patternFor('gray')).toBeNull();
  });

  it('show when on, or on auto with the colour-blind colours', () => {
    expect(patternsOn('on', 'standard')).toBe(true);
    expect(patternsOn('off', 'colourBlind')).toBe(false);
    expect(patternsOn('auto', 'colourBlind')).toBe(true);
    expect(patternsOn('auto', 'standard')).toBe(false);
  });

  it('default to auto, and take ?patterns= for one page', () => {
    expect(migrate(null)['accessibility.teamPatterns']).toBe('auto');
    expect(createSettingsStore(null, '?patterns=on').get('accessibility.teamPatterns')).toBe('on');
    expect(createSettingsStore(null, '?patterns=stripy').get('accessibility.teamPatterns')).toBe('auto');
  });

  it('ink contrasts with the colour', () => {
    expect(inkFor('#f0e442')).toContain('0,0,0');
    expect(inkFor('#0072b2')).toContain('255,255,255');
  });

  it('a swatch is plain colour with patterns off and patterned with them on', () => {
    expect(patternBackground('red', '#d55e00', false)).toEqual({ background: '#d55e00' });
    expect(patternBackground('red', '#d55e00', true).background).toMatch(/^url\("data:image\/svg\+xml,.*#d55e00$/);
    expect(patternImage('gray', '#999', true)).toBeUndefined();
  });
});

const fake = (opts: { name?: string; iterations?: number }) => {
  const a = {
    animationName: opts.name,
    playbackRate: 1,
    finished: false,
    effect: { getTiming: () => ({ iterations: opts.iterations ?? 1 }) },
    finish() {
      this.finished = true;
    },
  };
  return a as unknown as Animation & { finished: boolean };
};

describe('2D board animation pace', () => {
  it('scales finite animations by the speed', () => {
    const a = fake({ name: 'fx2d-hit' });
    expect(paceAnimation(a, 2, false)).toBe('rate');
    expect(a.playbackRate).toBe(2);
    expect(paceAnimation(fake({}), 1, false)).toBe('none');
  });

  it('leaves ambient loops and the self-timed sector turn alone', () => {
    expect(paceAnimation(fake({ name: 'pulse', iterations: Infinity }), 2, false)).toBe('skip');
    expect(paceAnimation(fake({ name: 'sector-spin' }), 2, false)).toBe('skip');
  });

  it('jumps to the end under reduced motion', () => {
    const a = fake({ name: 'fx2d-streak' });
    expect(paceAnimation(a, 1.5, true)).toBe('finish');
    expect(a.finished).toBe(true);
  });
});
