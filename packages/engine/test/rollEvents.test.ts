// Every die roll goes through rollDie and reaches ROLL_LISTENERS with its roller, purpose and result (wiz-war-v0yq).
import { describe, expect, it } from 'vitest';
import { ROLL_LISTENERS } from '../src/rng.js';
import { act, clearWalls, give, place, setup } from './helpers.js';

describe('roll events', () => {
  it('a werewolf punch tells the listeners who rolled, why and what', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 3, y: 2 });
    const c = give(s, 'p0', 'mutation-werewolf-form');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    while (s.pending[0]?.kind === 'respond') act(s, s.pending[0].playerId, { type: 'respond', cardId: null });
    const seen: { roller: string | null; purpose: string; result: number }[] = [];
    const l = (e: { roller: string | null; purpose: string; result: number }) => seen.push({ roller: e.roller, purpose: e.purpose, result: e.result });
    ROLL_LISTENERS.push(l);
    try {
      s.dice = [3];
      s.turn.attacks = 0;
      act(s, 'p0', { type: 'punch', target: { kind: 'wizard', playerId: 'p1' } });
      while (s.pending[0]?.kind === 'respond') act(s, s.pending[0].playerId, { type: 'respond', cardId: null });
    } finally {
      ROLL_LISTENERS.splice(ROLL_LISTENERS.indexOf(l), 1);
    }
    expect(seen).toEqual([{ roller: 'p0', purpose: 'punch-werewolf', result: 3 }]);
  });
});
