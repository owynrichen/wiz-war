import { describe, expect, it } from 'vitest';
import { showSelfTarget } from '../src/selfTarget';

describe('self-target button (first person)', () => {
  const lit = new Set(['wz:s0', 'wz:s1']);
  it('shows in first person when you are a legal target', () => {
    expect(showSelfTarget(true, false, 's0', lit)).toBe(true);
  });
  it('hides when you are not a target', () => {
    expect(showSelfTarget(true, false, 's2', lit)).toBe(false);
    expect(showSelfTarget(true, false, 's0', new Set())).toBe(false);
  });
  it('hides in other views (your figure is clickable there), during a replay, and when spectating', () => {
    expect(showSelfTarget(false, false, 's0', lit)).toBe(false);
    expect(showSelfTarget(true, true, 's0', lit)).toBe(false);
    expect(showSelfTarget(true, false, null, lit)).toBe(false);
  });
});
