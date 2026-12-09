// Necromancy (Malefic Curses, specs/013-malefic-curses): a scenario test per card.
import { describe, expect, it } from 'vitest';
import { edgeKeyOf } from '../src/board.js';
import { listActions } from '../src/legal.js';
import { squareBlocksLos } from '../src/rules.js';
import type { GameState } from '../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

function game(): GameState {
  const s = setup();
  s.config.expansions = ['malefic-curses'];
  clearWalls(s);
  place(s, 'p1', { x: 4, y: 2 });
  return s;
}
const cast = (s: GameState, defId: string, target: any, extra: Record<string, any> = {}) => {
  const c = give(s, 'p0', defId);
  act(s, 'p0', { type: 'cast', cardId: c, target, ...extra });
  return c;
};
const p1 = { kind: 'wizard', playerId: 'p1' } as const;
const self = { kind: 'wizard', playerId: 'p0' } as const;
const fb = (s: GameState) => {
  s.turn.attacks = 0;
  s.turn.attacked = false;
  return cast(s, 'elemental-fireball', p1);
};
/** p1 answers p0's Fireball with a counter (given before the cast, so the counter window opens). */
const fbAnswered = (s: GameState, defId: string, dice: number[]) => {
  const c = give(s, 'p1', defId);
  fb(s);
  s.dice = dice;
  act(s, 'p1', { type: 'respond', cardId: c, target: { kind: 'spell', frameId: s.stack[s.stack.length - 1].id } });
  pass(s);
};
const endTurn = (s: GameState, pid: string) => {
  act(s, pid, { type: 'endMoveCast' });
  act(s, pid, { type: 'draw', count: 0 });
};

describe('Necromancy', () => {
  it('Bone Armor: 1 less damage, spikes for whoever enters, a burst when it ends', () => {
    const s = game();
    cast(s, 'necromancy-bone-armor', self);
    pass(s);
    const life = P(s, 'p0').life;
    s.turn.active = 1;
    s.turn.movement = 3;
    place(s, 'p1', { x: 3, y: 2 });
    const l1 = P(s, 'p1').life;
    act(s, 'p1', { type: 'move', dir: 'W' });
    expect(P(s, 'p1').life).toBe(l1 - 1);
    const e = s.effects.find((x) => x.defId === 'necromancy-bone-armor')!;
    const d = give(s, 'p1', 'cantrip-dispel');
    act(s, 'p1', { type: 'cast', cardId: d, target: { kind: 'effect', effectId: e.id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(l1 - 2);
    expect(P(s, 'p0').life).toBe(life);
  });

  it('Boneyard: blocks sight, hurts on entering, shatters when destroyed', () => {
    const s = game();
    cast(s, 'necromancy-boneyard', { kind: 'square', pos: { x: 3, y: 2 } });
    pass(s);
    expect(s.objects.some((o) => o.kind === 'boneyard')).toBe(true);
    expect(squareBlocksLos(s, { x: 3, y: 2 })).toBe(true);
    s.turn.active = 1;
    s.turn.movement = 3;
    const l1 = P(s, 'p1').life;
    s.dice = [2, 3];
    act(s, 'p1', { type: 'move', dir: 'W' });
    expect(P(s, 'p1').life).toBe(l1 - 2);
    // dispelled: it shatters, a die of damage to everyone in sight of it (p1 stands on it)
    const e = s.effects.find((x) => x.defId === 'necromancy-boneyard')!;
    const d = give(s, 'p1', 'cantrip-dispel');
    act(s, 'p1', { type: 'cast', cardId: d, target: { kind: 'effect', effectId: e.id } });
    pass(s);
    expect(s.objects.some((o) => o.kind === 'boneyard')).toBe(false);
    expect(P(s, 'p1').life).toBe(l1 - 5);
  });

  it('Cloak of Shadows: walk through an adjacent door or cracked wall', () => {
    const s = game();
    const k = edgeKeyOf({ x: 2, y: 2 }, 'E');
    s.board.edges[k].kind = 'wall';
    s.board.edges[k].cracks = 1;
    s.board.edges[k].maxCracks = 3;
    const c = give(s, 'p0', 'necromancy-cloak-of-shadows');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'none' } });
    act(s, 'p0', { type: 'move', dir: 'E' });
    expect(P(s, 'p0').pos).toEqual({ x: 3, y: 2 });
  });

  it('Delay Death: life stays at 1 or more, then gains a die', () => {
    const s = game();
    P(s, 'p1').life = 3;
    fbAnswered(s, 'necromancy-delay-death', [2]);
    expect(P(s, 'p1').alive).toBe(true);
    expect(P(s, 'p1').life).toBe(3);
  });

  it('Drain Life: damage equal to the energy, heal half rounded up', () => {
    const s = game();
    place(s, 'p1', { x: 3, y: 2 });
    P(s, 'p0').life = 10;
    const e = give(s, 'p0', 'necromancy-flash-energy-5');
    const l1 = P(s, 'p1').life;
    cast(s, 'necromancy-drain-life', p1, { energyCardIds: [e] });
    pass(s);
    expect(P(s, 'p1').life).toBe(l1 - 5);
    expect(P(s, 'p0').life).toBe(13);
  });

  it('Enervate: damaging attacks deal 1 more and heal 1', () => {
    const s = game();
    cast(s, 'necromancy-enervate', self);
    pass(s);
    P(s, 'p0').life = 10;
    const l1 = P(s, 'p1').life;
    fb(s);
    pass(s);
    expect(P(s, 'p1').life).toBe(l1 - 6);
    expect(P(s, 'p0').life).toBe(11);
  });

  it('Ghost Shield: on a 3 the attack turns on its caster', () => {
    const s = game();
    const l0 = P(s, 'p0').life;
    const l1 = P(s, 'p1').life;
    fbAnswered(s, 'necromancy-ghost-shield', [3]);
    expect(P(s, 'p1').life).toBe(l1);
    expect(P(s, 'p0').life).toBe(l0 - 5);
  });

  it('Ghost Shield: on a 4 the attack is cancelled and both take 3', () => {
    const s = game();
    const l0 = P(s, 'p0').life;
    const l1 = P(s, 'p1').life;
    fbAnswered(s, 'necromancy-ghost-shield', [4]);
    expect(P(s, 'p1').life).toBe(l1 - 3);
    expect(P(s, 'p0').life).toBe(l0 - 3);
  });

  it('Screaming Skull: 2 damage, then the caster moves the target a die roll of squares', () => {
    const s = game();
    const l1 = P(s, 'p1').life;
    s.dice = [2];
    cast(s, 'necromancy-screaming-skull', p1);
    pass(s);
    act(s, 'p0', { type: 'choose', optionIds: ['N'] });
    act(s, 'p0', { type: 'choose', optionIds: ['N'] });
    expect(P(s, 'p1').life).toBe(l1 - 2);
    expect(P(s, 'p1').pos).toEqual({ x: 4, y: 0 });
  });

  it('Skull Servant: line-of-sight spells may be cast from its square', () => {
    const s = game();
    for (const d of ['N', 'S', 'W'] as const) s.board.edges[edgeKeyOf({ x: 4, y: 2 }, d)].kind = 'wall';
    cast(s, 'necromancy-skull-servant', { kind: 'square', pos: { x: 4, y: 3 } });
    pass(s);
    s.board.edges[edgeKeyOf({ x: 3, y: 2 }, 'E')].kind = 'wall';
    s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'S')].kind = 'open';
    const z = give(s, 'p0', 'cantrip-zot');
    const zots = listActions(s, 'p0').filter((a) => a.action.type === 'cast' && a.action.cardId === z && (a.action.target as { playerId?: string }).playerId === 'p1');
    expect(zots.some((a) => (a.action as { params?: { castFrom?: unknown } }).params?.castFrom)).toBe(true);
  });

  it('Spectral Grasp sees through an adjacent wall; Wraith Strike deals 3 in the sector', () => {
    const s = game();
    place(s, 'p1', { x: 3, y: 2 });
    s.board.edges[edgeKeyOf({ x: 2, y: 2 }, 'E')].kind = 'wall';
    const l1 = P(s, 'p1').life;
    cast(s, 'necromancy-spectral-grasp', p1);
    pass(s);
    expect(P(s, 'p1').life).toBe(l1 - 1);
    endTurn(s, 'p0');
    endTurn(s, 'p1');
    s.turn.attacks = 0;
    s.turn.attacked = false;
    s.turnsTaken.p0 = 5;
    cast(s, 'necromancy-wraith-strike', p1);
    pass(s);
    expect(P(s, 'p1').life).toBe(l1 - 4);
  });

  it('flash energy 4 and 5 boost spells only', () => {
    const s = game();
    const e = give(s, 'p0', 'necromancy-flash-energy-4');
    expect(listActions(s, 'p0').some((a) => a.action.type === 'boost' && a.action.cardId === e)).toBe(false);
  });
});
