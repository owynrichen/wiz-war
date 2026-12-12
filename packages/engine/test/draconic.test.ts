// Draconic (Bestial Forces, specs/014-bestial-forces): a scenario per card (rulings R-D1..R-D4), and the creature
// edge cases of wiz-war-pjh.1.22.
import { describe, expect, it } from 'vitest';
import { CREATURES, adjacentFoes, creatureById } from '../src/creatures.js';
import { hitWizard } from '../src/engine.js';
import { listActions } from '../src/legal.js';
import { m } from '../src/msg.js';
import { baseSpeed, canSee } from '../src/rules.js';
import type { Creature, GameState, Target } from '../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

CREATURES['draco-brute'] = {
  speed: 3,
  life: 6,
  attacks: [{ label: m('creature.attack.claw'), targets: adjacentFoes, resolve: (s, f) => f.target.kind === 'wizard' && void hitWizard(s, f, f.target.playerId, 1, { magical: false }) }],
};

function game(): GameState {
  const s = setup();
  s.config.expansions = ['bestial-forces'];
  s.turn.number = 9;
  clearWalls(s);
  place(s, 'p0', { x: 2, y: 2 });
  place(s, 'p1', { x: 3, y: 2 });
  return s;
}
let n = 0;
function brute(s: GameState, pos: { x: number; y: number }, controller = 'p0', life = 10): Creature {
  const c: Creature = { id: `kd${++n}`, kind: 'draco-brute', controller, summoner: controller, pos, life, stun: 0, effectId: `none${n}` };
  (s.creatures ??= []).push(c);
  return c;
}
const p1: Target = { kind: 'wizard', playerId: 'p1' };
function cast(s: GameState, defId: string, target: Target, extra: Record<string, unknown> = {}) {
  const id = give(s, 'p0', defId);
  s.turn.attacks = 0;
  s.turn.attacked = false;
  act(s, 'p0', { type: 'cast', cardId: id, target, ...extra } as never);
  pass(s);
  return id;
}
const choose = (s: GameState, id: string) => act(s, s.pending[0].playerId, { type: 'choose', optionIds: [id] });

describe('Draconic', () => {
  it('Dragon Scales: no fire damage, 1 less from anything else', () => {
    const s = game();
    cast(s, 'draconic-dragon-scales', { kind: 'wizard', playerId: 'p0' });
    s.turn.active = 1;
    place(s, 'p1', { x: 2, y: 4 });
    const life = P(s, 'p0').life;
    const fb = give(s, 'p1', 'elemental-fireball');
    act(s, 'p1', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(P(s, 'p0').life).toBe(life);
  });

  it('Fearsome Bite: a die physical, and that much less base speed until the end of his next turn', () => {
    const s = game();
    s.dice = [2];
    const life = P(s, 'p1').life;
    cast(s, 'draconic-fearsome-bite', p1);
    expect(P(s, 'p1').life).toBe(life - 2);
    expect(baseSpeed(s, P(s, 'p1'))).toBe(1);
    act(s, 'p0', { type: 'endMoveCast' });
    act(s, 'p0', { type: 'draw', count: 0 });
    expect(s.turn.movement).toBe(1);
    act(s, 'p1', { type: 'endMoveCast' });
    act(s, 'p1', { type: 'draw', count: 0 });
    act(s, 'p0', { type: 'endMoveCast' });
    act(s, 'p0', { type: 'draw', count: 0 });
    expect(s.turn.movement).toBe(3);
  });

  it('Fearsome Bite cast through a creature (a creature attack spell): from its square, its attack, not the wizard’s', () => {
    const s = game();
    place(s, 'p1', { x: 6, y: 2 });
    const c = brute(s, { x: 5, y: 2 });
    const id = give(s, 'p0', 'draconic-fearsome-bite');
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: c.id });
    const a = listActions(s, 'p0').find((x) => x.kind === 'creatureCast' && x.cardId === id);
    expect(a).toBeTruthy();
    s.dice = [3];
    act(s, 'p0', a!.action);
    pass(s);
    expect(s.turn.attacks).toBe(0);
    expect(P(s, 'p1').life).toBe(12);
  });

  it('Flame Breath: energy fire in the square, half to the squares beside it', () => {
    const s = game();
    place(s, 'p1', { x: 5, y: 2 });
    const c = brute(s, { x: 6, y: 2 }, 'p1');
    const life = P(s, 'p1').life;
    cast(s, 'draconic-flame-breath', { kind: 'square', pos: { x: 5, y: 2 } }, { energyCardIds: [give(s, 'p0', 'elemental-energy-5')] });
    expect(P(s, 'p1').life).toBe(life - 5);
    expect(creatureById(s, c.id)!.life).toBe(8);
  });

  it('Raking Talons: takes a carried item into your play area', () => {
    const s = game();
    const rock = give(s, 'p1', 'cantrip-large-rock');
    P(s, 'p1').hand = P(s, 'p1').hand.filter((x) => x !== rock);
    P(s, 'p1').items.push(rock);
    cast(s, 'draconic-raking-talons', p1, { params: { mode: 'take', item: rock } });
    expect(P(s, 'p0').items).toContain(rock);
  });

  it('Regeneration: 1 now and 1 for each token removed', () => {
    const s = game();
    P(s, 'p0').life = 10;
    cast(s, 'draconic-regeneration', { kind: 'wizard', playerId: 'p0' });
    expect(P(s, 'p0').life).toBe(11);
    for (const pid of ['p0', 'p1']) {
      act(s, pid, { type: 'endMoveCast' });
      act(s, pid, { type: 'draw', count: 0 });
    }
    expect(P(s, 'p0').life).toBe(12);
  });

  it('Tail Slap: up to energy squares around corners; a damaged wizard drops something (R-D1)', () => {
    const s = game();
    place(s, 'p1', { x: 2, y: 3 });
    const t = s.treasures.find((x) => x.ownerId === 'p0')!;
    t.carriedBy = 'p1';
    t.pos = null;
    P(s, 'p1').treasure = t.id;
    s.dice = [2];
    cast(s, 'draconic-tail-slap', p1);
    expect(P(s, 'p1').treasure).toBeNull();
    expect(t.pos).toEqual({ x: 2, y: 3 });
  });

  it('Winged Strike: flies into the target’s square by the most direct path, then 3 physical (R-D2)', () => {
    const s = game();
    place(s, 'p1', { x: 5, y: 2 });
    const life = P(s, 'p1').life;
    cast(s, 'draconic-winged-strike', p1);
    expect(P(s, 'p0').pos).toEqual({ x: 5, y: 2 });
    expect(P(s, 'p1').life).toBe(life - 3);
  });

  it('Treasure Lust: the target drops a treasure or takes 3 more (R-D3)', () => {
    const s = game();
    cast(s, 'draconic-treasure-lust', { kind: 'wizard', playerId: 'p0' });
    const t = s.treasures.find((x) => x.ownerId === 'p0')!;
    t.carriedBy = 'p1';
    t.pos = null;
    P(s, 'p1').treasure = t.id;
    const life = P(s, 'p1').life;
    const kb = give(s, 'p0', 'conjuring-ka-bong');
    s.turn.attacks = 0;
    act(s, 'p0', { type: 'cast', cardId: kb, target: p1 });
    expect(s.pending[0]).toMatchObject({ playerId: 'p1', handler: 'treasure-lust' });
    choose(s, 'take');
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 7);
  });

  it('Magic Resistance: the attacker pays an energy card, or the attack is cancelled', () => {
    const s = game();
    const mr = give(s, 'p1', 'draconic-magic-resistance');
    const fb = give(s, 'p0', 'elemental-fireball');
    const life = P(s, 'p1').life;
    act(s, 'p0', { type: 'cast', cardId: fb, target: p1 });
    act(s, 'p1', { type: 'respond', cardId: mr, target: { kind: 'spell', frameId: s.stack[0].id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(life);
  });

  it('Summon Drake: guards the treasure in its square from other wizards', () => {
    const s = game();
    const id = give(s, 'p0', 'draconic-summon-drake');
    s.dice = [1];
    act(s, 'p0', { type: 'cast', cardId: id, target: { kind: 'square', pos: { x: 2, y: 3 } } });
    pass(s);
    const t = s.treasures.find((x) => x.ownerId === 'p0')!;
    t.pos = { x: 2, y: 3 };
    s.turn.active = 1;
    place(s, 'p1', { x: 2, y: 3 });
    expect(listActions(s, 'p1').some((a) => a.action.type === 'pickUp' && (a.action as any).treasureId === t.id)).toBe(false);
  });

  it('Summon Drake as a counter: on a wizard picking up a treasure in your home sector (R-D4)', () => {
    const s = game();
    const id = give(s, 'p0', 'draconic-summon-drake');
    const t = s.treasures.find((x) => x.ownerId === 'p0')!;
    t.pos = { ...s.board.homes.p0 };
    s.turn.active = 1;
    place(s, 'p1', t.pos);
    act(s, 'p1', { type: 'pickUp', treasureId: t.id });
    s.dice = [1];
    act(s, 'p0', { type: 'respond', cardId: id, target: { kind: 'spell', frameId: s.stack[0].id } });
    pass(s);
    expect(s.creatures?.[0]).toMatchObject({ kind: 'drake', pos: t.pos });
    expect(P(s, 'p1').treasure).toBeNull();
    expect(s.turn.active).toBe(0);
  });
});

describe('creature edge cases (wiz-war-pjh.1.22)', () => {
  it('a creature in Big Man Form fills its square: no wizard enters, no sight past it', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 3 });
    cast(s, 'mutation-big-man-form', { kind: 'creature', creatureId: c.id });
    place(s, 'p1', { x: 3, y: 4 });
    s.turn.active = 1;
    s.turn.movement = 3;
    expect(listActions(s, 'p1').some((a) => a.action.type === 'move' && (a.action as any).dir === 'N')).toBe(false);
    expect(canSee(s, { x: 3, y: 4 }, { x: 3, y: 2 })).toBe(false);
  });

  it('a creature can’t enter a Big Man’s square', () => {
    const s = game();
    cast(s, 'mutation-big-man-form', { kind: 'wizard', playerId: 'p0' });
    const c = brute(s, { x: 2, y: 3 });
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: c.id });
    expect(listActions(s, 'p0').some((a) => a.action.type === 'creatureMove' && (a.action as any).dir === 'N')).toBe(false);
  });

  it('a slime creature oozing into a square hurts the wizards there', () => {
    const s = game();
    const c = brute(s, { x: 4, y: 2 });
    cast(s, 'mutation-slime-form', { kind: 'creature', creatureId: c.id });
    s.turn.movement = 3;
    const life = P(s, 'p1').life;
    act(s, 'p0', { type: 'activateCreature', creatureId: c.id });
    act(s, 'p0', { type: 'creatureMove', creatureId: c.id, dir: 'W' });
    expect(P(s, 'p1').life).toBe(life - 1);
  });

  it('Waterbolt knocks a creature back', () => {
    const s = game();
    const c = brute(s, { x: 3, y: 3 }, 'p1');
    cast(s, 'elemental-waterbolt', { kind: 'creature', creatureId: c.id }, { params: { damage: 0, dir: 'E' } });
    expect(creatureById(s, c.id)!.pos).toEqual({ x: 4, y: 3 });
  });
});
