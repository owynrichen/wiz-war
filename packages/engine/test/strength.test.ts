import { describe, expect, it } from 'vitest';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

function endTurn(s: any, pid: string) {
  act(s, pid, { type: 'endMoveCast' });
  act(s, pid, { type: 'draw', count: 0 });
}

describe('Strength', () => {
  it('is maintained until the next Time Passes, then discarded', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p1', { x: 8, y: 2 });
    const c = give(s, 'p0', 'mutation-strength');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(s.effects.map((e) => e.cardId)).toContain(c);
    endTurn(s, 'p0');
    endTurn(s, 'p1');
    expect(s.effects.map((e) => e.cardId)).not.toContain(c);
    expect(s.discard).toContain(c);
  });

  it('is discarded after using the tear-away attack', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 3, y: 2 });
    place(s, 'p1', { x: 3, y: 2 });
    const rock = give(s, 'p1', 'cantrip-large-rock');
    P(s, 'p1').hand.splice(P(s, 'p1').hand.indexOf(rock), 1);
    P(s, 'p1').items.push(rock);
    const c = give(s, 'p0', 'mutation-strength');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    act(s, 'p0', { type: 'useItem', cardId: c, target: { kind: 'wizard', playerId: 'p1' }, params: { item: rock }, energyCardIds: [] });
    pass(s);
    endTurn(s, 'p0');
    endTurn(s, 'p1');
    expect(s.effects.map((e) => e.cardId)).not.toContain(c);
    expect(s.discard).toContain(c);
    expect(P(s, 'p0').hand).not.toContain(c);
    expect(P(s, 'p0').items).not.toContain(c);
  });
});

describe('Strength doubling', () => {
  it('doubles physical damage from a thrown Large Rock', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 3, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    const rock = give(s, 'p0', 'cantrip-large-rock');
    const c = give(s, 'p0', 'mutation-strength');
    act(s, 'p0', { type: 'cast', cardId: rock, target: { kind: 'none' } });
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    act(s, 'p0', { type: 'useItem', cardId: rock, target: { kind: 'wizard', playerId: 'p1' }, energyCardIds: [] });
    pass(s);
    expect(P(s, 'p1').life).toBe(11);
  });
});

describe('spell end reasons', () => {
  const ends = (s: any) => s.log.filter((l: any) => l.type === 'end');

  it('logs why a spell ended, with metadata for the client', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p1', { x: 8, y: 2 });
    const str = give(s, 'p0', 'mutation-strength');
    act(s, 'p0', { type: 'cast', cardId: str, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    endTurn(s, 'p0');
    endTurn(s, 'p1');
    const e = ends(s).at(-1);
    expect(e.text).toBe("P0's Strength ends (expired).");
    expect(e.data).toMatchObject({ reason: 'expired', cardId: str, targetId: 'p0' });

    const wall = give(s, 'p0', 'cantrip-create-wall');
    act(s, 'p0', { type: 'cast', cardId: wall, target: { kind: 'edge', key: 'v:4,1' } });
    pass(s);
    const d = give(s, 'p0', 'cantrip-dispel');
    act(s, 'p0', { type: 'cast', cardId: d, target: { kind: 'effect', effectId: s.effects[0].id } });
    pass(s);
    expect(ends(s).at(-1).text).toBe("P0's Create Wall ends (dispelled).");

    const ac = give(s, 'p0', 'alchemy-acid-bath');
    act(s, 'p0', { type: 'endMoveCast' });
    act(s, 'p0', { type: 'draw', count: 0 });
    act(s, 'p1', { type: 'endMoveCast' });
    act(s, 'p1', { type: 'draw', count: 0 });
    act(s, 'p0', { type: 'cast', cardId: ac, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    act(s, 'p0', { type: 'endEffect', effectId: s.effects[0].id });
    expect(ends(s).at(-1)).toMatchObject({ text: "P0's Acid Bath ends (ended by caster).", data: { targetId: 'p1' } });
  });
});
