import { describe, expect, it } from 'vitest';
import { isValidLook, randomLook, withSlot, type WizardLook } from '../src/wizardLook';

describe('Randomise (spec 002, US3)', () => {
  it('always produces a valid look', () => {
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 50; i++) expect(isValidLook(randomLook(rnd))).toBe(true);
  });

  it('changes only the chosen part afterwards', () => {
    const l: WizardLook = { body: 'female', hat: 'mushroom', robe: 'cloak', prop: 'lantern' };
    expect(withSlot(l, 'hat', 'pointed')).toEqual({ ...l, hat: 'pointed' });
    expect(l.hat).toBe('mushroom');
  });
});
