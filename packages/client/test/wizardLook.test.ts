import { describe, expect, it } from 'vitest';
import { defaultLook, LOOK_SLOTS, LOOK_VARIANTS, lookParts, VARIANT_PARTS } from '../src/wizardLook';

describe('wizard looks', () => {
  it('lists every variant part by node name', () => {
    expect(VARIANT_PARTS).toEqual(
      new Set(['body-male', 'body-female', 'hat-pointed', 'hat-floppy', 'hat-mushroom', 'robe-long', 'robe-cloak', 'robe-belted', 'prop-staff', 'prop-lantern', 'prop-flame', 'prop-book']),
    );
  });
  it('gives each player a stable, valid default look', () => {
    for (const id of ['p0', 'p1', 'p2', 'p3', 'p4', 'guest-7f3a']) {
      const look = defaultLook(id);
      expect(defaultLook(id)).toEqual(look);
      for (const s of LOOK_SLOTS) expect(LOOK_VARIANTS[s]).toContain(look[s]);
    }
  });
  it('varies across the usual player ids', () => {
    const looks = new Set(['p0', 'p1', 'p2', 'p3', 'p4'].map((id) => JSON.stringify(defaultLook(id))));
    expect(looks.size).toBeGreaterThanOrEqual(4);
  });
  it('shows exactly one part per slot', () => {
    expect(lookParts({ body: 'female', hat: 'floppy', robe: 'cloak', prop: 'book' })).toEqual(['body-female', 'hat-floppy', 'robe-cloak', 'prop-book']);
  });
});
