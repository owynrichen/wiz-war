// Tests for surviving mutants of the Bestial Forces schools' printed creature attacks (wiz-war-czh.19.3,
// docs/architecture/change-safety.md#mutation-testing): Grendel, Genie, Boggart, Minotaur, the Drake and the Draconic
// attack spells. Frames are built directly so the dice and the board are exact; log events are checked by key and params.
import { afterEach, describe, expect, it } from 'vitest';
import { CREATURES, attacksOf, creatureById } from '../src/creatures.js';
import { TREASURE_LEGAL, TREASURE_OPS } from '../src/creatures.js';
import { edgeKeyOf } from '../src/board.js';
import { handLimit } from '../src/rules.js';
import { IMPLS } from '../src/registry.js';
import type { Creature, Frame, GameState } from '../src/types.js';
import { clearWalls, give, P, place, setup } from './helpers.js';
import '../src/index.js';

const open = (): GameState => {
  const s = setup();
  s.config.expansions = ['bestial-forces', 'malefic-curses'];
  s.turn.number = 9;
  s.turnsTaken = { p0: 3, p1: 3 };
  clearWalls(s);
  place(s, 'p0', { x: 1, y: 1 });
  place(s, 'p1', { x: 5, y: 2 });
  return s;
};
let n = 0;
const add = (s: GameState, kind: string, pos = { x: 4, y: 2 }, over: Partial<Creature> = {}): Creature => {
  const c: Creature = { id: `ks${++n}`, kind, controller: 'p0', summoner: 'p0', pos: { ...pos }, life: 8, stun: 0, effectId: '', ...over };
  (s.creatures ??= []).push(c);
  return c;
};
const frame = (s: GameState, target: unknown, over: Partial<Frame> = {}): Frame =>
  ({
    id: `fs${++n}`,
    kind: 'creature',
    cardId: '',
    defId: '',
    casterId: 'p0',
    target,
    params: {},
    energy: 0,
    energyCardIds: [],
    modifierCardIds: [],
    origin: { x: 0, y: 0 },
    status: 'resolve',
    queue: [],
    isSpell: false,
    isAttack: true,
    canceled: false,
    reduce: {},
    durationReduction: 0,
    mods: {},
    ...over,
  }) as Frame;
const events = (s: GameState, t: string) => s.log.filter((e) => e.type === t);
const wiz = (id: string) => ({ kind: 'wizard', playerId: id });
const life = (s: GameState, id: string) => P(s, id).life;

afterEach(() => {
  delete TREASURE_OPS.testkind;
});

describe('Grendel', () => {
  it('claws for 1 + a die, physical, and logs the roll with the die value', () => {
    const s = open();
    const c = add(s, 'grendel');
    s.dice = [3];
    attacksOf(s, c)[0].resolve(s, frame(s, wiz('p1')), c);
    expect(life(s, 'p1')).toBe(11);
    expect(events(s, 'roll')[0]).toMatchObject({ playerId: 'p0', data: { value: 3 }, msg: { key: 'myth.grendelRoll', params: { n: 4 } } });
  });

  it("smashes an adjacent object or wall in the creature's square, 1 + a die in cracks, not items, traps, outer walls or the far ones", () => {
    const s = open();
    const c = add(s, 'grendel', { x: 4, y: 2 });
    s.objects.push(
      { id: 'rb', kind: 'rosebush', pos: { x: 5, y: 2 }, cracks: 0 },
      { id: 'sb', kind: 'stone-block', pos: { x: 4, y: 2 }, cracks: 0 },
      { id: 'it', kind: 'item', pos: { x: 4, y: 3 }, cracks: 0 },
      { id: 'tr', kind: 'trap', pos: { x: 3, y: 2 }, cracks: 0 },
      { id: 'far', kind: 'rosebush', pos: { x: 8, y: 4 }, cracks: 0 },
    );
    const wall = s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'N')];
    Object.assign(wall, { kind: 'wall', maxCracks: 5 });
    const outer = s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'S')];
    Object.assign(outer, { kind: 'wall', maxCracks: 5, outer: true });
    const strong = s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'W')];
    Object.assign(strong, { kind: 'wall', maxCracks: null });
    const elsewhere = s.board.edges[edgeKeyOf({ x: 8, y: 4 }, 'N')];
    Object.assign(elsewhere, { kind: 'wall', maxCracks: 5 });
    const door = s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'E')];
    Object.assign(door, { kind: 'door', maxCracks: 3 });
    const atk = attacksOf(s, c)[1];
    expect(atk.label).toEqual({ key: 'creature.attack.smash' });
    const targets = atk.targets(s, c).map((t) => JSON.stringify(t));
    expect(targets.sort()).toEqual(
      [
        JSON.stringify({ kind: 'object', objectId: 'rb' }),
        JSON.stringify({ kind: 'object', objectId: 'sb' }),
        JSON.stringify({ kind: 'edge', key: wall.key }),
        JSON.stringify({ kind: 'edge', key: door.key }),
      ].sort(),
    );
    s.dice = [2];
    atk.resolve(s, frame(s, { kind: 'edge', key: wall.key }), c);
    expect(wall.cracks).toBe(3);
    expect(events(s, 'roll')[0]).toMatchObject({ data: { value: 2 }, msg: { key: 'myth.grendelRoll', params: { n: 3 } } });
    s.dice = [1];
    atk.resolve(s, frame(s, { kind: 'object', objectId: 'sb' }), c);
    expect(s.objects.find((o) => o.id === 'sb')!.cracks).toBe(2);
    atk.resolve(s, frame(s, { kind: 'none' }), c);
  });
});

describe('Genie', () => {
  it('its wish draws a card, makes the rest of the activation free, and ends no one; hand size grows by 2 per genie', () => {
    const s = open();
    const c = add(s, 'genie');
    s.turn.activation = { creatureId: c.id, movement: 3, attacks: 0, moved: false } as never;
    const hand = P(s, 'p0').hand.length;
    const atk = attacksOf(s, c)[0];
    expect(atk.isAttack).toBe(false);
    expect(atk.targets(s, c)).toEqual([{ kind: 'none' }]);
    atk.resolve(s, frame(s, { kind: 'none' }), c);
    expect(P(s, 'p0').hand.length).toBe(hand + 1);
    expect(s.turn.activation!.free).toBe(true);
    s.turn.activation = { creatureId: 'other', movement: 3, attacks: 0, moved: false } as never;
    atk.resolve(s, frame(s, { kind: 'none' }), c);
    expect(s.turn.activation!.free).toBeUndefined();
    const limit = handLimit(s, P(s, 'p0'));
    add(s, 'genie', { x: 6, y: 3 });
    add(s, 'genie', { x: 6, y: 4 }, { controller: 'p1' });
    expect(handLimit(s, P(s, 'p0'))).toBe(limit + 2);
    expect(handLimit(s, P(s, 'p1'))).toBe(handLimit(setup(), P(setup(), 'p1')) + 2);
  });
});

describe('Boggart', () => {
  it('may pick up a lying treasure on its square (ending its activation) and drop what it carries, logging both', () => {
    const s = open();
    const c = add(s, 'boggart', { x: 4, y: 2 });
    const t = s.treasures[0];
    t.carriedBy = null;
    t.pos = { x: 4, y: 2 };
    expect(TREASURE_LEGAL.boggart(s, c)).toEqual(['pickUp']);
    s.turn.activation = { creatureId: c.id, movement: 3, attacks: 0, moved: false } as never;
    TREASURE_OPS.boggart(s, c, 'pickUp');
    expect(t).toMatchObject({ carriedBy: c.id, pos: null });
    expect(c.carrying).toBe(t.id);
    expect(s.turn.activation).toBeUndefined();
    expect(events(s, 'creatureTreasure')[0]).toMatchObject({ playerId: 'p0', data: { creatureId: c.id, op: 'pickUp' }, msg: { key: 'myth.boggartTakes' } });
    expect(TREASURE_LEGAL.boggart(s, c)).toEqual(['drop']);
    TREASURE_OPS.boggart(s, c, 'pickUp');
    TREASURE_OPS.boggart(s, c, 'drop');
    expect(t).toMatchObject({ carriedBy: null, pos: { x: 4, y: 2 } });
    expect(c.carrying).toBeUndefined();
    expect(events(s, 'creatureTreasure')[1]).toMatchObject({ data: { op: 'drop' }, msg: { key: 'myth.boggartDrops' } });
    TREASURE_OPS.boggart(s, c, 'drop');
    expect(events(s, 'creatureTreasure')).toHaveLength(2);
    expect(TREASURE_LEGAL.boggart(s, add(s, 'boggart', { x: 8, y: 4 }))).toEqual([]);
  });

  it("a carried treasure of someone else's boggart is not picked up; a second pickup does nothing", () => {
    const s = open();
    const c = add(s, 'boggart', { x: 4, y: 2 });
    const [a, b] = s.treasures;
    a.carriedBy = null;
    a.pos = { x: 4, y: 2 };
    b.carriedBy = null;
    b.pos = { x: 4, y: 2 };
    TREASURE_OPS.boggart(s, c, 'pickUp');
    TREASURE_OPS.boggart(s, c, 'pickUp');
    expect([a, b].filter((t) => t.carriedBy === c.id)).toHaveLength(1);
  });

  it('evades attack spells on a 1 or 2 only, and only spells', () => {
    const s = open();
    const c = add(s, 'boggart');
    const { hitCreature } = require_creatures();
    s.dice = [2];
    expect(hitCreature(s, frame(s, { kind: 'creature', creatureId: c.id }, { isSpell: true }), c.id, 2)).toBe(0);
    expect(events(s, 'roll').at(-1)).toMatchObject({ data: { value: 2 }, msg: { key: 'myth.boggartRoll', params: { n: 2 } } });
    s.dice = [3];
    expect(hitCreature(s, frame(s, { kind: 'creature', creatureId: c.id }, { isSpell: true }), c.id, 2)).toBe(2);
    s.dice = [1];
    expect(hitCreature(s, frame(s, { kind: 'creature', creatureId: c.id }, { isSpell: false }), c.id, 2)).toBe(2);
    const g = add(s, 'grendel');
    s.dice = [1];
    expect(hitCreature(s, frame(s, { kind: 'creature', creatureId: g.id }, { isSpell: true }), g.id, 2)).toBe(2);
    expect(s.dice).toEqual([1]);
  });
});

import * as creaturesMod from '../src/creatures.js';
function require_creatures() {
  return creaturesMod;
}

describe('Minotaur', () => {
  it('moves only to squares it can see and reach by a direct path, never into a block or a creature', () => {
    const s = open();
    s.board.closedSeams = ['we', 'ns'];
    const c = add(s, 'minotaur', { x: 4, y: 2 });
    const to = CREATURES.minotaur.moveTargets!(s, c).map((p) => `${p.x},${p.y}`);
    expect(to).toContain('5,2');
    expect(to).toContain('9,2');
    expect(to).toContain('6,3');
    expect(to).not.toContain('4,2');
    s.objects.push({ id: 'sb', kind: 'stone-block', pos: { x: 6, y: 2 }, cracks: 0 });
    add(s, 'grendel', { x: 4, y: 3 });
    const blocked = CREATURES.minotaur.moveTargets!(s, c).map((p) => `${p.x},${p.y}`);
    expect(blocked).not.toContain('6,2');
    expect(blocked).not.toContain('4,3');
    s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'E')].kind = 'wall';
    expect(CREATURES.minotaur.moveTargets!(s, c).map((p) => `${p.x},${p.y}`)).not.toContain('5,2');
  });

  it("the charge goes into the wizard's square, then a die: 1 misses, else 4 physical; a dead or unreachable wizard is left alone", () => {
    const s = open();
    s.board.closedSeams = ['we', 'ns'];
    const c = add(s, 'minotaur', { x: 4, y: 2 });
    const atk = attacksOf(s, c)[0];
    expect(atk.label).toEqual({ key: 'creature.attack.charge' });
    expect(atk.targets(s, c)).toEqual([]);
    s.dice = [1];
    atk.resolve(s, frame(s, wiz('p1')), c);
    expect(c.pos).toEqual({ x: 5, y: 2 });
    expect(life(s, 'p1')).toBe(15);
    expect(events(s, 'roll').at(-1)).toMatchObject({ data: { value: 1 }, msg: { key: 'myth.minotaurRoll', params: { n: 1 } } });
    expect(events(s, 'creatureMove').at(-1)).toMatchObject({ playerId: 'p0', data: { creatureId: c.id, to: { x: 5, y: 2 } } });
    c.pos = { x: 4, y: 2 };
    s.dice = [2];
    atk.resolve(s, frame(s, wiz('p1')), c);
    expect(life(s, 'p1')).toBe(11);
    c.pos = { x: 4, y: 2 };
    P(s, 'p1').alive = false;
    atk.resolve(s, frame(s, wiz('p1')), c);
    expect(c.pos).toEqual({ x: 4, y: 2 });
    P(s, 'p1').alive = true;
    for (const d of ['N', 'E', 'S', 'W'] as const) s.board.edges[edgeKeyOf({ x: 5, y: 2 }, d)].kind = 'wall';
    atk.resolve(s, frame(s, wiz('p1')), c);
    expect(c.pos).toEqual({ x: 4, y: 2 });
    atk.resolve(s, frame(s, { kind: 'none' }), c);
  });

  it('charges a wizard who comes into its sight: asks first by default, always or never by the option, once a turn, not in the first round', () => {
    const run = (rule: 'always' | 'ask' | 'never' | undefined, mod?: (s: GameState) => void) => {
      const s = open();
      s.board.closedSeams = ['we', 'ns'];
      s.options = { ...s.options, ...(rule ? { minotaurCharge: rule } : {}) };
      add(s, 'minotaur', { x: 4, y: 2 }, { controller: 'p0' });
      mod?.(s);
      s.dice = [3];
      return s;
    };
    const enter = (s: GameState) => CREATURE_ENTER(s);
    function CREATURE_ENTER(s: GameState) {
      creaturesMod.creatureEnter; // keep import used
      return import_hooks().CREATURE_RULES.entered!(s, P(s, 'p1'));
    }
    const a = run('always');
    enter(a);
    expect(a.stack.length).toBe(1);
    expect(events(a, 'creatureAttack')[0]).toMatchObject({ playerId: 'p0', msg: { key: 'creature.attacks' } });
    const ask = run(undefined);
    enter(ask);
    expect(ask.pending[0]).toMatchObject({ kind: 'choice', playerId: 'p0', handler: 'minotaur-charge', data: { target: 'p1' } });
    expect((ask.pending[0] as { options: { id: string }[] }).options.map((o) => o.id)).toEqual(['charge', 'hold']);
    enter(ask);
    expect(ask.pending).toHaveLength(1);
    const never = run('never');
    enter(never);
    expect(never.pending).toEqual([]);
    expect(never.stack).toEqual([]);
    const own = run('always', (s) => void (s.creatures![0].controller = 'p1'));
    enter(own);
    expect(own.stack).toEqual([]);
    const first = run('always', (s) => {
      s.turn.number = 1;
      s.turnsTaken = { p0: 1, p1: 0 };
    });
    enter(first);
    expect(first.stack).toEqual([]);
    const twice = run('always');
    enter(twice);
    twice.stack = [];
    enter(twice);
    expect(twice.stack).toEqual([]);
    const hidden = run('always', (s) => void (s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'E')].kind = 'wall'));
    enter(hidden);
    expect(hidden.stack).toEqual([]);
    const busy = run('always', (s) => void (s.turn.activation = { creatureId: s.creatures![0].id, movement: 3, attacks: 0, moved: false } as never));
    enter(busy);
    expect(busy.stack).toEqual([]);
    const dead = run(undefined, (s) => void (P(s, 'p0').alive = false));
    enter(dead);
    expect(dead.pending).toEqual([]);
  });
});

import * as hooksMod from '../src/hooks.js';
function import_hooks() {
  return hooksMod;
}

describe('the Drake', () => {
  it('breathes 3 magical fire on an adjacent foe, and not on one out of reach', () => {
    const s = open();
    const c = add(s, 'drake', { x: 4, y: 2 });
    const atk = attacksOf(s, c)[0];
    expect(atk.label).toEqual({ key: 'creature.attack.fire' });
    expect(atk.targets(s, c)).toEqual([wiz('p1')]);
    atk.resolve(s, frame(s, wiz('p1')), c);
    expect(life(s, 'p1')).toBe(12);
    const hit = events(s, 'damage').find((e) => (e.msg as { key: string }).key === 'log.suffers')!;
    expect(hit.msg).toMatchObject({ params: { n: 3, magical: 'yes', element: 'fire' } });
    place(s, 'p1', { x: 9, y: 4 });
    expect(atk.targets(s, c)).toEqual([]);
    expect(creatureById(s, c.id)).toBeDefined();
  });
});

describe('Draconic attack spells', () => {
  const spell = (s: GameState, defId: string, target: unknown, over: Partial<Frame> = {}): Frame =>
    ({ ...frame(s, target, { kind: 'card', isSpell: true }), cardId: give(s, 'p0', defId), defId, origin: { ...P(s, 'p0').pos }, ...over }) as Frame;
  const run = (s: GameState, key: string, f: Frame) => IMPLS[key].resolve!(s, f);

  it('Fearsome Bite: a die physical, slows the target by what was dealt until its next turn, and logs the roll', () => {
    const s = open();
    s.dice = [3];
    const f = spell(s, 'draconic-fearsome-bite', wiz('p1'), { isAttack: true });
    run(s, 'fearsome-bite', f);
    expect(life(s, 'p1')).toBe(12);
    expect(events(s, 'roll')[0]).toMatchObject({ playerId: 'p0', data: { value: 3 }, msg: { key: 'draco.biteRoll', params: { n: 3 } } });
    const e = s.effects.find((x) => x.data?.bite)!;
    expect(e).toMatchObject({ target: { kind: 'wizard', playerId: 'p1' }, tokens: null, maintained: false, data: { bite: 3, owner: 'p1', until: 4 } });
    expect(baseSpeed(s, P(s, 'p1'))).toBe(0);
    s.turnsTaken.p1 = 4;
    expect(baseSpeed(s, P(s, 'p1'))).toBe(0);
    const t = open();
    t.dice = [1];
    run(t, 'fearsome-bite', spell(t, 'draconic-fearsome-bite', { kind: 'creature', creatureId: 'x' }));
    expect(t.effects.filter((x) => x.data?.bite)).toEqual([]);
    expect(life(t, 'p1')).toBe(15);
  });

  it('Fearsome Bite deals nothing, so slows no one, when the target takes no damage', () => {
    const s = open();
    s.dice = [1];
    P(s, 'p1').life = 1;
    run(s, 'fearsome-bite', spell(s, 'draconic-fearsome-bite', wiz('p1'), { isAttack: true }));
    expect(P(s, 'p1').alive).toBe(false);
    expect(s.effects.filter((x) => x.data?.bite)).toEqual([]);
  });

  it('Flame Breath: energy fire to the square, half (rounded down) to its neighbours, wizards, creatures and objects alike', () => {
    const s = open();
    s.board.closedSeams = ['we', 'ns'];
    place(s, 'p1', { x: 5, y: 2 });
    place(s, 'p0', { x: 6, y: 2 });
    const c = add(s, 'grendel', { x: 5, y: 2 }, { controller: 'p1', life: 10 });
    const d = add(s, 'grendel', { x: 5, y: 3 }, { controller: 'p1', life: 10 });
    s.objects.push({ id: 'rb', kind: 'rosebush', pos: { x: 5, y: 2 }, cracks: 0 });
    const f = spell(s, 'draconic-fearsome-bite', { kind: 'square', pos: { x: 5, y: 2 } }, { energy: 5, isAttack: true });
    run(s, 'flame-breath', f);
    expect(life(s, 'p1')).toBe(10);
    expect(life(s, 'p0')).toBe(13);
    expect(c.life).toBe(5);
    expect(d.life).toBe(8);
    expect(s.objects.find((o) => o.id === 'rb')).toBeUndefined();
    expect(f.mods.targets).toEqual(expect.arrayContaining(['p1', 'p0']));
    const t = open();
    t.board.closedSeams = ['we', 'ns'];
    place(t, 'p1', { x: 5, y: 2 });
    run(t, 'flame-breath', spell(t, 'draconic-fearsome-bite', { kind: 'square', pos: { x: 5, y: 2 } }, { energy: 1, isAttack: true }));
    expect(life(t, 'p1')).toBe(14);
    run(t, 'flame-breath', spell(t, 'draconic-fearsome-bite', { kind: 'none' }, { energy: 4 }));
    expect(life(t, 'p1')).toBe(14);
  });

  it('Raking Talons: energy physical damage, or takes an item or a treasure (kept by a wizard, dropped by a creature)', () => {
    const s = open();
    run(s, 'raking-talons', spell(s, 'draconic-raking-talons', wiz('p1'), { energy: 4, isAttack: true, params: { mode: 'damage' } }));
    expect(life(s, 'p1')).toBe(11);
    const t = open();
    const tr = t.treasures.find((x) => x.ownerId === 'p0')!;
    tr.carriedBy = 'p1';
    tr.pos = null;
    P(t, 'p1').treasure = tr.id;
    run(t, 'raking-talons', spell(t, 'draconic-raking-talons', wiz('p1'), { isAttack: true, params: { mode: 'take', treasure: true } }));
    expect(P(t, 'p0').treasure).toBe(tr.id);
    expect(P(t, 'p1').treasure).toBeNull();
    expect(t.turn.flags.endMoveCast).toBe(true);
    const u = open();
    const tr2 = u.treasures.find((x) => x.ownerId === 'p0')!;
    tr2.carriedBy = 'p1';
    tr2.pos = null;
    P(u, 'p1').treasure = tr2.id;
    const mine = u.treasures.find((x) => x.ownerId === 'p1')!;
    mine.carriedBy = 'p0';
    mine.pos = null;
    P(u, 'p0').treasure = mine.id;
    run(u, 'raking-talons', spell(u, 'draconic-raking-talons', wiz('p1'), { isAttack: true, params: { mode: 'take', treasure: true } }));
    expect(tr2).toMatchObject({ carriedBy: null, pos: { x: 1, y: 1 } });
    const v = open();
    const item = give(v, 'p1', 'elemental-fire-cloak');
    P(v, 'p1').hand = [];
    P(v, 'p1').items.push(item);
    run(v, 'raking-talons', spell(v, 'draconic-raking-talons', wiz('p1'), { isAttack: true, params: { mode: 'take', item } }));
    expect(P(v, 'p0').items).toContain(item);
    expect(P(v, 'p1').items).not.toContain(item);
    const w = open();
    const it2 = give(w, 'p1', 'elemental-fire-cloak');
    P(w, 'p1').hand = [];
    P(w, 'p1').items.push(it2);
    const k = add(w, 'drake', { x: 3, y: 3 });
    run(w, 'raking-talons', spell(w, 'draconic-raking-talons', wiz('p1'), { isAttack: true, params: { mode: 'take', item: it2, via: k.id }, ...{} }));
    expect(P(w, 'p0').items).not.toContain(it2);
    run(w, 'raking-talons', spell(w, 'draconic-raking-talons', wiz('p1'), { isAttack: true, params: { mode: 'take', item: 'not-carried' } }));
    expect(P(w, 'p1').items).not.toContain(it2);
  });

  it('Tail Slap: a die physical, up to energy squares away round corners but not through walls; a damaged wizard drops its one valuable', () => {
    const s = open();
    s.dice = [2];
    const f = spell(s, 'draconic-tail-slap', wiz('p1'), { isAttack: true });
    const item = give(s, 'p1', 'elemental-fire-cloak');
    P(s, 'p1').hand = [];
    P(s, 'p1').items.push(item);
    run(s, 'tail-slap', f);
    expect(life(s, 'p1')).toBe(13);
    expect(events(s, 'roll')[0]).toMatchObject({ data: { value: 2 }, msg: { key: 'draco.slapRoll', params: { n: 2 } } });
    expect(P(s, 'p1').items).toEqual([]);
    expect(s.objects.some((o) => o.cardId === item && o.pos.x === 5 && o.pos.y === 2)).toBe(true);
    const t = open();
    t.dice = [2];
    const a = give(t, 'p1', 'elemental-fire-cloak');
    const b = give(t, 'p1', 'elemental-fire-cloak');
    P(t, 'p1').hand = [];
    P(t, 'p1').items.push(a, b);
    run(t, 'tail-slap', spell(t, 'draconic-tail-slap', wiz('p1'), { isAttack: true }));
    expect(t.pending[0]).toMatchObject({ kind: 'choice', playerId: 'p0', handler: 'tail-slap', data: { target: 'p1' } });
    expect((t.pending[0] as { options: { id: string }[] }).options.map((o) => o.id)).toEqual([a, b]);
    const u = open();
    u.dice = [2];
    run(u, 'tail-slap', spell(u, 'draconic-tail-slap', { kind: 'creature', creatureId: add(u, 'grendel', { x: 4, y: 2 }, { controller: 'p1', life: 10 }).id }, { isAttack: true }));
    expect(u.creatures![0].life).toBe(8);
    const v = open();
    v.dice = [2];
    run(v, 'tail-slap', spell(v, 'draconic-tail-slap', { kind: 'none' }));
    expect(life(v, 'p1')).toBe(15);
  });

  it('Regeneration and Dragon Scales: heal a wizard or creature a point; scales take a point off and fire entirely', () => {
    const s = open();
    P(s, 'p0').life = 10;
    run(s, 'regeneration', spell(s, 'draconic-regeneration', wiz('p0')));
    expect(life(s, 'p0')).toBe(11);
    expect(events(s, 'heal').at(-1)).toMatchObject({ playerId: 'p0', msg: { key: 'draco.regen' } });
    const c = add(s, 'grendel', { x: 4, y: 2 }, { life: 5 });
    run(s, 'regeneration', spell(s, 'draconic-regeneration', { kind: 'creature', creatureId: c.id }));
    expect(c.life).toBe(6);
    run(s, 'regeneration', spell(s, 'draconic-regeneration', { kind: 'creature', creatureId: 'gone' }));
    const t = open();
    run(t, 'dragon-scales', spell(t, 'draconic-dragon-scales', wiz('p0')));
    expect(events(t, 'buff').at(-1)).toMatchObject({ playerId: 'p0', msg: { key: 'draco.scales' } });
    const { damageWizard } = require_rules();
    damageWizard(t, 'p0', 3, { magical: false, sourceId: null, isAttack: false });
    expect(life(t, 'p0')).toBe(13);
    damageWizard(t, 'p0', 3, { magical: true, element: 'fire', sourceId: null, isAttack: false });
    expect(life(t, 'p0')).toBe(13);
    damageWizard(t, 'p0', 3, { magical: true, element: 'water', sourceId: null, isAttack: false });
    expect(life(t, 'p0')).toBe(11);
    const k = add(t, 'grendel', { x: 4, y: 2 }, { life: 10 });
    run(t, 'dragon-scales', spell(t, 'draconic-dragon-scales', { kind: 'creature', creatureId: k.id }));
    const { damageCreature } = creaturesMod;
    damageCreature(t, k, 3, { magical: false, sourceId: null });
    expect(k.life).toBe(8);
    damageCreature(t, k, 3, { magical: true, element: 'fire', sourceId: null });
    expect(k.life).toBe(8);
  });

  it('Treasure Lust: your attacks give a wizard carrying treasure or a relic the choice to drop it or take 3 more', () => {
    const s = open();
    run(s, 'treasure-lust', spell(s, 'draconic-treasure-lust', wiz('p0')));
    expect(events(s, 'buff').at(-1)).toMatchObject({ playerId: 'p0', msg: { key: 'draco.lust', params: { name: 'P0' } } });
    const tr = s.treasures.find((x) => x.ownerId === 'p0')!;
    tr.carriedBy = 'p1';
    tr.pos = null;
    P(s, 'p1').treasure = tr.id;
    const hooks = import_hooks();
    void hooks;
    const fb = give(s, 'p0', 'elemental-fireball');
    applyAct(s, fb);
    expect(s.pending[0]).toMatchObject({ kind: 'choice', playerId: 'p1', handler: 'treasure-lust' });
    expect((s.pending[0] as { options: { id: string }[] }).options.map((o) => o.id)).toEqual(['take', 'treasure']);
  });
});

import { applyActionMut } from '../src/engine.js';
import { baseSpeed } from '../src/rules.js';
import * as rulesMod from '../src/rules.js';
function require_rules() {
  return rulesMod;
}
function applyAct(s: GameState, cardId: string) {
  s.turn.phase = 'moveCast';
  s.turn.active = 0;
  s.turn.movement = 3;
  applyActionMut(s, { playerId: 'p0', action: { type: 'cast', cardId, target: { kind: 'wizard', playerId: 'p1' } } });
}
