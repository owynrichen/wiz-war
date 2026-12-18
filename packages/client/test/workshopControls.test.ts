import { describe, expect, it } from 'vitest';
import { nextTabIndex } from '../src/ui';
import { radioKey } from '../src/workshop/workshopControls';

describe('Workshop controls (specs/020-workshop-redesign)', () => {
  const items = [{}, { disabled: true }, {}, {}];
  it('arrows follow the reading direction, down and up go on and back', () => {
    expect(nextTabIndex(items, 0, radioKey('ArrowRight', false), false)).toBe(2);
    expect(nextTabIndex(items, 0, radioKey('ArrowRight', true), true)).toBe(3);
    expect(nextTabIndex(items, 0, radioKey('ArrowLeft', true), true)).toBe(2);
    expect(nextTabIndex(items, 0, radioKey('ArrowDown', true), true)).toBe(2);
    expect(nextTabIndex(items, 2, radioKey('ArrowUp', true), true)).toBe(0);
    expect(nextTabIndex(items, 2, radioKey('ArrowUp', false), false)).toBe(0);
  });
  it('Home and End reach the first and last choice, and other keys are left alone', () => {
    expect(nextTabIndex(items, 2, radioKey('Home', false))).toBe(0);
    expect(nextTabIndex(items, 0, radioKey('End', false))).toBe(3);
    expect(nextTabIndex(items, 0, radioKey('a', false))).toBe(-1);
  });
});
