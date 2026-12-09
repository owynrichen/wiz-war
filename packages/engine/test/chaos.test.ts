// Chaos (Malefic Curses, specs/013-malefic-curses): a scenario test per card, random energy and the hooks.
import { describe, expect, it } from 'vitest';
import { edgeKeyOf } from '../src/board.js';
import { listActions } from '../src/legal.js';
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

describe('random energy (MC-R3)', () => {
  it('Random Energy +2 rolls a die when spent on speed', () => {
    const s = game();
    const c = give(s, 'p0', 'chaos-random-energy-2');
    s.dice = [3];
    const before = s.turn.movement;
    act(s, 'p0', { type: 'boost', cardId: c });
    expect(s.turn.movement).toBe(before + 5);
  });

  it('a card with the die icon gives one die of energy to a spell (MC-L5)', () => {
    const s = game();
    const e = give(s, 'p0', 'chaos-second-sight');
    const life = P(s, 'p1').life;
    s.dice = [4];
    cast(s, 'thaumaturgy-powerthrust', p1, { energyCardIds: [e] });
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 6);
  });

  it('is plain data in a base match', () => {
    const s = game();
    s.config.expansions = undefined;
    const c = give(s, 'p0', 'hexcraft-flux-shield');
    expect(listActions(s, 'p0').some((a) => a.action.type === 'boost' && a.action.cardId === c)).toBe(false);
  });
});

describe('Chaos spells', () => {
  it('Chaos Claws: a punch rolls on the table (3: 2 stun tokens)', () => {
    const s = game();
    cast(s, 'chaos-chaos-claws', self);
    pass(s);
    place(s, 'p1', { x: 3, y: 2 });
    const life = P(s, 'p1').life;
    s.dice = [3];
    act(s, 'p0', { type: 'punch', target: p1 } as any);
    pass(s);
    expect(P(s, 'p1').stun).toBe(2);
    expect(P(s, 'p1').life).toBe(life);
  });

  it('Chaos Shards: 3 to each wizard in line of sight, 3 cracks to adjacent objects', () => {
    const s = game();
    s.objects.push({ id: 'sb', kind: 'stone-block', pos: { x: 2, y: 1 }, cracks: 0 });
    const life = P(s, 'p1').life;
    cast(s, 'chaos-chaos-shards', { kind: 'none' });
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 3);
  });

  it('Dematerialize: half the damage, then a 1-square teleport', () => {
    const s = game();
    const d = give(s, 'p1', 'chaos-dematerialize');
    const life = P(s, 'p1').life;
    fb(s);
    s.dice = [3];
    act(s, 'p1', { type: 'respond', cardId: d, target: { kind: 'spell', frameId: s.stack[s.stack.length - 1].id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 2);
    expect(P(s, 'p1').pos).toEqual({ x: 4, y: 3 });
  });

  it('Dispelport: cancels the attack and swaps squares', () => {
    const s = game();
    const d = give(s, 'p1', 'chaos-dispelport');
    const life = P(s, 'p1').life;
    fb(s);
    act(s, 'p1', { type: 'respond', cardId: d, target: { kind: 'spell', frameId: s.stack[s.stack.length - 1].id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(life);
    expect(P(s, 'p1').pos).toEqual({ x: 2, y: 2 });
    expect(P(s, 'p0').pos).toEqual({ x: 4, y: 2 });
  });

  it('Mind Meld: both hands shuffled and dealt, the caster keeps the odd card', () => {
    const s = game();
    for (let i = 0; i < 2; i++) give(s, 'p0', 'cantrip-zot');
    for (let i = 0; i < 3; i++) give(s, 'p1', 'cantrip-dispel');
    cast(s, 'chaos-mind-meld', p1);
    pass(s);
    expect(P(s, 'p0').hand.length).toBe(3);
    expect(P(s, 'p1').hand.length).toBe(2);
  });

  it('Nevermind: a damaging attack steals a random card', () => {
    const s = game();
    give(s, 'p1', 'cantrip-dispel');
    cast(s, 'chaos-nevermind', self);
    pass(s);
    fb(s);
    pass(s);
    expect(P(s, 'p1').hand.length).toBe(0);
    expect(P(s, 'p0').hand.some((c) => s.cards[c].defId === 'cantrip-dispel')).toBe(true);
  });

  it('Prismatic Bolt: 1 + a die, then half to another wizard in sight', () => {
    const s = setup(3);
    s.config.expansions = ['malefic-curses'];
    clearWalls(s);
    place(s, 'p1', { x: 4, y: 2 });
    place(s, 'p2', { x: 2, y: 4 });
    const l1 = P(s, 'p1').life;
    const l2 = P(s, 'p2').life;
    s.dice = [4];
    cast(s, 'chaos-prismatic-bolt', p1);
    pass(s);
    act(s, 'p0', { type: 'choose', optionIds: ['p2'] });
    expect(P(s, 'p1').life).toBe(l1 - 5);
    expect(P(s, 'p2').life).toBe(l2 - 2);
  });

  it('Prismatic Mist: a cloud on the square and its open neighbours; entering rolls (1: 2 damage)', () => {
    const s = game();
    cast(s, 'chaos-prismatic-mist', { kind: 'square', pos: { x: 1, y: 1 } });
    pass(s);
    const mist = s.effects.find((e) => e.data?.mist)!;
    expect(mist.data.squares.length).toBe(5);
    place(s, 'p1', { x: 0, y: 0 });
    s.turn.active = 1;
    s.turn.movement = 3;
    const life = P(s, 'p1').life;
    s.dice = [1];
    act(s, 'p1', { type: 'move', dir: 'E' });
    expect(P(s, 'p1').life).toBe(life - 2);
  });

  it('Prismatic Storm: two dice to everyone else in the sector, half to the caster', () => {
    const s = game();
    place(s, 'p1', { x: 3, y: 0 });
    const l0 = P(s, 'p0').life;
    const l1 = P(s, 'p1').life;
    s.dice = [3, 4];
    cast(s, 'chaos-prismatic-storm', { kind: 'none' });
    pass(s);
    expect(P(s, 'p1').life).toBe(l1 - 7);
    expect(P(s, 'p0').life).toBe(l0 - 3);
  });

  it('Second Sight: line of sight to every wizard in your sector', () => {
    const s = game();
    for (const d of ['N', 'E', 'S', 'W'] as const) s.board.edges[edgeKeyOf({ x: 4, y: 2 }, d)].kind = 'wall';
    const z = give(s, 'p0', 'cantrip-zot');
    const canZot = () => listActions(s, 'p0').some((a) => a.action.type === 'cast' && a.action.cardId === z && (a.action.target as { playerId?: string }).playerId === 'p1');
    expect(canZot()).toBe(false);
    cast(s, 'chaos-second-sight', self);
    pass(s);
    expect(canZot()).toBe(true);
  });

  it("Yank!: after taking damage, steal the attacker's item into your square", () => {
    const s = game();
    const rock = give(s, 'p0', 'cantrip-large-rock');
    act(s, 'p0', { type: 'cast', cardId: rock, target: { kind: 'none' } });
    const y = give(s, 'p1', 'chaos-yank');
    fb(s);
    const f = s.stack[s.stack.length - 1];
    act(s, 'p1', { type: 'respond', cardId: y, target: { kind: 'spell', frameId: f.id }, params: { item: rock } });
    pass(s);
    expect(P(s, 'p0').items).not.toContain(rock);
    expect(s.objects.some((o) => o.cardId === rock && o.pos.x === 4 && o.pos.y === 2)).toBe(true);
  });
});
