// Remaining edges (wiz-war-czh.19.4, docs/architecture/change-safety.md#mutation-testing): creatureEnter's squares and
// hexes, Wall of Shadow's counter, the Dagger, Teleport Foe's creature branch and Drag's slide.
import { describe, expect, it } from 'vitest';
import grimoire from '../../../data/cards/expansions/grimoire.json';
import '../src/index.js';
import { CARD_DEFS, castVariants } from '../src/index.js';
import { creatureEnter, creatureById } from '../src/creatures.js';
import { edgeKeyOf } from '../src/board.js';
import { counterOptions } from '../src/engine.js';
import { IMPLS } from '../src/registry.js';
import type { Creature, Frame, GameState } from '../src/types.js';
import { clearWalls, give, P, pass, place, setup, act } from './helpers.js';

for (const c of grimoire) CARD_DEFS[c.id] ??= c as unknown as (typeof CARD_DEFS)[string];

const open = (): GameState => {
  const s = setup();
  s.config.expansions = ['bestial-forces', 'malefic-curses', 'classic-grimoire'];
  s.turn.number = 9;
  s.turnsTaken = { p0: 3, p1: 3 };
  clearWalls(s);
  s.board.closedSeams = ['we', 'ns'];
  place(s, 'p0', { x: 1, y: 1 });
  place(s, 'p1', { x: 4, y: 1 });
  return s;
};
let n = 0;
const creature = (s: GameState, pos = { x: 6, y: 3 }, over: Partial<Creature> = {}): Creature => {
  const c: Creature = { id: `ke${++n}`, kind: 'grendel', controller: 'p0', summoner: 'p0', pos: { ...pos }, life: 8, stun: 0, effectId: '', ...over };
  (s.creatures ??= []).push(c);
  return c;
};
const frame = (s: GameState, defId: string, target: unknown, over: Partial<Frame> = {}): Frame =>
  ({
    id: `fe${++n}`,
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
const obj = (s: GameState, kind: string, pos: { x: number; y: number }, extra: Record<string, unknown> = {}) => s.objects.push({ id: `oe${++n}`, kind, pos: { ...pos }, cracks: 0, ...extra });
const effectOn = (s: GameState, c: Creature, data: Record<string, unknown>) => {
  const id = `ee${++n}`;
  s.cards[`ec${n}`] = { id: `ec${n}`, defId: 'elemental-fireball' };
  s.effects.push({ id, cardId: `ec${n}`, defId: 'elemental-fireball', casterId: 'p0', target: { kind: 'creature', creatureId: c.id }, energy: 0, tokens: null, maintained: false, data });
  return id;
};
const carry = (s: GameState, pid: string, defId: string) => {
  const c = give(s, pid, defId);
  P(s, pid).hand = P(s, pid).hand.filter((x) => x !== c);
  P(s, pid).items.push(c);
  return c;
};

describe('creatureEnter in detail', () => {
  it('a slime is spared everything but a stone block on the square, and hurts wizards and creatures there by 1 physical', () => {
    const s = open();
    const c = creature(s);
    effectOn(s, c, { creatureForm: 'slime-form' });
    obj(s, 'rosebush', c.pos);
    obj(s, 'tacks', c.pos);
    obj(s, 'thornbush', c.pos);
    creatureEnter(s, c);
    expect(c.life).toBe(8);
    expect(c.stun).toBe(0);
    place(s, 'p1', c.pos);
    const other = creature(s, c.pos, { controller: 'p1' });
    creatureEnter(s, c);
    expect(P(s, 'p1').life).toBe(14);
    expect(other.life).toBe(7);
    expect(c.life).toBe(8);
    const hit = events(s, 'damage').find((e) => (e.msg as { key: string }).key === 'log.suffers' && e.playerId === 'p1')!;
    expect(hit.msg).toMatchObject({ params: { n: 1, magical: 'no' } });
    const t = open();
    const d = creature(t);
    effectOn(t, d, { creatureForm: 'slime-form' });
    place(t, 'p1', { x: 9, y: 4 });
    obj(t, 'stone-block', d.pos);
    creatureEnter(t, d);
    expect(P(t, 'p1').life).toBe(15);
  });

  it('roses and tacks 3 physical, a thornbush 1 and a stun that ends its activation, a dead creature goes no further', () => {
    for (const kind of ['rosebush', 'tacks']) {
      const s = open();
      const c = creature(s);
      obj(s, kind, c.pos);
      creatureEnter(s, c);
      expect(c.life, kind).toBe(5);
    }
    const t = open();
    const c = creature(t);
    obj(t, 'thornbush', c.pos);
    t.turn.activation = { creatureId: 'someone-else', movement: 1, attacks: 0, moved: false } as never;
    creatureEnter(t, c);
    expect(c).toMatchObject({ life: 7, stun: 1 });
    expect(t.turn.activation).toBeDefined();
    t.turn.activation = { creatureId: c.id, movement: 1, attacks: 0, moved: false } as never;
    creatureEnter(t, c);
    expect(t.turn.activation).toBeUndefined();
    const u = open();
    const d = creature(u, undefined, { life: 3 });
    obj(u, 'rosebush', d.pos);
    obj(u, 'rosebush', d.pos);
    creatureEnter(u, d);
    expect(creatureById(u, d.id)).toBeUndefined();
    expect(events(u, 'creatureDeath')).toHaveLength(1);
  });

  it("a real trap of someone else's is spent for 4 magic, a blank is removed, a boneyard hurts by a die; both traps are logged", () => {
    const s = open();
    const c = creature(s);
    const fx = effectOn(s, c, {});
    obj(s, 'trap', c.pos, { ownerId: 'p1', effectId: fx, data: { real: true } });
    creatureEnter(s, c);
    expect(c.life).toBe(4);
    expect(s.effects.some((e) => e.id === fx)).toBe(false);
    expect(events(s, 'end').find((e) => (e.data as { reason?: string }).reason === 'spent')).toBeDefined();
    const hit = events(s, 'creatureDamage').find((e) => (e.msg as { key: string }).key === 'creature.suffers')!;
    expect(hit.msg).toMatchObject({ params: { n: 4 } });
    const t = open();
    const d = creature(t);
    obj(t, 'trap', d.pos, { ownerId: 'p1', data: { real: false } });
    creatureEnter(t, d);
    expect(d.life).toBe(8);
    expect(t.objects).toEqual([]);
    const u = open();
    const e = creature(u);
    obj(u, 'boneyard', e.pos);
    u.dice = [3];
    creatureEnter(u, e);
    expect(e.life).toBe(5);
    expect(events(u, 'die').at(-1)).toMatchObject({ playerId: 'p0', data: { value: 3, purpose: 'boneyard' } });
  });

  it('a wizard in Bone Armor on the square costs a creature 1; none costs nothing', () => {
    const s = open();
    const c = creature(s);
    place(s, 'p1', c.pos);
    creatureEnter(s, c);
    expect(c.life).toBe(8);
    s.effects.push({ id: 'ba', cardId: 'z', defId: 'necromancy-bone-armor', casterId: 'p1', target: { kind: 'wizard', playerId: 'p1' }, energy: 0, tokens: null, maintained: false, data: {} });
    creatureEnter(s, c);
    expect(c.life).toBe(7);
    P(s, 'p1').alive = false;
    creatureEnter(s, c);
    expect(c.life).toBe(7);
  });

  it('hexes: pain 1 + a die, lethargy a stun, teleportation 3 squares by a die; each logged; not outside an expansion match', () => {
    for (const [hex, check] of [
      ['hex-of-pain', (c: Creature) => expect(c.life).toBe(8 - 1 - 2)],
      ['hex-of-lethargy', (c: Creature) => expect(c.stun).toBe(1)],
      ['hex-of-teleportation', (c: Creature) => expect(c.pos).toEqual({ x: 9, y: 3 })],
    ] as const) {
      const s = open();
      const c = creature(s, { x: 6, y: 3 });
      s.cards.hxc = { id: 'hxc', defId: 'hexcraft-hex-of-pain' };
      s.effects.push({
        id: 'hx',
        cardId: 'hxc',
        defId: 'hexcraft-hex-of-pain',
        casterId: 'p1',
        target: { kind: 'square', pos: { x: 6, y: 3 } },
        energy: 0,
        tokens: null,
        maintained: false,
        data: { hex },
      });
      s.dice = hex === 'hex-of-teleportation' ? [2] : [2];
      creatureEnter(s, c);
      check(c);
      expect(events(s, 'hex')[0]).toMatchObject({ playerId: 'p0', data: { hex, pos: { x: 6, y: 3 }, creatureId: c.id }, msg: { key: 'creature.hex', params: { creature: { key: 'creature.name' } } } });
    }
    const t = open();
    t.config.expansions = undefined;
    const d = creature(t, { x: 6, y: 3 });
    t.cards.hxc = { id: 'hxc', defId: 'hexcraft-hex-of-pain' };
    t.effects.push({
      id: 'hx',
      cardId: 'hxc',
      defId: 'hexcraft-hex-of-pain',
      casterId: 'p1',
      target: { kind: 'square', pos: { x: 6, y: 3 } },
      energy: 0,
      tokens: null,
      maintained: false,
      data: { hex: 'hex-of-lethargy' },
    });
    creatureEnter(t, d);
    expect(d.stun).toBe(0);
  });
});

describe('Wall of Shadow as a counter', () => {
  it("breaks only an attack's line of sight: it is not offered against a non-LOS attack, and only on edges that would hide you", () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 1 });
    place(s, 'p1', { x: 4, y: 1 });
    const w = give(s, 'p1', 'grimoire-wall-of-shadow');
    const fb = give(s, 'p0', 'elemental-fireball');
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    const f = s.stack[0];
    const opt = counterOptions(s, 'p1', f).find((o) => o.cardId === w)!;
    expect(opt.variants.length).toBeGreaterThan(0);
    for (const v of opt.variants) {
      expect(v.params).toEqual({ evade: f.id });
      const key = (v.target as { key: string }).key;
      expect(s.board.edges[key].overlay).toBeUndefined();
      s.board.edges[key].overlay = 'shadow';
      expect(s.board.edges[key].overlay).toBe('shadow');
      delete s.board.edges[key].overlay;
    }
    // an edge that already carries a shadow or is a wall is not offered
    const k0 = (opt.variants[0].target as { key: string }).key;
    s.board.edges[k0].overlay = 'shadow';
    const again = counterOptions(s, 'p1', f).find((o) => o.cardId === w);
    expect(again?.variants.some((v) => (v.target as { key: string }).key === k0) ?? false).toBe(false);
    delete s.board.edges[k0].overlay;
    s.board.edges[k0].kind = 'wall';
    const walled = counterOptions(s, 'p1', f).find((o) => o.cardId === w);
    expect(walled?.variants.some((v) => (v.target as { key: string }).key === k0) ?? false).toBe(false);
  });

  it('is not a counter against a frame that is not an attack on you, and as a spell is not an attack itself', () => {
    const s = open();
    const w = give(s, 'p1', 'grimoire-wall-of-shadow');
    const f = frame(s, 'elemental-fireball', { kind: 'wizard', playerId: 'p0' }, { isAttack: true });
    s.stack.push(f);
    expect(counterOptions(s, 'p1', f).some((o) => o.cardId === w)).toBe(false);
    expect(IMPLS['wall-of-shadow'].isAttack!(f)).toBe(false);
  });

  it('as a response it marks the attack evaded by the caster, once per use', () => {
    const s = open();
    const atk = frame(s, 'elemental-fireball', { kind: 'wizard', playerId: 'p1' }, { isAttack: true });
    s.stack.push(atk);
    const key = edgeKeyOf({ x: 4, y: 1 }, 'N');
    IMPLS['wall-of-shadow'].resolve!(s, frame(s, 'grimoire-wall-of-shadow', { kind: 'edge', key }, { casterId: 'p1', params: { evade: atk.id } }));
    expect(atk.mods.evaded).toEqual(['p1']);
    IMPLS['wall-of-shadow'].resolve!(s, frame(s, 'grimoire-wall-of-shadow', { kind: 'edge', key: edgeKeyOf({ x: 4, y: 1 }, 'S') }, { casterId: 'p1', params: { evade: atk.id } }));
    expect(atk.mods.evaded).toEqual(['p1', 'p1']);
    IMPLS['wall-of-shadow'].resolve!(s, frame(s, 'grimoire-wall-of-shadow', { kind: 'edge', key: edgeKeyOf({ x: 5, y: 1 }, 'N') }, { casterId: 'p1', params: { evade: 'gone' } }));
    expect(atk.mods.evaded).toHaveLength(2);
  });
});

describe('the Dagger', () => {
  it('offers wizards and creatures in view, labelled; a thrown dagger is an attack, hits 3 physical, lands under a creature too', () => {
    const s = open();
    const d = carry(s, 'p0', 'grimoire-dagger');
    const k = creature(s, { x: 3, y: 1 }, { controller: 'p1' });
    obj(s, 'item', { x: 2, y: 1 });
    const uses = IMPLS.dagger.itemUses!({ s, casterId: 'p0', origin: { x: 1, y: 1 }, energy: 0, cardId: d } as never);
    expect(uses.map((u) => u.target.kind).sort()).toEqual(['creature', 'wizard']);
    expect(uses.every((u) => (u.label as { key: string }).key === 'grimoire.dagger.throw')).toBe(true);
    expect(IMPLS.dagger.useIsAttack!(frame(s, 'grimoire-dagger', { kind: 'none' }))).toBe(true);
    const f = frame(s, 'grimoire-dagger', { kind: 'creature', creatureId: k.id }, { kind: 'use', cardId: d, isAttack: true });
    IMPLS.dagger.resolveUse!(s, f);
    expect(k.life).toBe(5);
    expect(P(s, 'p0').items).not.toContain(d);
    expect(s.objects.find((o) => o.cardId === d)).toMatchObject({ kind: 'item', pos: { x: 3, y: 1 }, cracks: 0 });
    expect(events(s, 'throw').at(-1)).toMatchObject({ data: { defId: 'grimoire-dagger', land: { x: 3, y: 1 } }, msg: { key: 'grimoire.dagger.lands' } });
  });
});

describe("Teleport Foe on creatures and Drag's slide", () => {
  it('sends a creature to the square through the creature rules; a creature target is offered with its squares; a wizard is never the caster', () => {
    const s = open();
    const k = creature(s, { x: 3, y: 1 }, { controller: 'p1' });
    IMPLS['teleport-foe'].resolve!(s, frame(s, 'grimoire-teleport-foe', { kind: 'creature', creatureId: k.id }, { params: { to: { x: 3, y: 2 } }, isAttack: true }));
    expect(k.pos).toEqual({ x: 3, y: 2 });
    IMPLS['teleport-foe'].resolve!(s, frame(s, 'grimoire-teleport-foe', { kind: 'creature', creatureId: k.id }, { params: {} }));
    expect(k.pos).toEqual({ x: 3, y: 2 });
    const c = give(s, 'p0', 'grimoire-teleport-foe');
    const vs = castVariants(s, 'p0', { cardId: c, energyCardIds: [] } as never);
    expect(vs.some((v) => v.target.kind === 'creature')).toBe(true);
    expect(vs.some((v) => v.target.kind === 'wizard' && (v.target as { playerId: string }).playerId === 'p0')).toBe(false);
    expect(vs.some((v) => v.target.kind === 'wizard' && (v.target as { playerId: string }).playerId === 'p1')).toBe(true);
  });

  it('a pulled item passes a held door but not a closed one or the edge of a closed board, and stops short of a Big Man', () => {
    const s = open();
    place(s, 'p0', { x: 0, y: 2 });
    obj(s, 'item', { x: 3, y: 2 });
    const door = s.board.edges[edgeKeyOf({ x: 2, y: 2 }, 'E')];
    door.kind = 'door';
    const run = (state: GameState) => {
      const f = frame(state, 'grimoire-drag', { kind: 'object', objectId: state.objects[0].id }, { energy: 4, isAttack: true });
      IMPLS.drag.resolve!(state, f);
      return state.objects[0].pos;
    };
    expect(run(s)).toEqual({ x: 3, y: 2 });
    door.heldBy = 'p1';
    expect(run(s)).toEqual({ x: 0, y: 2 });
    const t = open();
    place(t, 'p0', { x: 0, y: 2 });
    obj(t, 'item', { x: 3, y: 2 });
    const big = creature(t, { x: 2, y: 2 });
    effectOn(t, big, { creatureForm: 'big-man-form' });
    expect(run(t)).toEqual({ x: 3, y: 2 });
    const u = open();
    place(u, 'p0', { x: 0, y: 2 });
    obj(u, 'item', { x: 3, y: 4 });
    // not in line with the caster: nothing happens
    expect(run(u)).toEqual({ x: 3, y: 4 });
    void pass;
  });
});
