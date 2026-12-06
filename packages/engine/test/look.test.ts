import { describe, expect, it } from 'vitest';
import { defaultChest, defaultLook, isValidLook, TREASURE_STYLES, LOOK_OPTIONS, LOOK_SLOTS, randomLook, sanitizeLook, type WizardLook } from '../src/look.js';
import { newGame, viewFor } from '../src/index.js';
import { nextRandom } from '../src/rng.js';

const valid: WizardLook = { body: 'female', hat: 'mushroom', robe: 'cloak', prop: 'lantern', chest: 'banded' };

describe('wizard looks (spec 002)', () => {
  it('reads the slots and options from the wizard kit', () => {
    expect(LOOK_SLOTS).toEqual(['body', 'hat', 'robe', 'prop']);
    expect(LOOK_OPTIONS.hat).toEqual(['pointed', 'floppy', 'mushroom']);
  });

  it('accepts exactly one known option per slot', () => {
    expect(isValidLook(valid)).toBe(true);
    expect(isValidLook({ ...valid, hat: 'crown' })).toBe(false);
    expect(isValidLook({ body: 'male', hat: 'pointed', robe: 'long' })).toBe(false);
    expect(isValidLook({ ...valid, extra: 'x' })).toBe(false);
    expect(isValidLook({ ...valid, hat: 3 })).toBe(false);
    expect(isValidLook(null)).toBe(false);
    expect(isValidLook('female')).toBe(false);
  });

  it('gives a stable, valid default per identity', () => {
    for (const id of ['guest-1', 'guest-2', 'seed:0', '']) {
      expect(defaultLook(id)).toEqual(defaultLook(id));
      expect(isValidLook(defaultLook(id))).toBe(true);
    }
    const looks = new Set(['p0', 'p1', 'p2', 'p3', 'p4'].map((id) => JSON.stringify(defaultLook(id))));
    expect(looks.size).toBeGreaterThanOrEqual(4);
  });

  it('replaces only the invalid slots with the identity default', () => {
    const d = defaultLook('g');
    expect(sanitizeLook(valid, 'g')).toEqual(valid);
    expect(sanitizeLook({ ...valid, hat: 'crown' }, 'g')).toEqual({ ...valid, hat: d.hat });
    expect(sanitizeLook(undefined, 'g')).toEqual(d);
    expect(sanitizeLook({ body: 'female', junk: 1 }, 'g')).toEqual({ ...d, body: 'female' });
  });

  it('validates the optional treasure chest style against the treasure kit (wiz-war-8ew.5.2)', () => {
    const { chest: _c, ...noChest } = valid;
    expect(isValidLook(noChest)).toBe(true);
    for (const c of TREASURE_STYLES) expect(isValidLook({ ...valid, chest: c })).toBe(true);
    expect(isValidLook({ ...valid, chest: 'barrel' })).toBe(false);
    expect(isValidLook({ ...valid, chest: 1 })).toBe(false);
    expect(sanitizeLook({ ...valid, chest: 'barrel' }, 'g').chest).toBe(defaultChest('g'));
    expect(defaultLook('seed:1').chest).toBe(defaultChest('seed:1'));
  });

  it('randomises to valid looks', () => {
    const st = { rng: 7 };
    for (let i = 0; i < 50; i++) expect(isValidLook(randomLook(() => nextRandom(st)))).toBe(true);
  });

  it('carries config looks into the game and views without touching the rules', () => {
    const players = [
      { id: 'p0', name: 'A', look: valid },
      { id: 'p1', name: 'B' },
    ];
    const s = newGame({ seed: 1, side: 'A', players });
    const plain = newGame({ seed: 1, side: 'A', players: players.map(({ id, name }) => ({ id, name })) });
    expect(viewFor(s, 'p0').players[0].look).toEqual(valid);
    expect(viewFor(s, 'p1').players[1].look).toBeUndefined();
    // looks are cosmetic: everything but the recorded config is identical
    const strip = (x: typeof s) => JSON.stringify({ ...x, config: null, players: x.players.map(({ look: _l, ...p }) => p) });
    expect(strip(s) === strip(plain)).toBe(true);
  });
});
