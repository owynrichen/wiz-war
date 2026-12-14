import { describe, expect, it } from 'vitest';
import { newGame } from '../src/index.js';
import { listActions } from '../src/legal.js';
import { handCount, victoryPoints } from '../src/rules.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

function withOptions(options: Record<string, boolean>, n = 2) {
  const s = setup(n);
  s.options = options;
  return s;
}

describe('optional rules', () => {
  it('Uncluttered Minds: maintained spells do not count toward hand size', () => {
    const s = withOptions({ unclutteredMinds: true });
    const c = give(s, 'p0', 'mutation-strength');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(s.effects).toHaveLength(1);
    expect(handCount(s, P(s, 'p0'))).toBe(0);
    s.options = {};
    expect(handCount(s, P(s, 'p0'))).toBe(1);
  });

  it('Heavy Items: picking up an object ends Move and Cast', () => {
    const s = withOptions({ heavyItems: true });
    const c = give(s, 'p0', 'cantrip-large-rock');
    P(s, 'p0').hand.splice(P(s, 'p0').hand.indexOf(c), 1);
    s.objects.push({ id: 'o-rock', kind: 'item', pos: { ...P(s, 'p0').pos }, cardId: c, cracks: 0 });
    act(s, 'p0', { type: 'pickUp', objectId: 'o-rock' });
    expect(s.turn.phase).toBe('discardDraw');
  });

  it('Permanent Creations: created objects are not maintained and cannot be ended', () => {
    const s = withOptions({ permanentCreations: true });
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 1 });
    const cw = give(s, 'p0', 'cantrip-create-wall');
    act(s, 'p0', { type: 'cast', cardId: cw, target: { kind: 'edge', key: 'v:2,1' } });
    pass(s);
    expect(s.effects[0]).toMatchObject({ maintained: false, tokens: null });
    expect(handCount(s, P(s, 'p0'))).toBe(0);
    expect(listActions(s, 'p0').some((a) => a.action.type === 'endEffect')).toBe(false);
    expect(() => act(s, 'p0', { type: 'endEffect', effectId: s.effects[0].id })).toThrow(/Permanent Creations/);
  });

  it('Deadly Treasures: losing both treasures to enemy bases kills the wizard, with no VP', () => {
    const s = withOptions({ deadlyTreasures: true }, 3);
    const [t1, t2] = s.treasures.filter((t) => t.ownerId === 'p1');
    t1.pos = { ...s.board.homes.p0 };
    t2.pos = { ...s.board.homes.p2 };
    act(s, 'p0', { type: 'endMoveCast' });
    expect(P(s, 'p1').alive).toBe(false);
    expect(P(s, 'p0').killVP + P(s, 'p2').killVP).toBe(0);
  });

  it('Treasure Hunters: kills score nothing; two enemy treasures at home win', () => {
    const s = withOptions({ treasureHunters: true }, 3);
    P(s, 'p0').killVP = 1;
    expect(victoryPoints(s, P(s, 'p0'))).toBe(0);
    const [a, b] = s.treasures.filter((t) => t.ownerId !== 'p0');
    a.pos = { ...s.board.homes.p0 };
    b.pos = { ...s.board.homes.p0 };
    act(s, 'p0', { type: 'endMoveCast' });
    expect(s.winner).toBe('p0');
  });

  it('options are part of the match config (and fix the VP target for Treasure Hunters)', () => {
    const s = newGame({
      seed: 1,
      side: 'A',
      victoryPoints: 4,
      options: { treasureHunters: true },
      players: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    });
    expect(s.options.treasureHunters).toBe(true);
    expect(s.victoryPoints).toBe(2);
  });
  it('Refill to 7: a 7-card start and a draw back up to the hand limit (R-02/R-03)', () => {
    const cfg = (options: Record<string, boolean>) =>
      newGame({
        seed: 3,
        side: 'A',
        options,
        players: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B' },
        ],
      });
    expect(cfg({}).players.map((p) => p.hand.length)).toEqual([5, 5]);
    expect(cfg({ refillHand: true }).players.map((p) => p.hand.length)).toEqual([7, 7]);
    const s = withOptions({ refillHand: true });
    give(s, 'p0', 'cantrip-dispel');
    act(s, 'p0', { type: 'endMoveCast' });
    expect(s.turn.phase).toBe('discardDraw');
    expect(
      Math.max(
        ...listActions(s, 'p0')
          .filter((a) => a.kind === 'draw')
          .map((a) => (a.action as { count: number }).count),
      ),
    ).toBe(6);
    act(s, 'p0', { type: 'draw', count: 6 });
    expect(P(s, 'p0').hand).toHaveLength(7);
    // off: at most 2
    const t = withOptions({});
    act(t, 'p0', { type: 'endMoveCast' });
    expect(
      Math.max(
        ...listActions(t, 'p0')
          .filter((a) => a.kind === 'draw')
          .map((a) => (a.action as { count: number }).count),
      ),
    ).toBe(2);
  });
  it('Refill to 7 refills on later turns, after a discard, not just the opening deal (wiz-war-qwx6)', () => {
    const s = newGame({
      seed: 3,
      side: 'A',
      options: { refillHand: true },
      players: [
        { id: 'p0', name: 'A' },
        { id: 'p1', name: 'B' },
      ],
    });
    expect(P(s, 'p0').hand).toHaveLength(7);
    const maxOffered = (pid: string) =>
      Math.max(
        ...listActions(s, pid)
          .filter((a) => a.kind === 'draw')
          .map((a) => (a.action as { count: number }).count),
      );
    // turn 1: a full opening hand has nothing to draw
    act(s, 'p0', { type: 'endMoveCast' });
    expect(maxOffered('p0')).toBe(0);
    act(s, 'p0', { type: 'draw', count: 0 });
    // p1's turn, then p0's second turn: discard 3, then refill all 3
    act(s, 'p1', { type: 'endMoveCast' });
    act(s, 'p1', { type: 'draw', count: 0 });
    expect(s.players[s.turn.active].id).toBe('p0');
    act(s, 'p0', { type: 'endMoveCast' });
    act(s, 'p0', { type: 'discard', cardIds: P(s, 'p0').hand.slice(0, 3) });
    expect(P(s, 'p0').hand).toHaveLength(4);
    expect(maxOffered('p0')).toBe(3);
    act(s, 'p0', { type: 'draw', count: 3 });
    expect(P(s, 'p0').hand).toHaveLength(7);
  });
  it('Treasures on the Lair: both treasures start on the home base (R-08)', () => {
    const cfg = (options: Record<string, boolean>) =>
      newGame({
        seed: 3,
        side: 'A',
        options,
        players: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B' },
          { id: 'c', name: 'C' },
        ],
      });
    const on = cfg({ treasuresOnLair: true });
    for (const t of on.treasures) expect(t.pos).toEqual(on.board.homes[t.ownerId]);
    expect(on.treasures).toHaveLength(6);
    const off = cfg({});
    expect(off.treasures.some((t) => t.pos!.x !== off.board.homes[t.ownerId].x || t.pos!.y !== off.board.homes[t.ownerId].y)).toBe(true);
  });
  it('Attack again after a counter: a fully countered attack gives the attack back (R-12a)', () => {
    const run = (options: Record<string, boolean>, defId: string) => {
      const s = withOptions(options);
      clearWalls(s);
      place(s, 'p0', { x: 2, y: 2 });
      place(s, 'p1', { x: 6, y: 2 });
      const fb = give(s, 'p0', 'elemental-fireball');
      const c = give(s, 'p1', defId);
      act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
      act(s, 'p1', { type: 'respond', cardId: c, target: { kind: 'spell', frameId: (s.pending[0] as { frameId: string }).frameId } });
      pass(s);
      return s;
    };
    const on = run({ reattackAfterCounter: true }, 'cantrip-full-shield');
    expect(on.turn.attacks).toBe(0);
    expect(on.log.some((e) => e.type === 'reattack')).toBe(true);
    const fb2 = give(on, 'p0', 'elemental-fireball');
    act(on, 'p0', { type: 'cast', cardId: fb2, target: { kind: 'wizard', playerId: 'p1' } });
    pass(on);
    expect(P(on, 'p1').life).toBe(10);
    expect(on.turn.attacks).toBe(1);
    // off: the countered attack still counts
    expect(run({}, 'cantrip-full-shield').turn.attacks).toBe(1);
    // only weakened (Shield): still counts
    expect(run({ reattackAfterCounter: true }, 'conjuring-shield').turn.attacks).toBe(1);
  });
});
