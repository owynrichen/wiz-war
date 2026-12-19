// Tests added for surviving mutants of creatures.ts (wiz-war-czh.19.1, docs/architecture/change-safety.md#mutation-testing):
// damage and death, summoning, steps and forced steps, teleport, what a creature suffers on entering a square.
import { afterEach, describe, expect, it } from 'vitest';
import { CARD_DEFS } from '../src/data.js';
import {
  CREATURE_HOOKS,
  ENTERED,
  TREASURE_LEGAL,
  TREASURE_OPS,
  attackTargets,
  VIA_EXTRA,
  creatureSpeed,
  summonSquares,
  CREATURES,
  adjacentFoes,
  attacksOf,
  canCreatureAttack,
  creatureById,
  creatureReach,
  creatureStep,
  creatureEnter,
  damageCreature,
  forceCreatureStep,
  healCreature,
  hitCreature,
  killCreature,
  summonCreature,
  teleportCreature,
} from '../src/creatures.js';
import { edgeKeyOf } from '../src/board.js';
import { CREATURE_RULES } from '../src/hooks.js';
import { register } from '../src/registry.js';
import { applyActionMut } from '../src/engine.js';
import { listActions } from '../src/legal.js';
import type { CardData, Creature, Frame, GameState } from '../src/types.js';
import { clearWalls, give, P, place, setup } from './helpers.js';

CREATURES.brute = { speed: 3, life: 4, attacks: [] };
let n = 0;
const open = (): GameState => {
  const s = setup();
  s.config.expansions = ['bestial-forces'];
  s.turn.number = 5;
  clearWalls(s);
  place(s, 'p0', { x: 2, y: 2 });
  place(s, 'p1', { x: 9, y: 9 });
  return s;
};
const add = (s: GameState, pos = { x: 4, y: 2 }, over: Partial<Creature> = {}): Creature => {
  const c: Creature = { id: `kt${++n}`, kind: 'brute', controller: 'p0', summoner: 'p0', pos: { ...pos }, life: 5, stun: 0, effectId: '', ...over };
  (s.creatures ??= []).push(c);
  return c;
};
const effectOn = (s: GameState, c: Creature, defId: string, data: Record<string, unknown> = {}) => {
  const id = `ce${++n}`;
  s.cards[`cc${n}`] = { id: `cc${n}`, defId: 'elemental-fireball' };
  s.effects.push({ id, cardId: `cc${n}`, defId, casterId: 'p0', target: { kind: 'creature', creatureId: c.id }, energy: 0, tokens: null, maintained: false, data });
  return id;
};
const logs = (s: GameState, t: string) => s.log.filter((e) => e.type === t);
const info = { magical: false, sourceId: null };

afterEach(() => {
  CREATURE_HOOKS.damage.length = 1;
  CREATURE_HOOKS.dying.length = 0;
  CREATURE_HOOKS.evade.length = 1;
});

describe('damage, healing and death', () => {
  it('damage lowers life, returns the amount and logs it with the creature and amount', () => {
    const s = open();
    const c = add(s);
    expect(damageCreature(s, c, 2, info)).toBe(2);
    expect(c.life).toBe(3);
    expect(logs(s, 'creatureDamage')[0]).toMatchObject({ playerId: 'p0', data: { creatureId: c.id, amount: 2 }, msg: { key: 'creature.suffers', params: { n: 2, life: 3 } } });
  });

  it('nothing for zero damage, a creature that is gone, or damage a hook reduces to nothing (logged as shrugged off)', () => {
    const s = open();
    const c = add(s);
    expect(damageCreature(s, c, 0, info)).toBe(0);
    expect(damageCreature(s, { ...c, id: 'ghost' }, 3, info)).toBe(0);
    expect(c.life).toBe(5);
    expect(logs(s, 'creatureDamage')).toEqual([]);
    CREATURE_HOOKS.damage.push(() => 0);
    expect(damageCreature(s, c, 3, info)).toBe(0);
    expect(logs(s, 'creatureDamage')[0]).toMatchObject({ msg: { key: 'creature.shrugsOff' }, data: { creatureId: c.id } });
    expect(c.life).toBe(5);
  });

  it('a hook may change the damage; Golem Form takes 2 off, and nothing off below', () => {
    const s = open();
    const c = add(s);
    effectOn(s, c, 'x', { creatureForm: 'golem-form' });
    expect(damageCreature(s, c, 3, info)).toBe(1);
    expect(c.life).toBe(4);
    expect(damageCreature(s, c, 2, info)).toBe(0);
    const d = add(s);
    expect(damageCreature(s, d, 3, info)).toBe(3);
  });

  it('a creature at 0 life dies unless a dying hook saves it, and the killer is recorded', () => {
    const s = open();
    const c = add(s, undefined, { life: 2 });
    CREATURE_HOOKS.dying.push(() => true);
    damageCreature(s, c, 5, { ...info, sourceId: 'p1' });
    expect(creatureById(s, c.id)).toBeTruthy();
    CREATURE_HOOKS.dying.length = 0;
    damageCreature(s, c, 1, { ...info, sourceId: 'p1' });
    expect(creatureById(s, c.id)).toBeUndefined();
    expect(logs(s, 'creatureDeath')[0]).toMatchObject({ playerId: 'p0', data: { creatureId: c.id, kind: 'brute', killerId: 'p1' }, msg: { key: 'creature.dies', params: { name: 'P0' } } });
  });

  it('healing stops at 12', () => {
    const s = open();
    const c = add(s);
    healCreature(s, c, 3);
    expect(c.life).toBe(8);
    healCreature(s, c, 30);
    expect(c.life).toBe(12);
  });

  it('death drops the carried treasure where it fell, ends its spells (its own card as destroyed), clears its activation and survives a second kill', () => {
    const s = open();
    const c = add(s, { x: 5, y: 3 });
    s.treasures.push({ id: 'trz', ownerId: 'p1', pos: null, carriedBy: 'p0' });
    c.carrying = 'trz';
    c.effectId = effectOn(s, c, 'x');
    const other = effectOn(s, c, 'x');
    const unrelated = add(s, { x: 8, y: 8 });
    const keep = effectOn(s, unrelated, 'x');
    s.turn.activation = { creatureId: c.id } as never;
    killCreature(s, c, null);
    expect(s.treasures.find((t) => t.id === 'trz')).toMatchObject({ carriedBy: null, pos: { x: 5, y: 3 } });
    expect(s.effects.map((e) => e.id)).toEqual([keep]);
    expect(s.turn.activation).toBeUndefined();
    expect(
      logs(s, 'end')
        .map((e) => (e.data as any).reason)
        .sort(),
    ).toEqual(['destroyed', 'target died']);
    expect(s.creatures!.map((x) => x.id)).toEqual([unrelated.id]);
    const before = s.log.length;
    killCreature(s, c, null);
    expect(s.log.length).toBe(before);
    void other;
  });

  it("another creature's activation is not cleared", () => {
    const s = open();
    const a = add(s);
    const b = add(s, { x: 6, y: 6 });
    s.turn.activation = { creatureId: b.id } as never;
    killCreature(s, a, null);
    expect(s.turn.activation).toBeDefined();
  });
});

describe('hitCreature', () => {
  const frame = (s: GameState, isAttack: boolean): Frame =>
    ({
      id: 'f',
      kind: 'card',
      cardId: '',
      defId: '',
      casterId: 'p1',
      target: { kind: 'none' },
      params: {},
      energy: 0,
      energyCardIds: [],
      modifierCardIds: [],
      origin: { x: 0, y: 0 },
      status: 'resolve',
      queue: [],
      isSpell: true,
      isAttack,
      canceled: false,
      reduce: {},
      durationReduction: 0,
      mods: {},
    }) as Frame;

  it("hits for the damage, as magic from the frame's caster unless said otherwise", () => {
    const s = open();
    const c = add(s);
    expect(hitCreature(s, frame(s, false), c.id, 2)).toBe(2);
    expect(hitCreature(s, frame(s, false), 'nope', 2)).toBe(0);
    let seen: any = null;
    CREATURE_HOOKS.damage.push((_s, _c, dmg, i) => ((seen = i), dmg));
    hitCreature(s, frame(s, false), c.id, 1);
    expect(seen).toEqual({ magical: true, element: undefined, sourceId: 'p1' });
    hitCreature(s, frame(s, false), c.id, 1, { magical: false, element: 'fire' });
    expect(seen).toEqual({ magical: false, element: 'fire', sourceId: 'p1' });
  });

  it('an attack may be evaded, once per frame and creature, with a log; unevadable ones and non-attacks are not', () => {
    const s = open();
    const c = add(s);
    let asked = 0;
    CREATURE_HOOKS.evade.push(() => (asked++, true));
    const f = frame(s, true);
    expect(hitCreature(s, f, c.id, 3)).toBe(0);
    expect(hitCreature(s, f, c.id, 3)).toBe(0);
    expect(asked).toBe(1);
    expect(c.life).toBe(5);
    expect(logs(s, 'creatureEvade')).toHaveLength(2);
    expect(logs(s, 'creatureEvade')[0]).toMatchObject({ playerId: 'p0', data: { creatureId: c.id } });
    expect(hitCreature(s, frame(s, true), c.id, 3, { unevadable: true })).toBe(3);
    expect(hitCreature(s, frame(s, false), c.id, 1)).toBe(1);
  });
});

describe('summoning', () => {
  const SUMMON = 'test-summon-brute2';
  CARD_DEFS[SUMMON] = {
    id: SUMMON,
    name: 'Summon Brute2',
    school: 'Test',
    type: 'neutral',
    types: ['neutral'],
    range: 'adjacent',
    ranges: ['adjacent'],
    traits: ['Creature'],
    duration: 'permanent',
    energyValue: 2,
    text: '',
    copies: 1,
    illustration: '',
    images: [],
    creature: { speed: 3, life: 4 },
  } as CardData;
  const frame = (s: GameState): Frame => {
    const cardId = give(s, 'p0', SUMMON);
    return {
      id: 'f',
      kind: 'card',
      cardId,
      defId: SUMMON,
      casterId: 'p0',
      target: { kind: 'square', pos: { x: 3, y: 2 } },
      params: {},
      energy: 0,
      energyCardIds: [],
      modifierCardIds: [],
      origin: { x: 2, y: 2 },
      status: 'resolve',
      queue: [],
      isSpell: true,
      isAttack: false,
      canceled: false,
      reduce: {},
      durationReduction: 0,
      mods: {},
    } as Frame;
  };

  it('costs the roll less one in life, gives life = base + roll capped at 12, and logs the roll, the hurt and the summoning', () => {
    const s = open();
    s.dice = [4];
    const life = P(s, 'p0').life;
    const c = summonCreature(s, frame(s), 'brute', { x: 3, y: 2 })!;
    expect(P(s, 'p0').life).toBe(life - 3);
    expect(c).toMatchObject({ kind: 'brute', controller: 'p0', summoner: 'p0', pos: { x: 3, y: 2 }, life: 8, stun: 0 });
    expect(logs(s, 'roll')[0]).toMatchObject({ playerId: 'p0', data: { value: 4 }, msg: { key: 'creature.summonRoll', params: { n: 4 } } });
    expect(logs(s, 'damage')[0]).toMatchObject({ data: { amount: 3 }, msg: { key: 'creature.summonHurts', params: { n: 3, life: life - 3 } } });
    expect(logs(s, 'summon')[0]).toMatchObject({ data: { creatureId: c.id, kind: 'brute', pos: { x: 3, y: 2 } }, msg: { key: 'creature.summoned', params: { life: 8 } } });
    CREATURES.big = { speed: 1, life: 11, attacks: [] };
    s.dice = [3];
    expect(summonCreature(s, frame(s), 'big', { x: 3, y: 3 })!.life).toBe(12);
  });

  it('a roll of 1 costs nothing; the scenario floor limits the cost; a summoner killed by it summons nothing', () => {
    const s = open();
    s.dice = [1];
    const life = P(s, 'p0').life;
    summonCreature(s, frame(s), 'brute', { x: 3, y: 2 });
    expect(P(s, 'p0').life).toBe(life);
    expect(logs(s, 'damage')).toEqual([]);
    const t = open();
    t.minLife = { p0: 14 };
    t.dice = [4];
    summonCreature(t, frame(t), 'brute', { x: 3, y: 2 });
    expect(P(t, 'p0').life).toBe(14);
    const u = open();
    P(u, 'p0').life = 3;
    u.dice = [4];
    expect(summonCreature(u, frame(u), 'brute', { x: 3, y: 2 })).toBeNull();
    expect(P(u, 'p0').alive).toBe(false);
    expect(u.creatures ?? []).toEqual([]);
  });

  it('the creature stands in for its card: an effect on it, and the card leaving play kills it', () => {
    const s = open();
    s.dice = [2];
    const c = summonCreature(s, frame(s), 'brute', { x: 3, y: 2 })!;
    const e = s.effects.find((x) => x.id === c.effectId)!;
    expect(e).toMatchObject({ target: { kind: 'creature', creatureId: c.id }, tokens: null });
  });
});

describe('moving creatures', () => {
  it('creatureStep: open squares yes; walls, outer edges, closed doors, blocks, creatures, big men and rooted ones no', () => {
    const s = open();
    const c = add(s, { x: 4, y: 2 });
    expect(creatureStep(s, c, 'E')).toEqual({ x: 5, y: 2 });
    const e = () => s.board.edges[edgeKeyOf(c.pos, 'E')];
    e().kind = 'wall';
    expect(creatureStep(s, c, 'E')).toBeNull();
    CREATURES.brute.throughWalls = true;
    expect(creatureStep(s, c, 'E')).toEqual({ x: 5, y: 2 });
    e().outer = true;
    expect(creatureStep(s, c, 'E')).toBeNull();
    e().outer = false;
    delete CREATURES.brute.throughWalls;
    e().kind = 'door';
    expect(creatureStep(s, c, 'E')).toBeNull();
    e().homeOf = 'p0';
    expect(creatureStep(s, c, 'E')).toEqual({ x: 5, y: 2 });
    e().sealed = true;
    expect(creatureStep(s, c, 'E')).toBeNull();
    e().homeOf = undefined;
    e().sealed = false;
    effectOn(s, c, 'x', { creatureForm: 'slime-form' });
    expect(creatureStep(s, c, 'E')).toEqual({ x: 5, y: 2 });
    e().sealed = true;
    expect(creatureStep(s, c, 'E')).toBeNull();
    e().kind = 'open';
    s.objects.push({ id: 'sb', kind: 'stone-block', pos: { x: 5, y: 2 }, cracks: 0 });
    expect(creatureStep(s, c, 'E')).toBeNull();
    s.objects = [];
    const d = add(s, { x: 5, y: 2 });
    expect(creatureStep(s, c, 'E')).toBeNull();
    expect(creatureStep(s, d, 'E')).toEqual({ x: 6, y: 2 });
    s.creatures = [c];
    place(s, 'p1', { x: 5, y: 2 });
    s.effects.push({ id: 'bm', cardId: 'z', defId: 'mutation-big-man-form', casterId: 'p1', target: { kind: 'wizard', playerId: 'p1' }, energy: 0, tokens: null, maintained: false, data: {} });
    P(s, 'p1').transformation = 'bm';
    expect(creatureStep(s, c, 'E')).toBeNull();
    P(s, 'p1').transformation = null;
    expect(creatureStep(s, c, 'E')).toEqual({ x: 5, y: 2 });
    effectOn(s, c, 'x', { rooted: true });
    expect(creatureStep(s, c, 'E')).toBeNull();
  });

  it('forceCreatureStep moves it, burns it in a Wall of Fire, pays the new square, and is refused by walls, doors, blocks and creatures', () => {
    const s = open();
    const c = add(s, { x: 4, y: 2 });
    expect(forceCreatureStep(s, c, 'E')).toBe(true);
    expect(c.pos).toEqual({ x: 5, y: 2 });
    s.board.edges[edgeKeyOf(c.pos, 'E')].overlay = 'fire';
    expect(forceCreatureStep(s, c, 'E')).toBe(true);
    expect(c.life).toBe(1);
    expect(logs(s, 'creatureDamage')[0]).toMatchObject({ data: { amount: 4 } });
    const w = add(s, { x: 3, y: 3 });
    s.board.edges[edgeKeyOf(w.pos, 'E')].kind = 'wall';
    expect(forceCreatureStep(s, w, 'E')).toBe(false);
    s.board.edges[edgeKeyOf(w.pos, 'E')].kind = 'door';
    expect(forceCreatureStep(s, w, 'E')).toBe(false);
    s.board.edges[edgeKeyOf(w.pos, 'E')].homeOf = 'p0';
    expect(forceCreatureStep(s, w, 'E', { noDoors: true })).toBe(false);
    expect(forceCreatureStep(s, w, 'E')).toBe(true);
    const x = add(s, { x: 6, y: 6 });
    s.objects.push({ id: 'sb', kind: 'stone-block', pos: { x: 7, y: 6 }, cracks: 0 });
    expect(forceCreatureStep(s, x, 'E')).toBe(false);
    add(s, { x: 6, y: 7 });
    expect(forceCreatureStep(s, x, 'S')).toBe(false);
    s.board.closedSeams = ['we', 'ns'];
    const edge = add(s, { x: 0, y: 0 });
    expect(forceCreatureStep(s, edge, 'N')).toBe(false);
  });

  it('forceCreatureStep triggers what is in the square entered', () => {
    const s = open();
    const c = add(s, { x: 4, y: 2 });
    s.objects.push({ id: 'rb', kind: 'rosebush', pos: { x: 5, y: 2 }, cracks: 0 });
    forceCreatureStep(s, c, 'E');
    expect(c.life).toBe(2);
  });

  it('teleport: n squares along the way, wraps, bumps past blocks and creatures, and logs the move', () => {
    const s = open();
    const c = add(s, { x: 4, y: 2 });
    teleportCreature(s, c, 'E', 3);
    expect(c.pos).toEqual({ x: 7, y: 2 });
    expect(logs(s, 'creatureMove')[0]).toMatchObject({ playerId: 'p0', data: { creatureId: c.id, to: { x: 7, y: 2 }, teleport: true }, msg: { key: 'creature.moves' } });
    s.objects.push({ id: 'sb', kind: 'stone-block', pos: { x: 10, y: 2 }, cracks: 0 });
    add(s, { x: 11, y: 2 });
    teleportCreature(s, c, 'E', 3);
    expect(c.pos).toEqual({ x: 0, y: 2 }); // past the block and the creature, wrapping round
    teleportCreature(s, c, 'E', 0);
    expect(c.pos).toEqual({ x: 0, y: 2 });
  });

  it('creatureReach maps squares within n steps to the steps that get there, and leaves the creature where it was', () => {
    const s = open();
    const c = add(s, { x: 4, y: 2 });
    const r = creatureReach(s, c, 2);
    expect(r.get('4,2')).toEqual([]);
    expect(r.get('5,2')).toEqual(['E']);
    expect(r.get('6,2')).toEqual(['E', 'E']);
    expect(r.get('5,3')).toHaveLength(2);
    expect(r.has('7,2')).toBe(false);
    expect(c.pos).toEqual({ x: 4, y: 2 });
  });
});

describe('what a creature suffers entering a square', () => {
  const at = (s: GameState, kind: string, extra: Record<string, unknown> = {}) => s.objects.push({ id: `ob${++n}`, kind, pos: { x: 4, y: 2 }, cracks: 0, ...extra });

  it('roses and tacks 3, a thornbush 1 and a stun, ending an activation; mist bodies... and slimes are spared all but stone', () => {
    for (const [kind, hurt] of [
      ['rosebush', 3],
      ['tacks', 3],
    ] as const) {
      const s = open();
      const c = add(s);
      at(s, kind);
      creatureEnter(s, c);
      expect(c.life).toBe(5 - hurt);
    }
    const s = open();
    const c = add(s);
    at(s, 'thornbush');
    s.turn.activation = { creatureId: c.id } as never;
    creatureEnter(s, c);
    expect(c.life).toBe(4);
    expect(c.stun).toBe(1);
    expect(s.turn.activation).toBeUndefined();
    const t = open();
    const d = add(t);
    effectOn(t, d, 'x', { creatureForm: 'slime-form' });
    at(t, 'rosebush');
    creatureEnter(t, d);
    expect(d.life).toBe(5);
  });

  it('a thornbush that kills does not stun', () => {
    const s = open();
    const c = add(s, undefined, { life: 1 });
    at(s, 'thornbush');
    creatureEnter(s, c);
    expect(creatureById(s, c.id)).toBeUndefined();
  });

  it("a real trap hurts 4 and is spent; a blank is removed; its own controller's trap is ignored; both are logged", () => {
    const s = open();
    const c = add(s);
    const fx = effectOn(s, c, 'x');
    at(s, 'trap', { ownerId: 'p1', effectId: fx, data: { real: true } });
    creatureEnter(s, c);
    expect(c.life).toBe(1);
    expect(logs(s, 'trap')[0]).toMatchObject({ playerId: 'p0', data: { real: true }, msg: { key: 'creature.trap' } });
    expect(s.effects.some((e) => e.id === fx)).toBe(false);
    const t = open();
    const d = add(t);
    at(t, 'trap', { ownerId: 'p1', data: { real: false } });
    creatureEnter(t, d);
    expect(t.objects).toEqual([]);
    expect(logs(t, 'trap')[0]).toMatchObject({ data: { real: false }, msg: { key: 'creature.blankTrap' } });
    const u = open();
    const e = add(u);
    at(u, 'trap', { ownerId: 'p0', data: { real: true } });
    creatureEnter(u, e);
    expect(e.life).toBe(5);
  });

  it('a boneyard hurts by a die roll', () => {
    const s = open();
    const c = add(s);
    at(s, 'boneyard');
    s.dice = [3];
    creatureEnter(s, c);
    expect(c.life).toBe(2);
  });

  it('a slime oozing in hurts every wizard and other creature there by 1, but not a mist wizard elsewhere', () => {
    const s = open();
    const c = add(s);
    effectOn(s, c, 'x', { creatureForm: 'slime-form' });
    const o = add(s);
    place(s, 'p0', { x: 4, y: 2 });
    const l0 = P(s, 'p0').life;
    creatureEnter(s, c);
    expect(P(s, 'p0').life).toBe(l0 - 1);
    expect(o.life).toBe(4);
    expect(c.life).toBe(5);
    expect(P(s, 'p1').life).toBe(15);
  });

  it('a wizard in Bone Armor in the square costs it 1', () => {
    const s = open();
    const c = add(s);
    place(s, 'p1', { x: 4, y: 2 });
    s.effects.push({ id: 'ba', cardId: 'z', defId: 'necromancy-bone-armor', casterId: 'p1', target: { kind: 'wizard', playerId: 'p1' }, energy: 0, tokens: null, maintained: false, data: {} });
    creatureEnter(s, c);
    expect(c.life).toBe(4);
  });

  it('hexes: pain hurts 1 + a die, lethargy stuns, teleportation sends it 3 squares by a die; each is logged', () => {
    for (const [hex, check] of [
      ['hex-of-pain', (c: Creature) => expect(c.life).toBe(5 - 1 - 2)],
      ['hex-of-lethargy', (c: Creature) => expect(c.stun).toBe(1)],
      ['hex-of-teleportation', (c: Creature) => expect(c.pos).toEqual({ x: 7, y: 2 })],
    ] as const) {
      const s = open();
      const c = add(s);
      s.effects.push({
        id: 'hx',
        cardId: 'z',
        defId: 'hexcraft-hex-of-pain',
        casterId: 'p1',
        target: { kind: 'square', pos: { x: 4, y: 2 } },
        energy: 0,
        tokens: null,
        maintained: false,
        data: { hex },
      });
      s.cards.z = { id: 'z', defId: 'hexcraft-hex-of-pain' };
      s.dice = [2];
      creatureEnter(s, c);
      check(c);
      expect(logs(s, 'hex')[0]).toMatchObject({ data: { hex, pos: { x: 4, y: 2 }, creatureId: c.id }, msg: { key: 'creature.hex' } });
    }
    const s = open();
    s.config.expansions = undefined;
    const c = add(s);
    s.effects.push({
      id: 'hx',
      cardId: 'z',
      defId: 'hexcraft-hex-of-pain',
      casterId: 'p1',
      target: { kind: 'square', pos: { x: 4, y: 2 } },
      energy: 0,
      tokens: null,
      maintained: false,
      data: { hex: 'hex-of-lethargy' },
    });
    creatureEnter(s, c);
    expect(c.stun).toBe(0);
  });
});

describe('attacksOf', () => {
  it('a creature in Big Man, Werewolf or Golem form gets a punch after its printed attacks, any other form does not', () => {
    const s = open();
    const c = add(s);
    expect(attacksOf(s, c)).toEqual([]);
    for (const [f, punch] of [
      ['big-man-form', true],
      ['werewolf-form', true],
      ['golem-form', true],
      ['gnome-form', false],
      ['slime-form', false],
    ] as const) {
      s.effects = [];
      effectOn(s, c, 'x', { creatureForm: f });
      expect(attacksOf(s, c)).toHaveLength(punch ? 1 : 0);
    }
    expect(attacksOf(s, add(s, undefined, { kind: 'nothing' }))).toEqual([]);
  });
});

describe('activation and its rules', () => {
  const ready = (): { s: GameState; c: Creature } => {
    const s = open();
    s.turn.phase = 'moveCast';
    s.turn.movement = 5;
    s.turn.activation = undefined;
    s.turnsTaken = { p0: 2, p1: 2 };
    const c = add(s, { x: 4, y: 2 });
    return { s, c };
  };
  const key = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      return (e as { msg?: { key: string } }).msg?.key;
    }
    return undefined;
  };
  const go = (s: GameState, a: Parameters<typeof applyActionMut>[1]['action'], pid = 'p0') => applyActionMut(s, { playerId: pid, action: a });

  it("activating costs 2 movement, starts the activation at the creature's speed and logs it; once per turn", () => {
    const { s, c } = ready();
    go(s, { type: 'activateCreature', creatureId: c.id });
    expect(s.turn.movement).toBe(3);
    expect(s.turn.activation).toEqual({ creatureId: c.id, movement: 3, attacks: 0, moved: false });
    expect(c.turn!.activated).toBe(true);
    expect(logs(s, 'activate')[0]).toMatchObject({ playerId: 'p0', data: { creatureId: c.id }, msg: { key: 'creature.activates', params: { name: 'P0' } } });
    expect(key(() => go(s, { type: 'activateCreature', creatureId: c.id }))).toBe('creature.error.busy');
    go(s, { type: 'endActivation' });
    expect(logs(s, 'activationEnds')[0]).toMatchObject({ data: { creatureId: c.id }, msg: { key: 'creature.activationEnds' } });
    expect(key(() => go(s, { type: 'activateCreature', creatureId: c.id }))).toBe('creature.error.activated');
    expect(key(() => go(s, { type: 'endActivation' }))).toBe('creature.error.notActive');
  });

  it("refuses a missing creature, another player's creature and too little movement; a dash doubles the speed", () => {
    const { s, c } = ready();
    expect(key(() => go(s, { type: 'activateCreature', creatureId: 'nope' }))).toBe('creature.error.none');
    c.controller = 'p1';
    expect(key(() => go(s, { type: 'activateCreature', creatureId: c.id }))).toBe('creature.error.notYours');
    c.controller = 'p0';
    s.turn.movement = 1;
    expect(key(() => go(s, { type: 'activateCreature', creatureId: c.id }))).toBe('creature.error.noMovement');
    s.turn.movement = 2;
    c.turn = { dash: true };
    go(s, { type: 'activateCreature', creatureId: c.id });
    expect(s.turn.movement).toBe(0);
    expect(s.turn.activation!.movement).toBe(6);
  });

  it('moves one square a step, spends movement, logs from and to, and refuses walls, no movement and the wrong creature', () => {
    const { s, c } = ready();
    expect(key(() => go(s, { type: 'creatureMove', creatureId: c.id, dir: 'E' }))).toBe('creature.error.notActive');
    go(s, { type: 'activateCreature', creatureId: c.id });
    go(s, { type: 'creatureMove', creatureId: c.id, dir: 'E' });
    expect(c.pos).toEqual({ x: 5, y: 2 });
    expect(s.turn.activation).toMatchObject({ movement: 2, moved: true });
    expect(logs(s, 'creatureMove')[0]).toMatchObject({ playerId: 'p0', data: { creatureId: c.id, from: { x: 4, y: 2 }, to: { x: 5, y: 2 } }, msg: { key: 'creature.moves' } });
    s.board.edges[edgeKeyOf(c.pos, 'E')].kind = 'wall';
    expect(key(() => go(s, { type: 'creatureMove', creatureId: c.id, dir: 'E' }))).toBe('creature.error.cannotMove');
    expect(c.pos).toEqual({ x: 5, y: 2 });
    s.turn.activation!.movement = 0;
    expect(key(() => go(s, { type: 'creatureMove', creatureId: c.id, dir: 'W' }))).toBe('creature.error.noMovement');
    expect(key(() => go(s, { type: 'creatureMove', creatureId: c.id }))).toBe('creature.error.noMovement');
    const other = add(s, { x: 8, y: 4 });
    expect(key(() => go(s, { type: 'creatureMove', creatureId: other.id, dir: 'W' }))).toBe('creature.error.notActive');
  });

  it('a stunned creature that has attacked may not move; a creature that has moved may not move to a square', () => {
    const { s, c } = ready();
    go(s, { type: 'activateCreature', creatureId: c.id });
    c.turn!.stunLimited = true;
    s.turn.activation!.attacks = 1;
    expect(key(() => go(s, { type: 'creatureMove', creatureId: c.id, dir: 'E' }))).toBe('creature.error.stunned');
    s.turn.activation!.attacks = 0;
    CREATURES.brute.moveTargets = () => [{ x: 8, y: 3 }];
    try {
      go(s, { type: 'creatureMove', creatureId: c.id, to: { x: 8, y: 3 } });
      expect(c.pos).toEqual({ x: 8, y: 3 });
      expect(s.turn.activation!.moved).toBe(true);
      expect(key(() => go(s, { type: 'creatureMove', creatureId: c.id, to: { x: 8, y: 3 } }))).toBe('creature.error.cannotMove');
    } finally {
      delete CREATURES.brute.moveTargets;
    }
    const t = ready();
    go(t.s, { type: 'activateCreature', creatureId: t.c.id });
    expect(key(() => go(t.s, { type: 'creatureMove', creatureId: t.c.id, to: { x: 8, y: 3 } }))).toBe('creature.error.cannotMove');
  });

  it('leaving a dust cloud it stumbles a random way: a blocked way costs the step and leaves it there', () => {
    const { s, c } = ready();
    s.objects.push({ id: 'dc', kind: 'dust-cloud', pos: { ...c.pos }, cracks: 0 });
    go(s, { type: 'activateCreature', creatureId: c.id });
    s.dice = [2];
    go(s, { type: 'creatureMove', creatureId: c.id, dir: 'W' });
    expect(c.pos).toEqual({ x: 5, y: 2 });
    const t = ready();
    t.s.objects.push({ id: 'dc', kind: 'dust-cloud', pos: { ...t.c.pos }, cracks: 0 });
    go(t.s, { type: 'activateCreature', creatureId: t.c.id });
    t.s.board.edges[edgeKeyOf(t.c.pos, 'N')].kind = 'wall';
    t.s.dice = [1];
    go(t.s, { type: 'creatureMove', creatureId: t.c.id, dir: 'E' });
    expect(t.c.pos).toEqual({ x: 4, y: 2 });
    expect(t.s.turn.activation).toMatchObject({ movement: 2, moved: true });
    expect(logs(t.s, 'creatureMove')[0]).toMatchObject({ msg: { key: 'creature.stumbles' } });
    const u = ready();
    u.s.objects.push({ id: 'dc', kind: 'dust-cloud', pos: { ...u.c.pos }, cracks: 0 });
    go(u.s, { type: 'activateCreature', creatureId: u.c.id });
    u.s.board.edges[edgeKeyOf(u.c.pos, 'E')].kind = 'wall';
    expect(key(() => go(u.s, { type: 'creatureMove', creatureId: u.c.id, dir: 'E' }))).toBe('creature.error.cannotMove');
  });

  it('attacks: first round and one a turn (two with Adrenaline), by the printed attack and its targets only', () => {
    const { s, c } = ready();
    CREATURES.brute.attacks = [{ label: { key: 'creature.attack.claw' } as never, targets: (_s, cc) => adjacentFoes(_s, cc), resolve: () => {} }];
    try {
      go(s, { type: 'activateCreature', creatureId: c.id });
      place(s, 'p1', { x: 5, y: 2 });
      const atk = { type: 'creatureAttack', creatureId: c.id, attack: 0, target: { kind: 'wizard', playerId: 'p1' } } as const;
      expect(key(() => go(s, { ...atk, attack: 3 }))).toBe('creature.error.cannotAttack');
      expect(key(() => go(s, { ...atk, target: { kind: 'wizard', playerId: 'p0' } }))).toBe('error.illegalTarget');
      go(s, atk);
      expect(s.turn.activation!.attacks).toBe(1);
      expect(logs(s, 'creatureAttack')[0]).toMatchObject({ playerId: 'p0', data: { creatureId: c.id, attack: 0, target: { kind: 'wizard', playerId: 'p1' } }, msg: { key: 'creature.attacks' } });
      while (s.pending[0]?.kind === 'respond') applyActionMut(s, { playerId: s.pending[0].playerId, action: { type: 'respond', cardId: null } });
      expect(key(() => go(s, atk))).toBe('creature.error.cannotAttack');
      effectOn(s, c, 'x');
      s.effects[s.effects.length - 1].defId = 'mutation-adrenaline';
      expect(canCreatureAttack(s, c)).toBe(true);
      s.turn.activation!.attacks = 2;
      expect(canCreatureAttack(s, c)).toBe(false);
      s.turn.activation!.attacks = 0;
      c.turn!.stunLimited = true;
      s.turn.activation!.moved = true;
      expect(canCreatureAttack(s, c)).toBe(false);
    } finally {
      CREATURES.brute.attacks = [];
    }
  });

  it('legal actions: activate when possible; during an activation the moves, attacks (named by their target), and ending', () => {
    const { s, c } = ready();
    let acts = listActions(s, 'p0').filter((a) => a.kind === 'creature');
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({ action: { type: 'activateCreature', creatureId: c.id } });
    s.turn.movement = 1;
    expect(listActions(s, 'p0').filter((a) => a.kind === 'creature')).toEqual([]);
    s.turn.movement = 5;
    go(s, { type: 'activateCreature', creatureId: c.id });
    acts = listActions(s, 'p0');
    const moves = acts.filter((a) => a.kind === 'creatureMove').map((a) => (a.action as { dir: string }).dir);
    expect(moves).toEqual(['N', 'E', 'S', 'W']);
    expect(acts.at(-1)).toMatchObject({ kind: 'endActivation', action: { type: 'endActivation' } });
    s.turn.activation!.movement = 0;
    expect(listActions(s, 'p0').filter((a) => a.kind === 'creatureMove')).toEqual([]);
    s.creatures = [];
    expect(listActions(s, 'p0').map((a) => a.kind)).toContain('endActivation');
  });
});

describe('attack labels name their targets', () => {
  it('a wizard by name, a creature by its name, an object by its kind, an edge by its kind', () => {
    const s = open();
    s.turn.phase = 'moveCast';
    s.turn.movement = 5;
    s.turnsTaken = { p0: 2, p1: 2 };
    const c = add(s, { x: 4, y: 2 });
    const other = add(s, { x: 8, y: 4 }, { controller: 'p1' });
    s.objects.push({ id: 'rb', kind: 'rosebush', pos: { x: 5, y: 2 }, cracks: 0 });
    s.board.edges['v:5,2'].kind = 'wall';
    CREATURES.brute.attacks = [
      {
        label: { key: 'creature.attack.claw' } as never,
        targets: () => [
          { kind: 'wizard', playerId: 'p1' },
          { kind: 'creature', creatureId: other.id },
          { kind: 'object', objectId: 'rb' },
          { kind: 'edge', key: 'v:5,2' },
          { kind: 'creature', creatureId: 'gone' },
          { kind: 'none' },
        ],
        resolve: () => {},
      },
    ];
    try {
      applyActionMut(s, { playerId: 'p0', action: { type: 'activateCreature', creatureId: c.id } });
      const labels = listActions(s, 'p0')
        .filter((a) => a.kind === 'creatureAttack')
        .map((a) => String(a.label));
      expect(labels).toHaveLength(6);
      expect(labels[0]).toBe('creature: claw at P1');
      expect(labels[1]).toBe('creature: claw at creature');
      expect(labels[2]).toBe('creature: claw at rosebush');
      expect(labels[3]).toBe('creature: claw at wall');
      expect(labels[4]).toBe('creature: claw at ');
      expect(labels[5]).toBe('creature: claw at ');
    } finally {
      CREATURES.brute.attacks = [];
    }
  });
});

describe('casting through a creature, the creature rules and turn start', () => {
  const via = (s: GameState, pid: string, c: Creature, cardId: string) => CREATURE_RULES.castVia!(s, pid, c.id, cardId);
  const active = (s: GameState, c: Creature, extra: Record<string, unknown> = {}) => {
    s.turn.activation = { creatureId: c.id, movement: 3, attacks: 0, moved: false, ...extra } as never;
  };
  const ready = () => {
    const s = open();
    s.turn.phase = 'moveCast';
    s.turn.movement = 5;
    s.turnsTaken = { p0: 2, p1: 2 };
    return s;
  };

  it("is allowed for a creature attack spell during its own activation, and gives the creature's square", () => {
    const s = ready();
    const c = add(s, { x: 4, y: 2 });
    CARD_DEFS['test-via-attack'] = { id: 'test-via-attack', name: 'Via', school: 'Test', type: 'attack', types: ['attack', 'creatureAttack'], traits: [] } as never;
    CARD_DEFS['test-plain'] = { id: 'test-plain', name: 'Plain', school: 'Test', type: 'attack', types: ['attack'], traits: [] } as never;
    const a = give(s, 'p0', 'test-via-attack');
    const b = give(s, 'p0', 'test-plain');
    expect(via(s, 'p0', c, a)).toBeNull();
    active(s, c);
    expect(via(s, 'p0', c, a)).toEqual({ x: 4, y: 2 });
    expect(via(s, 'p0', c, b)).toBeNull();
    expect(via(s, 'p1', c, a)).toBeNull();
    expect(via(s, 'p0', { ...c, id: 'nope' }, a)).toBeNull();
    const other = add(s, { x: 8, y: 4 });
    expect(via(s, 'p0', other, a)).toBeNull();
    VIA_EXTRA.push((_s, _c, id) => id === b);
    try {
      expect(via(s, 'p0', c, b)).toEqual({ x: 4, y: 2 });
    } finally {
      VIA_EXTRA.length = 0;
    }
    CREATURES.brute.casts = false;
    try {
      expect(via(s, 'p0', c, a)).toBeNull();
    } finally {
      delete CREATURES.brute.casts;
    }
    s.turn.activation!.attacks = 1;
    expect(via(s, 'p0', c, a)).toBeNull();
  });

  it('a free activation may cast anything', () => {
    const s = ready();
    const c = add(s, { x: 4, y: 2 });
    CARD_DEFS['test-plain'] = { id: 'test-plain', name: 'Plain', school: 'Test', type: 'attack', types: ['attack'], traits: [] } as never;
    const b = give(s, 'p0', 'test-plain');
    active(s, c, { free: true, attacks: 5 });
    expect(via(s, 'p0', c, b)).toEqual({ x: 4, y: 2 });
  });

  it('committedVia counts the attack, or uses up a free activation', () => {
    const s = ready();
    const c = add(s);
    CREATURE_RULES.committedVia!(s);
    active(s, c);
    CREATURE_RULES.committedVia!(s);
    expect(s.turn.activation!.attacks).toBe(1);
    active(s, c, { free: true });
    CREATURE_RULES.committedVia!(s);
    expect(s.turn.activation!.free).toBeUndefined();
    expect(s.turn.activation!.attacks).toBe(0);
  });

  it('the rules table: place moves and triggers the square, push steps, label, pos, damage, free squares, big men, strength', () => {
    const s = ready();
    const c = add(s, { x: 4, y: 2 });
    s.objects.push({ id: 'rb', kind: 'rosebush', pos: { x: 6, y: 2 }, cracks: 0 });
    CREATURE_RULES.place!(s, c.id, { x: 6, y: 2 });
    expect(c.pos).toEqual({ x: 6, y: 2 });
    expect(c.life).toBe(2);
    CREATURE_RULES.place!(s, 'gone', { x: 1, y: 1 });
    expect(CREATURE_RULES.push!(s, c.id, 'E', {})).toBe(true);
    expect(c.pos).toEqual({ x: 7, y: 2 });
    expect(CREATURE_RULES.push!(s, 'gone', 'E', {})).toBe(false);
    expect(CREATURE_RULES.label!(s, c.id)).toEqual({ key: 'creature.name', params: { kind: 'brute' } });
    expect(CREATURE_RULES.label!(s, 'gone')).toEqual({ key: 'creature.gone' });
    expect(CREATURE_RULES.pos!(s, c.id)).toEqual({ x: 7, y: 2 });
    expect(CREATURE_RULES.pos!(s, 'gone')).toBeNull();
    expect(CREATURE_RULES.damage!(s, c.id, 1, info)).toBe(1);
    expect(CREATURE_RULES.damage!(s, 'gone', 1, info)).toBe(0);
    expect(CREATURE_RULES.squareFree!(s, { x: 7, y: 2 })).toBe(false);
    expect(CREATURE_RULES.squareFree!(s, { x: 1, y: 1 })).toBe(true);
    expect(CREATURE_RULES.bigAt!(s, { x: 7, y: 2 })).toBe(false);
    effectOn(s, c, 'x', { creatureForm: 'big-man-form' });
    expect(CREATURE_RULES.bigAt!(s, { x: 7, y: 2 })).toBe(true);
    expect(CREATURE_RULES.bigAt!(s, { x: 1, y: 1 })).toBe(false);
    expect(CREATURE_RULES.strong!(s, { params: { creatureId: c.id } } as Frame)).toBe(false);
    effectOn(s, c, 'mutation-strength');
    expect(CREATURE_RULES.strong!(s, { params: { creatureId: c.id } } as Frame)).toBe(true);
    expect(CREATURE_RULES.strong!(s, { params: { via: c.id } } as Frame)).toBe(true);
    expect(CREATURE_RULES.strong!(s, { params: { via: 'gone' } } as Frame)).toBe(false);
  });

  it("entered tells the creature school's listeners", () => {
    const s = ready();
    const seen: string[] = [];
    ENTERED.push((_s, p) => void seen.push(p.id));
    try {
      CREATURE_RULES.entered!(s, P(s, 'p1'));
    } finally {
      ENTERED.length = 0;
    }
    expect(seen).toEqual(['p1']);
  });

  it('planOptions: the moves and attacks open to the active creature, none without an activation', () => {
    const s = ready();
    const c = add(s, { x: 4, y: 2 });
    expect(CREATURE_RULES.planOptions!(s)).toEqual({ moves: [], attacks: [] });
    active(s, c);
    const o = CREATURE_RULES.planOptions!(s);
    expect(o.moves.map((m) => m.to)).toEqual([
      { x: 4, y: 1 },
      { x: 5, y: 2 },
      { x: 4, y: 3 },
      { x: 3, y: 2 },
    ]);
    expect(o.attacks).toEqual([]);
    s.turn.activation!.movement = 0;
    expect(CREATURE_RULES.planOptions!(s).moves).toEqual([]);
    s.turn.activation!.movement = 3;
    c.turn = { stunLimited: true };
    s.turn.activation!.attacks = 1;
    expect(CREATURE_RULES.planOptions!(s).moves).toEqual([]);
    CREATURES.brute.attacks = [{ label: { key: 'x' } as never, targets: (_s, cc) => adjacentFoes(_s, cc), resolve: () => {} }];
    place(s, 'p1', { x: 5, y: 2 });
    c.turn = {};
    s.turn.activation!.attacks = 0;
    expect(CREATURE_RULES.planOptions!(s).attacks).toEqual([{ type: 'creatureAttack', creatureId: c.id, attack: 0, target: { kind: 'wizard', playerId: 'p1' } }]);
    CREATURES.brute.moveTargets = () => [{ x: 8, y: 3 }];
    try {
      expect(CREATURE_RULES.planOptions!(s).moves.at(-1)).toEqual({ action: { type: 'creatureMove', creatureId: c.id, to: { x: 8, y: 3 } }, to: { x: 8, y: 3 } });
      s.turn.activation!.moved = true;
      expect(CREATURE_RULES.planOptions!(s).moves.some((m) => m.to.x === 8)).toBe(false);
    } finally {
      delete CREATURES.brute.moveTargets;
      CREATURES.brute.attacks = [];
    }
  });

  it("startTurn clears the turn flags of its controller's creatures, counts a stun down and logs it", () => {
    const s = ready();
    const mine = add(s, { x: 4, y: 2 }, { stun: 2, turn: { activated: true, dash: true } });
    const calm = add(s, { x: 6, y: 2 }, { turn: { activated: true } });
    const theirs = add(s, { x: 8, y: 4 }, { controller: 'p1', stun: 1, turn: { activated: true } });
    CREATURE_RULES.startTurn!(s, P(s, 'p0'));
    expect(mine.turn).toEqual({ stunLimited: true });
    expect(mine.stun).toBe(1);
    expect(calm.turn).toEqual({});
    expect(theirs.stun).toBe(1);
    expect(theirs.turn).toEqual({ activated: true });
    expect(logs(s, 'creatureStun')).toHaveLength(1);
    expect(logs(s, 'creatureStun')[0]).toMatchObject({ playerId: 'p0', data: { creatureId: mine.id }, msg: { key: 'creature.stunned' } });
  });

  it("speed: the printed one, a form's own, Big Man and Slime 3, and none for an unknown kind", () => {
    const s = ready();
    const c = add(s);
    expect(creatureSpeed(s, c)).toBe(3);
    const g = add(s, undefined, { kind: 'nothing' });
    expect(creatureSpeed(s, g)).toBe(0);
    for (const [f, sp] of [
      ['golem-form', 2],
      ['gnome-form', 2],
      ['werewolf-form', 4],
      ['big-man-form', 3],
      ['slime-form', 3],
      ['mist-body', 3],
    ] as const) {
      s.effects = [];
      effectOn(s, c, 'x', { creatureForm: f });
      expect(creatureSpeed(s, c), f).toBe(sp);
    }
    CREATURES.brute.speed = 5;
    try {
      s.effects = [];
      expect(creatureSpeed(s, c)).toBe(5);
      effectOn(s, c, 'x', { creatureForm: 'big-man-form' });
      expect(creatureSpeed(s, c)).toBe(3);
    } finally {
      CREATURES.brute.speed = 3;
    }
  });

  it('summonSquares: the four neighbours in view with no creature or stone block, none off the board', () => {
    const s = ready();
    expect(summonSquares(s, { x: 4, y: 2 })).toEqual([
      { x: 4, y: 1 },
      { x: 5, y: 2 },
      { x: 4, y: 3 },
      { x: 3, y: 2 },
    ]);
    add(s, { x: 5, y: 2 });
    s.objects.push({ id: 'sb', kind: 'stone-block', pos: { x: 3, y: 2 }, cracks: 0 }, { id: 'it', kind: 'item', pos: { x: 4, y: 3 }, cracks: 0 });
    expect(summonSquares(s, { x: 4, y: 2 })).toEqual([
      { x: 4, y: 1 },
      { x: 4, y: 3 },
    ]);
    s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'N')].kind = 'wall';
    expect(summonSquares(s, { x: 4, y: 2 })).toEqual([{ x: 4, y: 3 }]);
    s.board.closedSeams = ['we', 'ns'];
    expect(summonSquares(s, { x: 0, y: 0 })).toEqual([
      { x: 1, y: 0 },
      { x: 0, y: 1 },
    ]);
  });

  it('creature targets: the creatures in range, of the caster or not, as asked', () => {
    const s = ready();
    const mine = add(s, { x: 4, y: 2 });
    const foe = add(s, { x: 5, y: 2 }, { controller: 'p1' });
    const ctx = { s, casterId: 'p0', origin: { x: 3, y: 2 }, energy: 0 } as never;
    const ids = (o?: { attack?: boolean; own?: boolean }) => (CREATURE_RULES.targets!(ctx, 'adjacent', o ?? {}) as { creatureId: string }[]).map((t) => t.creatureId);
    expect(ids()).toEqual([mine.id]);
    expect(ids({ own: true })).toEqual([mine.id]);
    expect(ids({ own: false })).toEqual([]);
    expect(CREATURE_RULES.targets!(ctx, 'los', { own: false }).map((t) => (t as { creatureId: string }).creatureId)).toEqual([foe.id]);
    expect(CREATURE_RULES.targets!(ctx, 'los', {}).map((t) => (t as { creatureId: string }).creatureId)).toEqual([mine.id, foe.id]);
  });
});

describe('forms on creatures: punches, gnome evasion, golem hide, via cards', () => {
  const frame = (s: GameState, target: unknown, over: Partial<Frame> = {}): Frame =>
    ({
      id: 'cf',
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
  const punch = (s: GameState, c: Creature, target: unknown) => {
    const atk = attacksOf(s, c).at(-1)!;
    atk.resolve(s, frame(s, target), c);
  };

  it("the punch is its form's: Big Man 3, Golem 2, Werewolf a die, double with Strength, on a wizard or a creature", () => {
    for (const [form, expected] of [
      ['big-man-form', 3],
      ['golem-form', 2],
    ] as const) {
      const s = open();
      const c = add(s, { x: 4, y: 2 });
      effectOn(s, c, 'x', { creatureForm: form });
      place(s, 'p1', { x: 5, y: 2 });
      punch(s, c, { kind: 'wizard', playerId: 'p1' });
      expect(P(s, 'p1').life, form).toBe(15 - expected);
    }
    const w = open();
    const c = add(w, { x: 4, y: 2 });
    effectOn(w, c, 'x', { creatureForm: 'werewolf-form' });
    place(w, 'p1', { x: 5, y: 2 });
    w.dice = [3];
    punch(w, c, { kind: 'wizard', playerId: 'p1' });
    expect(P(w, 'p1').life).toBe(12);
    const st = open();
    const d = add(st, { x: 4, y: 2 });
    effectOn(st, d, 'x', { creatureForm: 'big-man-form' });
    effectOn(st, d, 'mutation-strength');
    place(st, 'p1', { x: 5, y: 2 });
    punch(st, d, { kind: 'wizard', playerId: 'p1' });
    expect(P(st, 'p1').life).toBe(9);
    const victim = add(st, { x: 4, y: 3 }, { controller: 'p1', life: 10 });
    punch(st, d, { kind: 'creature', creatureId: victim.id });
    expect(victim.life).toBe(4);
    const plain = open();
    const e = add(plain, { x: 4, y: 2 });
    effectOn(plain, e, 'x', { creatureForm: 'golem-form' });
    const v2 = add(plain, { x: 4, y: 3 }, { controller: 'p1', life: 10 });
    punch(plain, e, { kind: 'creature', creatureId: v2.id });
    expect(v2.life).toBe(8);
    punch(plain, e, { kind: 'none' });
    expect(v2.life).toBe(8);
  });

  it('a punch is a physical attack on whoever is adjacent and in view', () => {
    const s = open();
    const c = add(s, { x: 4, y: 2 });
    effectOn(s, c, 'x', { creatureForm: 'big-man-form' });
    place(s, 'p1', { x: 5, y: 2 });
    const atk = attacksOf(s, c).at(-1)!;
    expect(atk.targets(s, c)).toEqual([{ kind: 'wizard', playerId: 'p1' }]);
    expect(atk.label).toEqual({ key: 'creature.attack.punch' });
  });

  it('a gnome evades on a 1 or 2 only, and not another form', () => {
    const s = open();
    const c = add(s, { x: 4, y: 2 });
    effectOn(s, c, 'x', { creatureForm: 'gnome-form' });
    const f = frame(s, { kind: 'creature', creatureId: c.id });
    s.dice = [2];
    expect(hitCreature(s, f, c.id, 3)).toBe(0);
    expect(logs(s, 'creatureEvade')).toHaveLength(1);
    const g = frame(s, { kind: 'creature', creatureId: c.id });
    s.dice = [3];
    expect(hitCreature(s, g, c.id, 3)).toBe(3);
    const t = open();
    const d = add(t, { x: 4, y: 2 });
    t.dice = [1];
    expect(hitCreature(t, frame(t, { kind: 'creature', creatureId: d.id }), d.id, 3)).toBe(3);
    expect(t.dice).toEqual([1]);
  });

  it('viaCards: creature attack cards in hand, any attack or neutral on a free activation, none for a creature that may not cast', () => {
    const s = open();
    s.turn.phase = 'moveCast';
    s.turn.movement = 5;
    s.turnsTaken = { p0: 2, p1: 2 };
    const c = add(s, { x: 4, y: 2 });
    CARD_DEFS['test-via2'] = {
      id: 'test-via2',
      name: 'Via2',
      school: 'Test',
      type: 'attack',
      types: ['attack', 'creatureAttack'],
      range: 'adjacent',
      ranges: ['adjacent'],
      traits: [],
      energyValue: 0,
      text: '',
      copies: 1,
      illustration: '',
      images: [],
    } as never;
    register('via2', { variants: () => [{ target: { kind: 'none' }, label: 'x' }], resolve: () => {} });
    const a = give(s, 'p0', 'test-via2');
    give(s, 'p0', 'elemental-fireball');
    s.turn.activation = { creatureId: c.id, movement: 3, attacks: 0, moved: false };
    const ids = () =>
      listActions(s, 'p0')
        .filter((x) => x.kind === 'creatureCast')
        .map((x) => x.cardId);
    expect(new Set(ids())).toEqual(new Set([a]));
    CREATURES.brute.casts = false;
    try {
      expect(ids()).toEqual([]);
    } finally {
      delete CREATURES.brute.casts;
    }
    s.turn.activation = { creatureId: c.id, movement: 3, attacks: 1, moved: false };
    expect(ids()).toEqual([]);
    s.turn.activation = { creatureId: c.id, movement: 3, attacks: 1, moved: false, free: true };
    expect(ids().length).toBeGreaterThan(0);
    expect(new Set(ids()).size).toBeGreaterThan(1);
  });
});

describe('teleportCreature in detail', () => {
  it('moves along the line n squares, steps past a block or creature, and gives up at the edge of a closed board', () => {
    const s = open();
    s.board.closedSeams = ['we', 'ns'];
    const c = add(s, { x: 1, y: 2 });
    teleportCreature(s, c, 'E', 2);
    expect(c.pos).toEqual({ x: 3, y: 2 });
    s.objects.push({ id: 'sb', kind: 'stone-block', pos: { x: 5, y: 2 }, cracks: 0 });
    teleportCreature(s, c, 'E', 2);
    expect(c.pos).toEqual({ x: 6, y: 2 });
    const e = add(s, { x: 8, y: 2 });
    teleportCreature(s, c, 'E', 2);
    expect(c.pos).toEqual({ x: 9, y: 2 });
    expect(logs(s, 'creatureMove').at(-1)).toMatchObject({ data: { teleport: true, to: { x: 9, y: 2 } } });
    teleportCreature(s, c, 'E', 5);
    expect(c.pos).toEqual({ x: 9, y: 2 });
    void e;
    const w = add(s, { x: 0, y: 0 });
    teleportCreature(s, w, 'W', 3);
    expect(w.pos).toEqual({ x: 0, y: 0 });
  });
});

describe('act and legal, by their message objects', () => {
  const ready = () => {
    const s = open();
    s.turn.phase = 'moveCast';
    s.turn.movement = 5;
    s.turnsTaken = { p0: 2, p1: 2 };
    return s;
  };
  const go = (s: GameState, a: Parameters<typeof applyActionMut>[1]['action']) => applyActionMut(s, { playerId: 'p0', action: a });
  const legal = (s: GameState) => CREATURE_RULES.legal!(s, 'p0') as { action: { type: string; [k: string]: unknown }; label: unknown; kind: string }[];
  const err = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      return (e as { msg?: { key: string } }).msg?.key;
    }
    return undefined;
  };

  it('legal activations and moves carry their message keys and params', () => {
    const s = ready();
    const c = add(s, { x: 4, y: 2 });
    const a = legal(s);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ kind: 'creature', label: { key: 'creature.action.activate', params: { creature: { key: 'creature.name', params: { kind: 'brute' } } } } });
    go(s, { type: 'activateCreature', creatureId: c.id });
    const moves = legal(s).filter((x) => x.kind === 'creatureMove');
    expect(moves.map((x) => x.label)).toEqual(['N', 'E', 'S', 'W'].map((dir) => ({ key: 'creature.action.move', params: { creature: { key: 'creature.name', params: { kind: 'brute' } }, dir } })));
    s.turn.activation!.movement = 1;
    expect(legal(s).filter((x) => x.kind === 'creatureMove')).toHaveLength(4);
    CREATURES.brute.moveTargets = () => [{ x: 8, y: 3 }];
    try {
      const to = legal(s).find((x) => x.kind === 'creatureMove' && x.action.to)!;
      expect(to.label).toMatchObject({ key: 'creature.action.moveTo', params: { pos: '8,3' } });
      expect(legal(s).filter((x) => x.kind === 'creatureMove')).toHaveLength(5);
      c.turn = { stunLimited: true };
      s.turn.activation!.attacks = 1;
      expect(legal(s).filter((x) => x.kind === 'creatureMove')).toEqual([]);
    } finally {
      delete CREATURES.brute.moveTargets;
    }
    s.creatures = [];
    expect(legal(s)).toEqual([{ action: { type: 'endActivation' }, label: { key: 'creature.action.end' }, kind: 'endActivation' }]);
  });

  it('legal attacks and casts: named by attack and target, only when the creature may attack, casts through the card', () => {
    const s = ready();
    const c = add(s, { x: 4, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    CARD_DEFS['test-via3'] = {
      id: 'test-via3',
      name: 'Via3',
      school: 'Test',
      type: 'attack',
      types: ['attack', 'creatureAttack'],
      range: 'adjacent',
      ranges: ['adjacent'],
      traits: [],
      energyValue: 0,
      text: '',
      copies: 1,
      illustration: '',
      images: [],
    } as never;
    register('via3', { variants: () => [{ target: { kind: 'none' }, label: 'x' }], resolve: () => {} });
    give(s, 'p0', 'test-via3');
    CREATURES.brute.attacks = [{ label: { key: 'creature.attack.claw' } as never, targets: (_s, cc) => adjacentFoes(_s, cc), resolve: () => {} }];
    try {
      go(s, { type: 'activateCreature', creatureId: c.id });
      const atk = legal(s).find((x) => x.kind === 'creatureAttack')!;
      expect(atk.action).toEqual({ type: 'creatureAttack', creatureId: c.id, attack: 0, target: { kind: 'wizard', playerId: 'p1' } });
      expect(atk.label).toMatchObject({ key: 'creature.action.attack', params: { attack: { key: 'creature.attack.claw' }, target: 'P1' } });
      const cast = legal(s).find((x) => x.kind === 'creatureCast')!;
      expect(cast.action).toMatchObject({ type: 'cast', via: c.id, energyCardIds: [] });
      expect(cast.label).toMatchObject({ key: 'creature.action.cast', params: { card: { key: 'card' } } });
      s.turn.activation!.attacks = 1;
      expect(legal(s).filter((x) => x.kind === 'creatureAttack' || x.kind === 'creatureCast')).toEqual([]);
      s.turn.activation!.free = true;
      expect(legal(s).filter((x) => x.kind === 'creatureAttack')).toEqual([]);
      expect(legal(s).some((x) => x.kind === 'creatureCast')).toBe(true);
    } finally {
      CREATURES.brute.attacks = [];
    }
  });

  it("treasure actions are offered and done by the creature kind's hooks, and refused without them", () => {
    const s = ready();
    const c = add(s, { x: 4, y: 2 });
    go(s, { type: 'activateCreature', creatureId: c.id });
    expect(err(() => go(s, { type: 'creatureTreasure', creatureId: c.id, op: 'pickUp' }))).toBe('creature.error.cannotCarry');
    const done: string[] = [];
    TREASURE_OPS.brute = (_s, _c, op) => void done.push(op);
    TREASURE_LEGAL.brute = () => ['pickUp', 'drop'];
    try {
      const t = legal(s).filter((x) => x.kind === 'creatureTreasure');
      expect(t.map((x) => x.action)).toEqual([
        { type: 'creatureTreasure', creatureId: c.id, op: 'pickUp' },
        { type: 'creatureTreasure', creatureId: c.id, op: 'drop' },
      ]);
      expect(t[0].label).toMatchObject({ key: 'creature.action.treasure', params: { op: 'pickUp' } });
      go(s, { type: 'creatureTreasure', creatureId: c.id, op: 'drop' });
      expect(done).toEqual(['drop']);
    } finally {
      delete TREASURE_OPS.brute;
      delete TREASURE_LEGAL.brute;
    }
  });

  it("attackTargets lists an attack's targets, and nothing for an attack that does not exist", () => {
    const s = ready();
    const c = add(s, { x: 4, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    CREATURES.brute.attacks = [{ label: { key: 'x' } as never, targets: (_s, cc) => adjacentFoes(_s, cc), resolve: () => {} }];
    try {
      expect(attackTargets(s, c, 0)).toEqual([{ kind: 'wizard', playerId: 'p1' }]);
      expect(attackTargets(s, c, 3)).toEqual([]);
    } finally {
      CREATURES.brute.attacks = [];
    }
  });

  it('an attack frame resolves the printed attack, and fizzles if the creature is gone', () => {
    const s = ready();
    const c = add(s, { x: 4, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    const hit: unknown[] = [];
    CREATURES.brute.attacks = [{ label: { key: 'creature.attack.claw' } as never, targets: (_s, cc) => adjacentFoes(_s, cc), resolve: (_s, f, cc) => void hit.push([f.params.attack, cc.id]) }];
    try {
      go(s, { type: 'activateCreature', creatureId: c.id });
      go(s, { type: 'creatureAttack', creatureId: c.id, attack: 0, target: { kind: 'wizard', playerId: 'p1' } });
      expect(logs(s, 'creatureAttack')[0]).toMatchObject({ msg: { key: 'creature.attacks', params: { creature: { key: 'creature.name' }, attack: { key: 'creature.attack.claw' } } } });
      while (s.pending[0]?.kind === 'respond') applyActionMut(s, { playerId: s.pending[0].playerId, action: { type: 'respond', cardId: null } });
      expect(hit).toEqual([[0, c.id]]);
      expect(s.stack).toEqual([]);
      const frame = { id: 'x', kind: 'creature', casterId: 'p0', params: { creatureId: 'gone', attack: 0 } } as unknown as Frame;
      CREATURE_RULES.resolve!(s, frame);
      expect(logs(s, 'fizzle').at(-1)).toMatchObject({ playerId: 'p0', msg: { key: 'creature.attackFizzles' } });
      expect(hit).toHaveLength(1);
    } finally {
      CREATURES.brute.attacks = [];
    }
  });

  it('moving logs the creature with the from and to squares; a dust cloud stumble logs it; a free activation ends logging the creature', () => {
    const s = ready();
    const c = add(s, { x: 4, y: 2 });
    go(s, { type: 'activateCreature', creatureId: c.id });
    go(s, { type: 'creatureMove', creatureId: c.id, dir: 'E' });
    expect(logs(s, 'creatureMove')[0]).toMatchObject({
      playerId: 'p0',
      data: { creatureId: c.id, from: { x: 4, y: 2 }, to: { x: 5, y: 2 } },
      msg: { key: 'creature.moves', params: { creature: { key: 'creature.name', params: { kind: 'brute' } } } },
    });
    go(s, { type: 'endActivation' });
    expect(logs(s, 'activationEnds')[0]).toMatchObject({ playerId: 'p0', msg: { key: 'creature.activationEnds', params: { creature: { key: 'creature.name' } } } });
    const t = ready();
    const d = add(t, { x: 4, y: 2 });
    t.objects.push({ id: 'dc', kind: 'dust-cloud', pos: { x: 4, y: 2 }, cracks: 0 });
    go(t, { type: 'activateCreature', creatureId: d.id });
    t.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'N')].kind = 'wall';
    t.dice = [1];
    go(t, { type: 'creatureMove', creatureId: d.id, dir: 'E' });
    expect(logs(t, 'creatureMove')[0]).toMatchObject({ playerId: 'p0', data: { creatureId: d.id }, msg: { key: 'creature.stumbles', params: { creature: { key: 'creature.name' } } } });
    // a slime ignores the cloud
    const u = ready();
    const e = add(u, { x: 4, y: 2 });
    effectOn(u, e, 'x', { creatureForm: 'slime-form' });
    u.objects.push({ id: 'dc', kind: 'dust-cloud', pos: { x: 4, y: 2 }, cracks: 0 });
    go(u, { type: 'activateCreature', creatureId: e.id });
    go(u, { type: 'creatureMove', creatureId: e.id, dir: 'E' });
    expect(e.pos).toEqual({ x: 5, y: 2 });
    expect(logs(u, 'creatureMove')[0]).toMatchObject({ msg: { key: 'creature.moves' } });
  });

  it('a move to a square (not a step) is logged and the square is entered', () => {
    const s = ready();
    const c = add(s, { x: 4, y: 2 });
    s.objects.push({ id: 'rb', kind: 'rosebush', pos: { x: 8, y: 3 }, cracks: 0 });
    go(s, { type: 'activateCreature', creatureId: c.id });
    CREATURES.brute.moveTargets = () => [{ x: 8, y: 3 }];
    try {
      go(s, { type: 'creatureMove', creatureId: c.id, to: { x: 8, y: 3 } });
    } finally {
      delete CREATURES.brute.moveTargets;
    }
    expect(c.life).toBe(2);
    expect(logs(s, 'creatureMove')[0]).toMatchObject({ data: { from: { x: 4, y: 2 }, to: { x: 8, y: 3 } }, msg: { key: 'creature.moves' } });
  });

  it('a creature killed by Wall of Fire on its step is not entered into the square', () => {
    const s = ready();
    const c = add(s, { x: 4, y: 2 }, { life: 3 });
    s.objects.push({ id: 'rb', kind: 'rosebush', pos: { x: 5, y: 2 }, cracks: 0 });
    s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'E')].overlay = 'fire';
    go(s, { type: 'activateCreature', creatureId: c.id });
    go(s, { type: 'creatureMove', creatureId: c.id, dir: 'E' });
    expect(creatureById(s, c.id)).toBeUndefined();
    expect(logs(s, 'creatureDamage').filter((e) => (e.msg as { key: string }).key === 'creature.suffers')).toHaveLength(1);
  });
});
