import { describe, expect, it } from 'vitest';
import { edgeKeyOf } from '../src/board.js';
import { astralSquares } from '../src/engine.js';
import { listActions } from '../src/legal.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

function scene() {
  const s = setup();
  clearWalls(s);
  place(s, 'p0', { x: 1, y: 1 });
  place(s, 'p1', { x: 1, y: 3 });
  // wall between the wizards blocks LOS from p0's square
  const wall = edgeKeyOf({ x: 1, y: 2 }, 'N');
  Object.assign(s.board.edges[wall], { kind: 'wall', maxCracks: 5 });
  const fb = give(s, 'p0', 'elemental-fireball');
  const ap = give(s, 'p0', 'mentalism-astral-projection');
  return { s, fb, ap };
}

describe('Astral Projection', () => {
  it('offers casts from empty squares within 3 that reach otherwise hidden targets', () => {
    const { s, fb } = scene();
    const fireballs = listActions(s, 'p0').filter((a) => a.cardId === fb);
    const direct = fireballs.filter((a) => !(a.action as any).modifiers);
    const astral = fireballs.filter((a) => (a.action as any).modifiers?.[0]?.pos);
    expect(direct.some((a) => (a.action as any).target.playerId === 'p1')).toBe(false);
    expect(astral.some((a) => (a.action as any).target.playerId === 'p1')).toBe(true);
    expect(astral[0].label).toMatch(/astral, from \d+,\d+/);
  });

  it('casts from the chosen square and discards both cards', () => {
    const { s, fb, ap } = scene();
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' }, modifiers: [{ cardId: ap, pos: { x: 2, y: 2 } }] });
    pass(s);
    expect(P(s, 'p1').life).toBe(10);
    expect(s.discard).toEqual(expect.arrayContaining([fb, ap]));
    expect(P(s, 'p0').pos).toEqual({ x: 1, y: 1 }); // the caster does not move
  });

  it('requires an empty square within 3', () => {
    const { s, fb, ap } = scene();
    const sq = astralSquares(s, P(s, 'p0'));
    expect(sq.every((q) => Math.abs(q.x - 1) + Math.abs(q.y - 1) <= 3)).toBe(true);
    expect(sq.some((q) => q.x === 1 && q.y === 3)).toBe(false); // occupied by p1
    expect(() => act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' }, modifiers: [{ cardId: ap, pos: { x: 6, y: 1 } }] })).toThrow(/within 3/);
    expect(() => act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' }, modifiers: [{ cardId: ap, pos: { x: 1, y: 3 } }] })).toThrow(/within 3/);
    expect(() => act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' }, modifiers: [{ cardId: ap }] })).toThrow(/needs a square/);
  });

  it('keeps legal-action listing fast', () => {
    const { s } = scene();
    give(s, 'p0', 'elemental-energy-5');
    give(s, 'p0', 'cantrip-zot');
    give(s, 'p0', 'mentalism-powerthrust');
    // best of several runs: measures the code, not whatever else the machine is doing
    let best = Infinity;
    for (let i = 0; i < 8; i++) {
      const t0 = performance.now();
      listActions(s, 'p0');
      best = Math.min(best, performance.now() - t0);
    }
    expect(best).toBeLessThan(150);
  });
});
