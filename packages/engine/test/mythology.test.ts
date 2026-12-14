// Mythology (Bestial Forces, specs/014-bestial-forces): a scenario test per card, and the relic carry rule.
import { describe, expect, it } from 'vitest';
import { creatureById } from '../src/creatures.js';
import { randomInt, rollDie, withoutDieEvents } from '../src/rng.js';
import { handLimit, handCount } from '../src/rules.js';
import { listActions } from '../src/legal.js';
import type { Creature, GameState } from '../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

function game(): GameState {
  const s = setup();
  s.config.expansions = ['bestial-forces'];
  s.turn.number = 9;
  clearWalls(s);
  place(s, 'p0', { x: 2, y: 2 });
  place(s, 'p1', { x: 5, y: 2 });
  return s;
}
const p1 = { kind: 'wizard', playerId: 'p1' } as const;
function summon(s: GameState, kind: string, pos = { x: 3, y: 2 }, roll = 2): Creature {
  const c = give(s, 'p0', `mythology-summon-${kind}`);
  s.dice = [roll];
  act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'square', pos } });
  pass(s);
  return s.creatures!.at(-1)!;
}
const choose = (s: GameState, id: string) => act(s, s.pending[0].playerId, { type: 'choose', optionIds: [id] });

describe('Mythology creatures', () => {
  it('Grendel: 1 + a die physical to an adjacent foe', () => {
    const s = game();
    const g = summon(s, 'grendel');
    expect(g.life).toBe(8);
    place(s, 'p1', { x: 4, y: 2 });
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: g.id });
    const life = P(s, 'p1').life;
    s.dice = [3];
    act(s, 'p0', { type: 'creatureAttack', creatureId: g.id, attack: 0, target: p1 });
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 4);
  });

  it('Genie: +2 hand size; its attack draws and lets the wizard cast from its square, not as his attack', () => {
    const s = game();
    const base = handLimit(s, P(s, 'p0'));
    const g = summon(s, 'genie');
    expect(handLimit(s, P(s, 'p0'))).toBe(base + 2);
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: g.id });
    const z = give(s, 'p0', 'cantrip-zot');
    const n = P(s, 'p0').hand.length;
    act(s, 'p0', { type: 'creatureAttack', creatureId: g.id, attack: 0, target: { kind: 'none' } });
    pass(s);
    expect(P(s, 'p0').hand.length).toBe(n + 1);
    const cast = listActions(s, 'p0').find((a) => a.kind === 'creatureCast' && a.cardId === z && (a.action as any).target.kind === 'wizard');
    expect(cast).toBeTruthy();
    act(s, 'p0', cast!.action);
    pass(s);
    expect(s.turn.attacks).toBe(0);
  });

  it('Boggart: carries one treasure, its pick-up ends the activation, evades attack spells on 1-2', () => {
    const s = game();
    const b = summon(s, 'boggart');
    const t = s.treasures.find((x) => x.ownerId === 'p1')!;
    t.pos = { x: 4, y: 2 };
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: b.id });
    act(s, 'p0', { type: 'creatureMove', creatureId: b.id, dir: 'E' });
    act(s, 'p0', { type: 'creatureTreasure', creatureId: b.id, op: 'pickUp' });
    expect(creatureById(s, b.id)!.carrying).toBe(t.id);
    expect(s.turn.activation).toBeUndefined();
    s.turn.active = 1;
    s.turn.attacks = 0;
    const z = give(s, 'p1', 'cantrip-zot');
    s.dice = [1];
    act(s, 'p1', { type: 'cast', cardId: z, target: { kind: 'creature', creatureId: b.id }, params: { mode: 'damage' } });
    pass(s);
    expect(creatureById(s, b.id)).toBeTruthy();
  });

  it('a dying Boggart drops its treasure (R-A16)', () => {
    const s = game();
    const b = summon(s, 'boggart');
    const t = s.treasures.find((x) => x.ownerId === 'p1')!;
    t.pos = { x: 3, y: 2 };
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: b.id });
    act(s, 'p0', { type: 'creatureTreasure', creatureId: b.id, op: 'pickUp' });
    s.turn.active = 1;
    place(s, 'p1', { x: 4, y: 2 });
    const kb = give(s, 'p1', 'conjuring-ka-bong');
    s.dice = [4];
    act(s, 'p1', { type: 'cast', cardId: kb, target: { kind: 'creature', creatureId: b.id } });
    pass(s);
    expect(creatureById(s, b.id)).toBeUndefined();
    expect(t.pos).toEqual({ x: 3, y: 2 });
    expect(t.carriedBy).toBeNull();
  });

  it('Minotaur: moves anywhere in its sight by a direct path, and may charge a wizard entering its sight', () => {
    const s = game();
    const mino = summon(s, 'minotaur', { x: 2, y: 3 });
    s.turn.movement = 3;
    act(s, 'p0', { type: 'activateCreature', creatureId: mino.id });
    const to = listActions(s, 'p0')
      .filter((a) => a.action.type === 'creatureMove')
      .map((a) => (a.action as any).to);
    expect(to.length).toBeGreaterThan(4);
    expect(listActions(s, 'p0').some((a) => a.kind === 'creatureAttack')).toBe(false);
    act(s, 'p0', { type: 'endActivation' });
    s.turn.active = 1;
    s.turn.movement = 3;
    place(s, 'p1', { x: 6, y: 4 });
    act(s, 'p1', { type: 'move', dir: 'N' });
    expect(s.pending[0]).toMatchObject({ kind: 'choice', playerId: 'p0', handler: 'minotaur-charge' });
    const life = P(s, 'p1').life;
    s.dice = [3];
    choose(s, 'charge');
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 4);
    expect(creatureById(s, mino.id)!.pos).toEqual(P(s, 'p1').pos);
  });

  it('Planar Call: finds the first creature from the bottom of the deck, or 2 dice to a creature (no attack)', () => {
    const s = game();
    const pc = give(s, 'p0', 'mythology-planar-call');
    const sum = give(s, 'p1', 'mythology-summon-grendel');
    P(s, 'p1').hand = P(s, 'p1').hand.filter((x) => x !== sum);
    s.deck.splice(3, 0, sum);
    act(s, 'p0', { type: 'cast', cardId: pc, target: { kind: 'none' }, params: { mode: 'search' } });
    pass(s);
    expect(P(s, 'p0').hand).toContain(sum);
    expect(s.turn.attacks).toBe(0);
  });
});

describe('relics', () => {
  it('one relic or one treasure (BF-R17); Eye of Horus stops magical damage', () => {
    const s = game();
    const eye = give(s, 'p0', 'mythology-eye-of-horus');
    act(s, 'p0', { type: 'cast', cardId: eye, target: { kind: 'none' } });
    expect(P(s, 'p0').items).toContain(eye);
    const t = s.treasures.find((x) => x.ownerId === 'p1')!;
    t.pos = { ...P(s, 'p0').pos };
    expect(listActions(s, 'p0').some((a) => a.action.type === 'pickUp' && (a.action as any).treasureId)).toBe(false);
    s.turn.active = 1;
    place(s, 'p1', { x: 2, y: 4 });
    const life = P(s, 'p0').life;
    const z = give(s, 'p1', 'cantrip-zot');
    act(s, 'p1', { type: 'cast', cardId: z, target: { kind: 'wizard', playerId: 'p0' }, params: { mode: 'damage' } });
    pass(s);
    expect(P(s, 'p0').life).toBe(life);
  });

  it("Hermes' Sandals: base speed +1 + a die this turn, once", () => {
    const s = game();
    const h = give(s, 'p0', 'mythology-hermes-sandals');
    act(s, 'p0', { type: 'cast', cardId: h, target: { kind: 'none' } });
    s.dice = [2];
    act(s, 'p0', { type: 'useItem', cardId: h, target: { kind: 'self' } });
    pass(s);
    expect(s.turn.movement).toBe(6);
    expect(listActions(s, 'p0').some((a) => a.action.type === 'useItem' && a.cardId === h)).toBe(false);
  });

  it("Ilmarinen's Astrolabe: maintained spells don't count against hand size", () => {
    const s = game();
    const a = give(s, 'p0', 'mythology-ilmarinens-astrolabe');
    act(s, 'p0', { type: 'cast', cardId: a, target: { kind: 'none' } });
    summon(s, 'grendel');
    expect(handCount(s, P(s, 'p0'))).toBe(P(s, 'p0').hand.length + 1);
  });

  it("Ilmarinen's Astrolabe: a reroll is marked on its die event, once per roll (wiz-war-ca86)", () => {
    const s = game();
    const a = give(s, 'p0', 'mythology-ilmarinens-astrolabe');
    act(s, 'p0', { type: 'cast', cardId: a, target: { kind: 'none' } });
    // find an RNG state whose next d4 is a 1
    while (randomInt({ rng: s.rng }, 4) !== 0) randomInt(s, 4);
    const before = withoutDieEvents(s).seq;
    const r = rollDie(s, { roller: 'p0', purpose: 'summon' });
    const ev = s.log[s.log.length - 1];
    expect(ev.type).toBe('die');
    expect(ev.data).toEqual({ value: r, purpose: 'summon', rerolled: 1 });
    expect(ev.msg?.key).toBe('log.dieReroll');
    expect(withoutDieEvents(s).seq).toBe(before);
    // a plain roll carries no reroll mark
    while (randomInt({ rng: s.rng }, 4) === 0) randomInt(s, 4);
    rollDie(s, { roller: 'p0', purpose: 'summon' });
    expect(s.log[s.log.length - 1].data).not.toHaveProperty('rerolled');
  });

  it("Thor's Hammer: 3 physical when thrown, and stays", () => {
    const s = game();
    const h = give(s, 'p0', 'mythology-thors-hammer');
    act(s, 'p0', { type: 'cast', cardId: h, target: { kind: 'none' } });
    const life = P(s, 'p1').life;
    act(s, 'p0', { type: 'useItem', cardId: h, target: p1 });
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 3);
    expect(P(s, 'p0').items).toContain(h);
  });
});

describe('Mythology spells', () => {
  it('Embrace of Jorogumo: pulled into your square, 1 damage, 1 stun', () => {
    const s = game();
    const c = give(s, 'p0', 'mythology-embrace-of-jorogumo');
    const life = P(s, 'p1').life;
    act(s, 'p0', { type: 'cast', cardId: c, target: p1 });
    pass(s);
    expect(P(s, 'p1').pos).toEqual({ x: 2, y: 2 });
    expect(P(s, 'p1').life).toBe(life - 1);
    expect(P(s, 'p1').stun).toBe(1);
  });

  it("Medusa's Gaze: 1 damage and rooted until the end of the target's next turn", () => {
    const s = game();
    const c = give(s, 'p0', 'mythology-medusas-gaze');
    act(s, 'p0', { type: 'cast', cardId: c, target: p1 });
    pass(s);
    act(s, 'p0', { type: 'endMoveCast' });
    act(s, 'p0', { type: 'draw', count: 0 });
    expect(s.turn.active).toBe(1);
    expect(listActions(s, 'p1').some((a) => a.action.type === 'move')).toBe(false);
    act(s, 'p1', { type: 'endMoveCast' });
    act(s, 'p1', { type: 'draw', count: 0 });
    act(s, 'p0', { type: 'endMoveCast' });
    act(s, 'p0', { type: 'draw', count: 0 });
    expect(listActions(s, 'p1').some((a) => a.action.type === 'move')).toBe(true);
  });

  it('Mercy of Quetzalcoatl: the damage goes to 0 and heals half', () => {
    const s = game();
    const mercy = give(s, 'p1', 'mythology-mercy-of-quetzalcoatl');
    const fb = give(s, 'p0', 'elemental-fireball');
    const life = P(s, 'p1').life;
    act(s, 'p0', { type: 'cast', cardId: fb, target: p1 });
    act(s, 'p1', { type: 'respond', cardId: mercy, target: { kind: 'spell', frameId: s.stack[0].id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(life + 2);
  });

  it('Phoenix Flames: a wizard at 0 life lives on at home with life = energy', () => {
    const s = game();
    const ph = give(s, 'p1', 'mythology-phoenix-flames');
    P(s, 'p1').life = 2;
    const fb = give(s, 'p0', 'elemental-fireball');
    act(s, 'p0', { type: 'cast', cardId: fb, target: p1 });
    pass(s);
    expect(s.pending[0]).toMatchObject({ handler: 'phoenix', playerId: 'p1' });
    choose(s, 'cast:');
    expect(P(s, 'p1').alive).toBe(true);
    expect(P(s, 'p1').life).toBe(1);
    expect(P(s, 'p1').pos).toEqual(s.board.homes.p1);
    expect(s.discard).toContain(ph);
  });

  it('Phoenix Flames: passing lets the wizard die and the killer score', () => {
    const s = game();
    give(s, 'p1', 'mythology-phoenix-flames');
    P(s, 'p1').life = 2;
    const fb = give(s, 'p0', 'elemental-fireball');
    act(s, 'p0', { type: 'cast', cardId: fb, target: p1 });
    pass(s);
    choose(s, 'pass');
    expect(P(s, 'p1').alive).toBe(false);
  });

  it('Phoenix Flames: takes control of a dying creature', () => {
    const s = game();
    const g = summon(s, 'grendel');
    give(s, 'p1', 'mythology-phoenix-flames');
    place(s, 'p1', { x: 3, y: 4 });
    s.turn.active = 1;
    s.turn.attacks = 0;
    const fb = give(s, 'p1', 'elemental-fireball');
    creatureById(s, g.id)!.life = 2;
    act(s, 'p1', { type: 'cast', cardId: fb, target: { kind: 'creature', creatureId: g.id } });
    pass(s);
    choose(s, 'cast:');
    expect(creatureById(s, g.id)).toMatchObject({ controller: 'p1', life: 1, pos: { x: 3, y: 4 } });
  });

  it('Siren Song: 4 damage less one per card given', () => {
    const s = game();
    for (let i = 0; i < 3; i++) give(s, 'p1', 'cantrip-zot');
    const c = give(s, 'p0', 'mythology-siren-song');
    const life = P(s, 'p1').life;
    act(s, 'p0', { type: 'cast', cardId: c, target: p1 });
    pass(s);
    choose(s, '1');
    expect(P(s, 'p1').life).toBe(life - 3);
    expect(P(s, 'p1').hand.length).toBe(2);
  });

  it('Wrath of Quetzalcoatl: a copy of the attack hits its caster', () => {
    const s = game();
    const w = give(s, 'p1', 'mythology-wrath-of-quetzalcoatl');
    const fb = give(s, 'p0', 'elemental-fireball');
    const life = P(s, 'p0').life;
    act(s, 'p0', { type: 'cast', cardId: fb, target: p1 });
    act(s, 'p1', { type: 'respond', cardId: w, target: { kind: 'spell', frameId: s.stack[0].id } });
    pass(s);
    expect(P(s, 'p0').life).toBe(life - 5);
  });

  it("Zeus' Fury: chosen targets take 1 lightning, 2 when carrying a treasure", () => {
    const s = game();
    place(s, 'p1', { x: 9, y: 9 });
    const t = s.treasures.find((x) => x.ownerId === 'p0')!;
    t.carriedBy = 'p1';
    t.pos = null;
    P(s, 'p1').treasure = t.id;
    const c = give(s, 'p0', 'mythology-zeus-fury');
    const life = P(s, 'p1').life;
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'none' } });
    const opt = (s.pending[0] as any).options.find((o: any) => o.label.includes('P1'));
    choose(s, opt.id);
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 2);
  });
});

describe('Minotaur charge setting (wiz-war-pjh.1.20)', () => {
  for (const rule of ['always', 'never'] as const)
    it(`${rule}: no question; ${rule === 'always' ? 'it charges' : 'it holds'}`, () => {
      const s = game();
      s.options = { ...s.options, minotaurCharge: rule };
      const mino = summon(s, 'minotaur', { x: 2, y: 3 });
      s.turn.active = 1;
      s.turn.movement = 3;
      place(s, 'p1', { x: 6, y: 4 });
      const life = P(s, 'p1').life;
      s.dice = [3];
      act(s, 'p1', { type: 'move', dir: 'N' });
      pass(s);
      expect(s.pending.some((d) => d.kind === 'choice')).toBe(false);
      expect(P(s, 'p1').life).toBe(rule === 'always' ? life - 4 : life);
      void mino;
    });
});
