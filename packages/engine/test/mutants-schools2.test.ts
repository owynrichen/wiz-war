// More tests for surviving mutants of the Totem and Mythology school files (wiz-war-czh.19.3,
// docs/architecture/change-safety.md#mutation-testing). Frames are built directly so dice and board are exact.
import { describe, expect, it } from 'vitest';
import '../src/index.js';
import { maintainedTotems, totemsInPlay } from '../src/cards/totem.js';
import { damageCreature } from '../src/creatures.js';
import { IMPLS } from '../src/registry.js';
import { damageWizard } from '../src/rules.js';
import { CREATURE_RULES, SECTOR_ENTER, TURN_START, AFTER_MOVE, SEES, KEEP_TOKENS } from '../src/hooks.js';
import { attacksOf } from '../src/creatures.js';
import { applyActionMut } from '../src/engine.js';
import type { Creature, Frame, GameState, Target } from '../src/types.js';
import { clearWalls, give, P, place, setup } from './helpers.js';

const open = (): GameState => {
  const s = setup();
  s.config.expansions = ['bestial-forces', 'malefic-curses'];
  s.turn.number = 9;
  s.turnsTaken = { p0: 3, p1: 3 };
  clearWalls(s);
  place(s, 'p0', { x: 1, y: 1 });
  place(s, 'p1', { x: 2, y: 1 });
  return s;
};
let n = 0;
const frame = (s: GameState, defId: string, target: Target | { kind: string; [k: string]: unknown }, over: Partial<Frame> = {}): Frame =>
  ({
    id: `fz${++n}`,
    kind: 'card',
    cardId: give(s, 'p0', defId),
    defId,
    casterId: 'p0',
    target,
    params: {},
    energy: 0,
    energyCardIds: [],
    modifierCardIds: [],
    origin: { ...P(s, 'p0').pos },
    status: 'resolve',
    queue: [],
    isSpell: true,
    isAttack: false,
    canceled: false,
    reduce: {},
    durationReduction: 0,
    mods: {},
    ...over,
  }) as Frame;
const events = (s: GameState, t: string) => s.log.filter((e) => e.type === t);
const life = (s: GameState, id: string) => P(s, id).life;
const spirit = (s: GameState, sp: string, pos: { x: number; y: number }, owner = 'p0') => {
  const f = frame(s, `totem-spirit-of-the-${sp}`, { kind: 'square', pos }, { casterId: owner });
  IMPLS[`spirit-of-the-${sp}`].resolve!(s, f);
  return f;
};
const sector = (s: GameState, x: number, y: number) => s.board.squares[`${x},${y}`].sector;

describe('Totem spirits', () => {
  it('a spirit is an object with an effect on the square, owned by the caster, logged; an occupied square gets none', () => {
    const s = open();
    spirit(s, 'bear', { x: 1, y: 2 });
    const o = s.objects.find((x) => x.kind === 'spirit-of-the-bear')!;
    expect(o).toMatchObject({ pos: { x: 1, y: 2 }, ownerId: 'p0', cracks: 0 });
    expect(s.effects.some((e) => e.id === o.effectId)).toBe(true);
    expect(events(s, 'create')[0]).toMatchObject({ playerId: 'p0', data: { kind: 'spirit-of-the-bear', pos: { x: 1, y: 2 } }, msg: { key: 'totem.spirit', params: { name: 'P0' } } });
    spirit(s, 'cat', { x: 1, y: 2 });
    expect(s.objects.filter((x) => x.pos.x === 1 && x.pos.y === 2)).toHaveLength(1);
    IMPLS['spirit-of-the-owl'].resolve!(s, frame(s, 'totem-spirit-of-the-owl', { kind: 'wizard', playerId: 'p1' }));
    expect(s.objects.some((x) => x.kind === 'spirit-of-the-owl')).toBe(false);
  });

  it('is offered on adjacent visible empty squares, not on a creature, an item or across a wall', () => {
    const s = open();
    s.board.closedSeams = ['we', 'ns'];
    place(s, 'p0', { x: 3, y: 3 });
    place(s, 'p1', { x: 9, y: 4 });
    const ask = () => IMPLS['spirit-of-the-wolf'].variants!({ s, casterId: 'p0', origin: { x: 3, y: 3 }, energy: 0 } as never);
    const at = () => ask().map((x) => JSON.stringify((x.target as { pos: unknown }).pos));
    const all = [
      { x: 3, y: 2 },
      { x: 4, y: 3 },
      { x: 3, y: 4 },
      { x: 2, y: 3 },
    ].map((p) => JSON.stringify(p));
    expect(at()).toEqual(all);
    expect(ask()[1].label).toMatchObject({ key: 'totem.spiritAt', params: { pos: '4,3' } });
    s.objects.push({ id: 'x', kind: 'item', pos: { x: 4, y: 3 }, cracks: 0 });
    expect(at()).toEqual(all.filter((p) => p !== JSON.stringify({ x: 4, y: 3 })));
    s.objects = [];
    s.creatures = [{ id: 'k', kind: 'grendel', controller: 'p1', summoner: 'p1', pos: { x: 4, y: 3 }, life: 5, stun: 0, effectId: '' } as Creature];
    expect(at()).toEqual(all.filter((p) => p !== JSON.stringify({ x: 4, y: 3 })));
    s.creatures = [];
    s.board.edges['v:3,3'].kind = 'wall';
    expect(at()).toEqual(all.filter((p) => p !== JSON.stringify({ x: 2, y: 3 })));
  });

  it('a spirit is destroyed by 1 damage or crack', () => {
    const s = open();
    spirit(s, 'bear', { x: 1, y: 2 });
    const o = s.objects.find((x) => x.kind === 'spirit-of-the-bear')!;
    expect(o.cracks).toBe(0);
    const rules = import_rules();
    rules.damageObject(s, o.id, 1, undefined, 'p1');
    expect(s.objects.find((x) => x.id === o.id)).toBeUndefined();
  });

  it('Bear: 2 less damage while you stand in its sector', () => {
    const s = open();
    spirit(s, 'bear', { x: 1, y: 2 });
    damageWizard(s, 'p0', 5, { magical: false, sourceId: null, isAttack: false });
    expect(life(s, 'p0')).toBe(12);
    place(s, 'p0', { x: 9, y: 4 });
    expect(sector(s, 9, 4)).not.toBe(sector(s, 1, 2));
    damageWizard(s, 'p0', 5, { magical: false, sourceId: null, isAttack: false });
    expect(life(s, 'p0')).toBe(7);
    damageWizard(s, 'p1', 5, { magical: false, sourceId: null, isAttack: false });
    expect(life(s, 'p1')).toBe(10);
  });

  it('Cat: a step into its sector earns one free step, once, logged', () => {
    const s = open();
    spirit(s, 'cat', { x: 1, y: 2 });
    s.turn.movement = 3;
    const hook = AFTER_MOVE.find((h) => h.length === 2)!;
    for (const h of AFTER_MOVE) h(s, P(s, 'p0'));
    expect(s.turn.movement).toBe(4);
    expect(s.turn.flags.catFree).toBe(true);
    expect(events(s, 'move').at(-1)).toMatchObject({ playerId: 'p0', msg: { key: 'totem.cat', params: { name: 'P0' } } });
    for (const h of AFTER_MOVE) h(s, P(s, 'p0'));
    expect(s.turn.movement).toBe(4);
    expect(s.turn.flags.catFree).toBeUndefined();
    place(s, 'p0', { x: 9, y: 4 });
    for (const h of AFTER_MOVE) h(s, P(s, 'p0'));
    expect(s.turn.movement).toBe(4);
    void hook;
  });

  it("Owl sees all of its sector from inside it; Raven keeps its sector's temporary spells' energy", () => {
    const s = open();
    spirit(s, 'owl', { x: 1, y: 2 });
    spirit(s, 'raven', { x: 3, y: 3 });
    const sees = (from: { x: number; y: number }, to: { x: number; y: number }) => SEES.some((h) => h(s, 'p0', from, to));
    expect(sees({ x: 1, y: 1 }, { x: 3, y: 3 })).toBe(true);
    expect(sees({ x: 1, y: 1 }, { x: 8, y: 3 })).toBe(false);
    expect(sees({ x: 8, y: 3 }, { x: 1, y: 1 })).toBe(false);
    expect(SEES.some((h) => h(s, 'p1', { x: 1, y: 1 }, { x: 3, y: 3 }))).toBe(false);
    expect(KEEP_TOKENS.some((h) => h(s, P(s, 'p0')))).toBe(true);
    expect(KEEP_TOKENS.some((h) => h(s, P(s, 'p1')))).toBe(false);
    place(s, 'p0', { x: 9, y: 4 });
    expect(KEEP_TOKENS.some((h) => h(s, P(s, 'p0')))).toBe(false);
  });

  it('Serpent: another wizard entering or starting a turn in its sector loses 1 speed and takes 1 unreducible, once; not its owner', () => {
    const s = open();
    spirit(s, 'serpent', { x: 1, y: 2 });
    s.turn.active = 1;
    s.turn.phase = 'moveCast';
    s.turn.baseSpeed = 3;
    s.turn.movement = 3;
    const bite = (p: string) => {
      for (const h of SECTOR_ENTER) h(s, P(s, p));
    };
    bite('p1');
    expect(life(s, 'p1')).toBe(14);
    expect(s.turn.baseSpeed).toBe(2);
    expect(s.turn.movement).toBe(2);
    expect(events(s, 'damage')[0]).toMatchObject({ playerId: 'p1', msg: { key: 'totem.serpent', params: { name: 'P1' } } });
    bite('p0');
    expect(life(s, 'p0')).toBe(15);
    s.turn.baseSpeed = 0;
    s.turn.movement = 0;
    s.turn.phase = 'discardDraw';
    for (const h of TURN_START) h(s, P(s, 'p1'));
    expect(s.turn.baseSpeed).toBe(0);
    expect(life(s, 'p1')).toBe(13);
    place(s, 'p1', { x: 9, y: 4 });
    for (const h of TURN_START) h(s, P(s, 'p1'));
    expect(life(s, 'p1')).toBe(13);
  });

  it('Wolf: an attack by someone in its sector does 2 more to each wizard it damages, once per wizard', () => {
    const s = open();
    spirit(s, 'wolf', { x: 1, y: 2 });
    const f = frame(s, 'elemental-fireball', { kind: 'wizard', playerId: 'p1' }, { isAttack: true });
    s.stack.push(f);
    const { hitWizard } = import_engine();
    hitWizard(s, f, 'p1', 3, {});
    expect(life(s, 'p1')).toBe(10);
    expect(events(s, 'damage').some((e) => (e.msg as { key: string }).key === 'totem.wolf')).toBe(true);
    hitWizard(s, f, 'p1', 3, {});
    expect(life(s, 'p1')).toBe(7);
    hitWizard(s, f, 'p0', 3, {});
    expect(life(s, 'p0')).toBe(12);
  });
});

describe('Totem counting cards and creature', () => {
  it('counts every spirit and Totem Spirit, in a sector or everywhere, and the Totem spells a wizard maintains', () => {
    const s = open();
    spirit(s, 'bear', { x: 1, y: 2 });
    spirit(s, 'cat', { x: 3, y: 2 }, 'p1');
    s.creatures = [{ id: 'k', kind: 'totem-spirit', controller: 'p0', summoner: 'p0', pos: { x: 9, y: 4 }, life: 4, stun: 0, effectId: '' } as Creature];
    expect(totemsInPlay(s)).toBe(3);
    expect(totemsInPlay(s, sector(s, 1, 2))).toBe(2);
    expect(totemsInPlay(s, sector(s, 9, 4))).toBe(1);
    expect(maintainedTotems(s, 'p0')).toBe(1);
    expect(maintainedTotems(s, 'p1')).toBe(1);
    s.effects[0].maintained = false;
    expect(maintainedTotems(s, 'p0')).toBe(0);
  });

  it('the Totem Spirit strikes for the Totems in play, magical', () => {
    const s = open();
    spirit(s, 'bear', { x: 1, y: 2 });
    const c: Creature = { id: 'k', kind: 'totem-spirit', controller: 'p0', summoner: 'p0', pos: { x: 2, y: 2 }, life: 4, stun: 0, effectId: '' };
    s.creatures = [c];
    const atk = attacksOf(s, c)[0];
    expect(atk.label).toEqual({ key: 'creature.attack.strike' });
    expect(atk.targets(s, c).length).toBeGreaterThan(0);
    atk.resolve(s, frame(s, 'totem-feral-strike', { kind: 'wizard', playerId: 'p1' }, { kind: 'creature', isAttack: true }), c);
    expect(life(s, 'p1')).toBe(13);
    void damageCreature;
  });

  it('Primal Scream hurts every wizard, the caster too, by the Totems in their own sector; the others are not named', () => {
    const s = open();
    spirit(s, 'owl', { x: 1, y: 2 });
    spirit(s, 'cat', { x: 3, y: 3 });
    place(s, 'p1', { x: 9, y: 4 });
    const f = frame(s, 'totem-primal-scream', { kind: 'none' }, { isAttack: true });
    IMPLS['primal-scream'].resolve!(s, f);
    expect(life(s, 'p0')).toBe(13);
    expect(life(s, 'p1')).toBe(15);
    expect(f.mods.targets).toEqual(['p0']);
  });

  it('Feral Strike: a die physical; with more maintained Totems than the target it cannot be cancelled or evaded', () => {
    const s = open();
    s.dice = [3];
    const f = frame(s, 'totem-feral-strike', { kind: 'wizard', playerId: 'p1' }, { isAttack: true });
    IMPLS['feral-strike'].onCast!(s, f);
    expect(f.mods.feral).toBeUndefined();
    IMPLS['feral-strike'].resolve!(s, f);
    expect(life(s, 'p1')).toBe(12);
    expect(events(s, 'roll')[0]).toMatchObject({ data: { value: 3 }, msg: { key: 'totem.feralRoll', params: { n: 3 } } });
    spirit(s, 'bear', { x: 1, y: 2 });
    const g = frame(s, 'totem-feral-strike', { kind: 'wizard', playerId: 'p1' }, { isAttack: true });
    IMPLS['feral-strike'].onCast!(s, g);
    expect(g.mods.feral).toBe(true);
    expect(g.mods.uncancelable).toBe(true);
  });

  it('Wrath of the Ancestors: hurts the picker for 2 plus your maintained Totems, from your home sector only', () => {
    const s = open();
    const f = frame(s, 'totem-wrath-of-the-ancestors', { kind: 'spell', frameId: 'gone' });
    IMPLS['wrath-of-the-ancestors'].resolve!(s, f);
    expect(life(s, 'p1')).toBe(15);
    spirit(s, 'bear', { x: 1, y: 2 });
    const pick = frame(s, 'elemental-fireball', { kind: 'treasure', treasureId: 't' }, { kind: 'pickup', casterId: 'p1' });
    s.stack.push(pick);
    const w = frame(s, 'totem-wrath-of-the-ancestors', { kind: 'spell', frameId: pick.id });
    IMPLS['wrath-of-the-ancestors'].resolve!(s, w);
    expect(life(s, 'p1')).toBe(12);
    expect(events(s, 'damage').find((e) => (e.msg as { key: string }).key === 'totem.wrathHits')).toMatchObject({ playerId: 'p1', msg: { params: { name: 'P1', n: 3 } } });
    const ctx = { s, casterId: 'p0', origin: P(s, 'p0').pos, energy: 0 } as never;
    s.cards.k = { id: 'k', defId: 'elemental-fireball' };
    expect(IMPLS['wrath-of-the-ancestors'].counterVariants!(ctx, { ...pick, target: { kind: 'treasure', treasureId: 't' } } as Frame)).toHaveLength(
      sector(s, P(s, 'p1').pos.x, P(s, 'p1').pos.y) === sector(s, s.board.homes.p0.x, s.board.homes.p0.y) ? 1 : 0,
    );
    expect(IMPLS['wrath-of-the-ancestors'].counterVariants!(ctx, { ...pick, kind: 'card' } as Frame)).toEqual([]);
    expect(IMPLS['wrath-of-the-ancestors'].counterVariants!(ctx, { ...pick, casterId: 'p0' } as Frame)).toEqual([]);
    expect(IMPLS['wrath-of-the-ancestors'].counterVariants!(ctx, { ...pick, target: { kind: 'wizard', playerId: 'p1' } } as Frame)).toEqual([]);
  });
});

import * as rulesMod from '../src/rules.js';
import * as engineMod from '../src/engine.js';
function import_rules() {
  return rulesMod;
}
function import_engine() {
  return engineMod;
}
void CREATURE_RULES;
void applyActionMut;
