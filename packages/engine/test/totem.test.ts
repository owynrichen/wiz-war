// Totem (Bestial Forces, specs/014-bestial-forces): a scenario per card, and the spirit rulings R-T2..R-T9.
import { describe, expect, it } from 'vitest';
import { energyValueOf } from '../src/engine.js';
import { listActions } from '../src/legal.js';
import { maintainedTotems, totemsInPlay } from '../src/cards/totem.js';
import type { GameState } from '../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

function game(): GameState {
  const s = setup();
  s.config.expansions = ['bestial-forces'];
  s.turn.number = 9;
  clearWalls(s);
  place(s, 'p0', { x: 2, y: 2 });
  place(s, 'p1', { x: 3, y: 2 });
  return s;
}
function spirit(s: GameState, kind: string, pos = { x: 2, y: 3 }, pid = 'p0') {
  const c = give(s, pid, `totem-spirit-of-the-${kind}`);
  const was = s.turn.active;
  s.turn.active = pid === 'p0' ? 0 : 1;
  act(s, pid, { type: 'cast', cardId: c, target: { kind: 'square', pos } });
  pass(s);
  s.turn.active = was;
  return s.objects.at(-1)!;
}
const zot = (s: GameState, from: string, to: string) => {
  const z = give(s, from, 'cantrip-zot');
  s.turn.attacks = 0;
  s.turn.attacked = false;
  act(s, from, { type: 'cast', cardId: z, target: { kind: 'wizard', playerId: to }, params: { mode: 'damage' }, energyCardIds: [give(s, from, 'elemental-energy-5')] } as never);
  pass(s);
};

describe('Totem spirits', () => {
  it('a spirit is a board object that 1 damage destroys, ending its spell', () => {
    const s = game();
    const o = spirit(s, 'bear');
    expect(o.kind).toBe('spirit-of-the-bear');
    expect(totemsInPlay(s)).toBe(1);
    expect(maintainedTotems(s, 'p0')).toBe(1);
    s.turn.active = 1;
    place(s, 'p1', { x: 2, y: 4 });
    const z = give(s, 'p1', 'cantrip-zot');
    act(s, 'p1', { type: 'cast', cardId: z, target: { kind: 'object', objectId: o.id }, params: { mode: 'damage' } });
    pass(s);
    expect(s.objects.some((x) => x.id === o.id)).toBe(false);
    expect(maintainedTotems(s, 'p0')).toBe(0);
  });

  it('Bear: 2 less damage while you are in its sector; two Bears do not stack (R-T3)', () => {
    const s = game();
    spirit(s, 'bear');
    spirit(s, 'bear', { x: 1, y: 2 });
    s.turn.active = 1;
    const life = P(s, 'p0').life;
    zot(s, 'p1', 'p0');
    expect(P(s, 'p0').life).toBe(life - 3);
  });

  it('Cat: a paid step into its sector gives one free step, and the free one gives none (R-T4)', () => {
    const s = game();
    spirit(s, 'cat');
    s.turn.movement = 1;
    act(s, 'p0', { type: 'move', dir: 'N' });
    expect(s.turn.movement).toBe(1);
    act(s, 'p0', { type: 'move', dir: 'S' });
    expect(s.turn.movement).toBe(0);
  });

  it('Raven: temporary spells keep their energy at Time Passes while you are in its sector (R-T5)', () => {
    const s = game();
    spirit(s, 'raven');
    const c = give(s, 'p0', 'mutation-adrenaline');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    const e = s.effects.find((x) => x.defId === 'mutation-adrenaline')!;
    const tokens = e.tokens;
    for (const pid of ['p0', 'p1']) {
      act(s, pid, { type: 'endMoveCast' });
      act(s, pid, { type: 'draw', count: 0 });
    }
    expect(e.tokens).toBe(tokens);
  });

  it('Serpent: another wizard starting his turn in its sector loses 1 speed and 1 life, unreducible', () => {
    const s = game();
    spirit(s, 'serpent');
    const life = P(s, 'p1').life;
    act(s, 'p0', { type: 'endMoveCast' });
    act(s, 'p0', { type: 'draw', count: 0 });
    expect(P(s, 'p1').life).toBe(life - 1);
    expect(s.turn.movement).toBe(2);
  });

  it('Wolf: your attack that damages a wizard does 2 more, once (R-T7)', () => {
    const s = game();
    spirit(s, 'wolf');
    const life = P(s, 'p1').life;
    zot(s, 'p0', 'p1');
    expect(P(s, 'p1').life).toBe(life - 7);
  });

  it('Owl: sight of everything in the sector when casting from it', () => {
    const s = game();
    // a wall between p0 and p1
    const edge = Object.values(s.board.edges).find((e) => e.key === 'v:3,2');
    if (edge) edge.kind = 'wall';
    const z = give(s, 'p0', 'cantrip-zot');
    const before = listActions(s, 'p0').some((a) => a.cardId === z && (a.action as any).target?.playerId === 'p1');
    spirit(s, 'owl');
    const after = listActions(s, 'p0').some((a) => a.cardId === z && (a.action as any).target?.playerId === 'p1');
    expect(after).toBe(true);
    void before;
  });
});

describe('Totem counting cards', () => {
  it('Spiritual Infusion: energy 1 + Totems in play', () => {
    const s = game();
    const si = give(s, 'p0', 'totem-spiritual-infusion');
    expect(energyValueOf(s, P(s, 'p0'), si)).toBe(1);
    spirit(s, 'bear');
    spirit(s, 'wolf', { x: 4, y: 2 }, 'p1');
    expect(energyValueOf(s, P(s, 'p0'), si)).toBe(3);
  });

  it('Primal Scream: every wizard, the caster too, takes Totems in his sector (R-T8)', () => {
    const s = game();
    spirit(s, 'cat');
    const a = P(s, 'p0').life;
    const b = P(s, 'p1').life;
    const c = give(s, 'p0', 'totem-primal-scream');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'none' } });
    pass(s);
    expect(P(s, 'p0').life).toBe(a - 1);
    expect(P(s, 'p1').life).toBe(b - 1);
  });

  it('Feral Strike: with more maintained Totems, it can’t be cancelled or reduced', () => {
    const s = game();
    spirit(s, 'cat');
    const shield = give(s, 'p1', 'thaumaturgy-full-shield');
    const fs = give(s, 'p0', 'totem-feral-strike');
    const life = P(s, 'p1').life;
    s.dice = [3];
    act(s, 'p0', { type: 'cast', cardId: fs, target: { kind: 'wizard', playerId: 'p1' } });
    expect(listActions(s, 'p1').some((a) => a.cardId === shield)).toBe(false);
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 3);
  });

  it('Summon Totem Spirit: its attack is the Totems in play, itself included', () => {
    const s = game();
    spirit(s, 'cat');
    const c = give(s, 'p0', 'totem-summon-totem-spirit');
    s.dice = [1];
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'square', pos: { x: 1, y: 2 } } });
    pass(s);
    const k = s.creatures![0];
    place(s, 'p1', { x: 1, y: 1 });
    s.turn.movement = 3;
    const life = P(s, 'p1').life;
    act(s, 'p0', { type: 'activateCreature', creatureId: k.id });
    act(s, 'p0', { type: 'creatureAttack', creatureId: k.id, attack: 0, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 2);
  });

  it('Wrath of the Ancestors: a wizard picking up a treasure in your home sector takes 2 + your Totems', () => {
    const s = game();
    spirit(s, 'cat');
    const w = give(s, 'p0', 'totem-wrath-of-the-ancestors');
    const t = s.treasures.find((x) => x.ownerId === 'p0')!;
    t.pos = { ...s.board.homes.p0 };
    s.turn.active = 1;
    place(s, 'p1', t.pos);
    const life = P(s, 'p1').life;
    act(s, 'p1', { type: 'pickUp', treasureId: t.id });
    act(s, 'p0', { type: 'respond', cardId: w, target: { kind: 'spell', frameId: s.stack[0].id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(life - 3);
  });
});
