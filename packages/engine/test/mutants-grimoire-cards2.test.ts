// More tests for surviving mutants of cards/grimoire.ts (wiz-war-czh.19.2, docs/architecture/change-safety.md#mutation-testing):
// Reflection, Heal, Dagger, Teleport Foe, Wall of Shadow, and Wall of Water's creature branch. Log events are checked by key and params.
import { afterEach, describe, expect, it } from 'vitest';
import grimoire from '../../../data/cards/expansions/grimoire.json';
import { CARD_DEFS, castVariants } from '../src/index.js';
import { edgeKeyOf } from '../src/board.js';
import { counterOptions } from '../src/engine.js';
import { teleportFoeSquares } from '../src/cards/grimoire.js';
import { CREATURES } from '../src/creatures.js';
import { damageWizard } from '../src/rules.js';
import { IMPLS } from '../src/registry.js';
import type { Creature, Frame, GameState } from '../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

for (const c of grimoire) CARD_DEFS[c.id] ??= c as unknown as (typeof CARD_DEFS)[string];
CREATURES.brute ??= { speed: 3, life: 4, attacks: [] };

const open = (): GameState => {
  const s = setup();
  s.config.expansions = ['classic-grimoire', 'bestial-forces'];
  clearWalls(s);
  s.board.closedSeams = ['we', 'ns'];
  return s;
};
const events = (s: GameState, type: string) => s.log.filter((e) => e.type === type);
const variants = (s: GameState, pid: string, cardId: string) => castVariants(s, pid, { cardId, energyCardIds: [] } as never);
const carry = (s: GameState, pid: string, defId: string) => {
  const c = give(s, pid, defId);
  P(s, pid).hand = P(s, pid).hand.filter((x) => x !== c);
  P(s, pid).items.push(c);
  return c;
};
const defIds = (s: GameState, pid: string, f: Frame) => counterOptions(s, pid, f).map((o) => s.cards[o.cardId].defId);
const mkFrame = (s: GameState, defId: string, target: unknown, params: Record<string, unknown> = {}, energy = 0): Frame =>
  ({
    id: 'ft',
    kind: 'card',
    cardId: give(s, 'p0', defId),
    defId,
    casterId: 'p0',
    target,
    params,
    energy,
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
  }) as unknown as Frame;

afterEach(() => {
  delete CREATURES.brute.attacks;
  CREATURES.brute.attacks = [];
});

describe('Reflection', () => {
  const attack = (s: GameState, target = 'p1') => {
    const fb = give(s, 'p0', 'elemental-fireball');
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: target } });
    return s.stack[0];
  };

  it('is offered only against an attack spell aimed at you alone, not canceled, not your own, not an area or several targets', () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    give(s, 'p1', 'grimoire-reflection');
    const f = attack(s);
    expect(defIds(s, 'p1', f)).toContain('grimoire-reflection');
    f.canceled = true;
    expect(defIds(s, 'p1', f)).not.toContain('grimoire-reflection');
    f.canceled = false;
    f.mods.area = true;
    expect(defIds(s, 'p1', f)).not.toContain('grimoire-reflection');
    delete f.mods.area;
    f.mods.targets = [];
    expect(defIds(s, 'p1', f)).not.toContain('grimoire-reflection');
    delete f.mods.targets;
    f.params = { ...f.params, via: 'k1' };
    expect(defIds(s, 'p1', f)).not.toContain('grimoire-reflection');
    f.params = {};
    f.isAttack = false;
    expect(defIds(s, 'p1', f)).not.toContain('grimoire-reflection');
    f.isAttack = true;
    f.target = { kind: 'wizard', playerId: 'p0' };
    expect(defIds(s, 'p1', f)).not.toContain('grimoire-reflection');
  });

  it('turns the attack on its caster, who may answer it, and the reflector gets the credit', () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    const r = give(s, 'p1', 'grimoire-reflection');
    const f = attack(s);
    const l0 = P(s, 'p0').life;
    act(s, 'p1', { type: 'respond', cardId: r, target: { kind: 'spell', frameId: f.id } });
    expect(f.target).toEqual({ kind: 'wizard', playerId: 'p0' });
    expect(f.mods.reflectedBy).toBe('p1');
    expect(events(s, 'reflect')[0]).toMatchObject({ playerId: 'p1', data: { frameId: f.id }, msg: { key: 'grimoire.reflection.log', params: { name: 'P1', caster: 'P0' } } });
    pass(s);
    expect(P(s, 'p0').life).toBeLessThan(l0);
    expect(P(s, 'p1').life).toBe(15);
  });

  it('does nothing to a missing, canceled or other-target attack, or a target that is not a spell', () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    give(s, 'p1', 'grimoire-reflection');
    const f = attack(s);
    const fr = (target: unknown) => ({ ...mkFrame(s, 'grimoire-reflection', target), casterId: 'p1' }) as Frame;
    IMPLS.reflection.resolve!(s, fr({ kind: 'spell', frameId: 'gone' }));
    IMPLS.reflection.resolve!(s, fr({ kind: 'none' }));
    expect(f.target).toEqual({ kind: 'wizard', playerId: 'p1' });
    f.canceled = true;
    IMPLS.reflection.resolve!(s, fr({ kind: 'spell', frameId: f.id }));
    expect(f.target).toEqual({ kind: 'wizard', playerId: 'p1' });
    f.canceled = false;
    f.target = { kind: 'wizard', playerId: 'p0' };
    IMPLS.reflection.resolve!(s, fr({ kind: 'spell', frameId: f.id }));
    expect(f.target).toEqual({ kind: 'wizard', playerId: 'p0' });
    expect(events(s, 'reflect')).toEqual([]);
  });
});

describe('Heal', () => {
  const attack = (s: GameState) => {
    const fb = give(s, 'p0', 'elemental-fireball');
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    return s.stack[0];
  };

  it('is offered against a spell that attacks or targets you, once, and not against your own', () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    const h = give(s, 'p1', 'grimoire-heal');
    const f = attack(s);
    expect(defIds(s, 'p1', f)).toContain('grimoire-heal');
    f.mods.healFor = ['p1'];
    expect(defIds(s, 'p1', f)).not.toContain('grimoire-heal');
    f.mods.healFor = ['p0'];
    expect(defIds(s, 'p1', f)).toContain('grimoire-heal');
    f.mods.healFor = undefined;
    f.canceled = true;
    expect(defIds(s, 'p1', f)).not.toContain('grimoire-heal');
    f.canceled = false;
    f.isAttack = false;
    expect(defIds(s, 'p1', f)).toContain('grimoire-heal');
    f.target = { kind: 'wizard', playerId: 'p0' };
    expect(defIds(s, 'p1', f)).not.toContain('grimoire-heal');
    void h;
  });

  it('turns the magical damage into life, logging both the Heal and the life gained; a Shield reduction is used up first', () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    P(s, 'p1').life = 10;
    const h = give(s, 'p1', 'grimoire-heal');
    const f = attack(s);
    act(s, 'p1', { type: 'respond', cardId: h, target: { kind: 'spell', frameId: f.id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(15);
    expect(events(s, 'heal')[0]).toMatchObject({ playerId: 'p1', msg: { key: 'grimoire.heal.log', params: { name: 'P1' } } });
    expect(events(s, 'heal')[1]).toMatchObject({ playerId: 'p1', msg: { key: 'grimoire.heal.healed', params: { name: 'P1', n: 5 } } });
  });

  it('ignores a spell that is gone or a target that is not a spell', () => {
    const s = open();
    IMPLS.heal.resolve!(s, mkFrame(s, 'grimoire-heal', { kind: 'spell', frameId: 'gone' }));
    IMPLS.heal.resolve!(s, mkFrame(s, 'grimoire-heal', { kind: 'none' }));
    expect(events(s, 'heal')).toEqual([]);
  });
});

describe('Dagger', () => {
  it('thrown at a wizard in view: 3 physical damage, the dagger lands there, logged; only wizards and creatures are offered', () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    const d = carry(s, 'p0', 'grimoire-dagger');
    s.objects.push({ id: 'o1', kind: 'item', pos: { x: 3, y: 2 }, cracks: 0 });
    const uses = IMPLS.dagger.itemUses!({ s, casterId: 'p0', cardId: d, origin: P(s, 'p0').pos, energy: 0 } as never);
    expect(uses.map((u) => u.target)).toEqual([{ kind: 'wizard', playerId: 'p1' }]);
    expect((uses[0].label as { key: string }).key).toBe('grimoire.dagger.throw');
    act(s, 'p0', { type: 'useItem', cardId: d, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').life).toBe(12);
    expect(P(s, 'p0').items).not.toContain(d);
    const lying = s.objects.find((o) => o.cardId === d)!;
    expect(lying).toMatchObject({ kind: 'item', pos: { x: 5, y: 2 }, cracks: 0 });
    expect(events(s, 'throw').at(-1)).toMatchObject({
      playerId: 'p0',
      data: { defId: 'grimoire-dagger', target: { kind: 'wizard', playerId: 'p1' }, land: { x: 5, y: 2 } },
      msg: { key: 'grimoire.dagger.lands' },
    });
    const hit = events(s, 'damage').find((e) => (e.msg as { key: string }).key === 'log.suffers')!;
    expect(hit.msg).toMatchObject({ params: { n: 3, magical: 'no' } });
  });

  it("a carrier's punch does 3, and no more with two daggers", () => {
    const s = open();
    place(s, 'p0', { x: 4, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    carry(s, 'p0', 'grimoire-dagger');
    carry(s, 'p0', 'grimoire-dagger');
    s.turn.attacks = 0;
    act(s, 'p0', { type: 'punch', target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').life).toBe(12);
  });

  it('a dagger already thrown away cannot be thrown again', () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    const f = { ...mkFrame(s, 'grimoire-dagger', { kind: 'wizard', playerId: 'p1' }), kind: 'use' } as Frame;
    f.cardId = 'nope';
    s.cards.nope = { id: 'nope', defId: 'grimoire-dagger' };
    const n = s.objects.length;
    IMPLS.dagger.resolveUse!(s, f);
    expect(s.objects).toHaveLength(n);
    expect(events(s, 'throw')).toEqual([]);
  });
});

describe('Teleport Foe', () => {
  it('teleportFoeSquares: every square within n steps, ignoring walls, never the start, never a filled square or a closed seam', () => {
    const s = open();
    const from = { x: 4, y: 2 };
    s.board.edges[edgeKeyOf(from, 'E')].kind = 'wall';
    const one = teleportFoeSquares(s, from, 1);
    expect(one.map((p) => `${p.x},${p.y}`).sort()).toEqual(['3,2', '4,1', '4,3', '5,2']);
    const two = teleportFoeSquares(s, from, 2).map((p) => `${p.x},${p.y}`);
    expect(two).toContain('6,2');
    expect(two).toContain('5,3');
    expect(two).not.toContain('4,2');
    expect(new Set(two).size).toBe(two.length);
    s.objects.push(
      { id: 'sb', kind: 'stone-block', pos: { x: 5, y: 2 }, cracks: 0 },
      { id: 'rb', kind: 'rosebush', pos: { x: 3, y: 2 }, cracks: 0 },
      { id: 'it', kind: 'item', pos: { x: 4, y: 1 }, cracks: 0 },
    );
    const filled = teleportFoeSquares(s, from, 1).map((p) => `${p.x},${p.y}`);
    expect(filled.sort()).toEqual(['4,1', '4,3']);
    // a filled square can still be passed through
    expect(teleportFoeSquares(s, from, 2).map((p) => `${p.x},${p.y}`)).toContain('6,2');
    const edge = { x: 0, y: 0 };
    expect(
      teleportFoeSquares(s, edge, 1)
        .map((p) => `${p.x},${p.y}`)
        .sort(),
    ).toEqual(['0,1', '1,0']);
    s.board.closedSeams = undefined;
    expect(teleportFoeSquares(s, edge, 1)).toHaveLength(4);
    expect(teleportFoeSquares(s, from, 0)).toEqual([]);
  });

  it('is offered for each foe in view and each square its energy reaches, never yourself, and sends the foe there and into it', () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    s.objects.push({ id: 'rb', kind: 'thornbush', pos: { x: 4, y: 3 }, cracks: 0 });
    const c = give(s, 'p0', 'grimoire-teleport-foe');
    const vs = variants(s, 'p0', c);
    expect(vs.length).toBeGreaterThan(0);
    expect(vs.every((v) => v.target.kind === 'wizard' && (v.target as { playerId: string }).playerId === 'p1')).toBe(true);
    expect(vs.find((v) => JSON.stringify(v.params) === JSON.stringify({ to: { x: 4, y: 3 } }))).toBeUndefined();
    const to = vs.find((v) => JSON.stringify(v.params) === JSON.stringify({ to: { x: 4, y: 1 } }))!;
    expect(to.label as { key: string; params: { pos: string } }).toMatchObject({ key: 'grimoire.teleportFoe.variant', params: { pos: '4,1' } });
    act(s, 'p0', { type: 'cast', cardId: c, target: to.target, params: to.params });
    pass(s);
    expect(P(s, 'p1').pos).toEqual({ x: 4, y: 1 });
    expect(events(s, 'move').at(-1)).toMatchObject({
      playerId: 'p1',
      data: { teleport: true, from: { x: 4, y: 2 }, to: { x: 4, y: 1 } },
      msg: { key: 'grimoire.teleportFoe.log', params: { name: 'P1' } },
    });
  });

  it('the square entered applies, and nothing happens without a destination', () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    s.objects.push({ id: 'rb', kind: 'rosebush', pos: { x: 4, y: 1 }, cracks: 0 });
    const f = { ...mkFrame(s, 'grimoire-teleport-foe', { kind: 'wizard', playerId: 'p1' }, { to: { x: 4, y: 1 } }), isAttack: true } as Frame;
    IMPLS['teleport-foe'].resolve!(s, f);
    expect(P(s, 'p1').pos).toEqual({ x: 4, y: 1 });
    expect(P(s, 'p1').life).toBe(12);
    const g = { ...mkFrame(s, 'grimoire-teleport-foe', { kind: 'wizard', playerId: 'p1' }, {}), isAttack: true } as Frame;
    IMPLS['teleport-foe'].resolve!(s, g);
    expect(P(s, 'p1').pos).toEqual({ x: 4, y: 1 });
  });
});

describe('Wall of Shadow', () => {
  it('is raised on an open border line in view: an overlay, an effect, a log with the key; not on a wall or a shadow already there', () => {
    const s = open();
    place(s, 'p0', { x: 2, y: 2 });
    const c = give(s, 'p0', 'grimoire-wall-of-shadow');
    const vs = variants(s, 'p0', c);
    expect(vs.length).toBeGreaterThan(0);
    const key = edgeKeyOf({ x: 3, y: 2 }, 'E');
    expect(vs.map((v) => (v.target as { key: string }).key)).toContain(key);
    expect((vs[0].label as { key: string }).key).toBe('grimoire.shadow.variant');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'edge', key } });
    pass(s);
    const e = s.board.edges[key];
    expect(e.overlay).toBe('shadow');
    expect(s.effects.find((x) => x.id === e.overlayBy)).toMatchObject({ target: { kind: 'edge', key } });
    expect(events(s, 'create').at(-1)).toMatchObject({ playerId: 'p0', data: { key }, msg: { key: 'grimoire.shadow.log' } });
    expect(variants(s, 'p0', give(s, 'p0', 'grimoire-wall-of-shadow')).map((v) => (v.target as { key: string }).key)).not.toContain(key);
    const t = open();
    place(t, 'p0', { x: 2, y: 2 });
    t.board.edges[key].kind = 'wall';
    const n = t.effects.length;
    IMPLS['wall-of-shadow'].resolve!(t, mkFrame(t, 'grimoire-wall-of-shadow', { kind: 'edge', key }));
    IMPLS['wall-of-shadow'].resolve!(t, mkFrame(t, 'grimoire-wall-of-shadow', { kind: 'edge', key: 'h:99,99' }));
    IMPLS['wall-of-shadow'].resolve!(t, mkFrame(t, 'grimoire-wall-of-shadow', { kind: 'none' }));
    expect(t.effects).toHaveLength(n);
    expect(t.board.edges[key].overlay).toBeUndefined();
  });

  it('as a counter it is offered against an attack seen along a line the shadow would break, and makes that attack miss', () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    const w = give(s, 'p1', 'grimoire-wall-of-shadow');
    const fb = give(s, 'p0', 'elemental-fireball');
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    const f = s.stack[0];
    const opt = counterOptions(s, 'p1', f).find((o) => o.cardId === w)!;
    expect(opt).toBeDefined();
    expect(opt.variants.length).toBeGreaterThan(0);
    const v = opt.variants[0];
    expect((v.label as { key: string }).key).toBe('grimoire.shadow.counter');
    expect(v.params).toEqual({ evade: f.id });
    // the shadow is only tried, not left behind, while the options are listed
    expect(Object.values(s.board.edges).some((e) => e.overlay)).toBe(false);
    act(s, 'p1', { type: 'respond', cardId: w, target: v.target, params: v.params });
    pass(s);
    expect(P(s, 'p1').life).toBe(15);
    expect(Object.values(s.board.edges).some((e) => e.overlay === 'shadow')).toBe(true);
  });

  it('is not offered as a counter when the attacker could not be hidden from, or is not attacking you', () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    const w = give(s, 'p1', 'grimoire-wall-of-shadow');
    const fb = give(s, 'p0', 'elemental-fireball');
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    const f = s.stack[0];
    f.canceled = true;
    expect(counterOptions(s, 'p1', f).some((o) => o.cardId === w)).toBe(false);
    f.canceled = false;
    f.casterId = 'p1';
    expect(counterOptions(s, 'p1', f).some((o) => o.cardId === w)).toBe(false);
  });

  it('fire in either square burns a shadow away, logged; fire elsewhere does not', () => {
    const s = open();
    place(s, 'p0', { x: 2, y: 2 });
    const c = give(s, 'p0', 'grimoire-wall-of-shadow');
    const key = edgeKeyOf({ x: 2, y: 2 }, 'E');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'edge', key } });
    pass(s);
    place(s, 'p1', { x: 8, y: 4 });
    damageWizard(s, 'p1', 1, { magical: true, element: 'fire', sourceId: null, isAttack: false });
    expect(s.board.edges[key].overlay).toBe('shadow');
    damageWizard(s, 'p0', 1, { magical: true, element: 'water', sourceId: null, isAttack: false });
    expect(s.board.edges[key].overlay).toBe('shadow');
    damageWizard(s, 'p0', 1, { magical: true, element: 'fire', sourceId: null, isAttack: false });
    expect(s.board.edges[key].overlay).toBeUndefined();
    expect(s.board.edges[key].overlayBy).toBeUndefined();
    expect(events(s, 'end').find((e) => (e.msg as { key: string }).key === 'grimoire.shadow.burned')).toMatchObject({ data: { key } });
  });
});

describe('Wall of Water and creatures', () => {
  const water = (s: GameState) => {
    const c = give(s, 'p0', 'grimoire-wall-of-water');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
  };
  const brute = (s: GameState, x: number, y: number): Creature => {
    const c: Creature = { id: `kw${x}${y}`, kind: 'brute', controller: 'p1', summoner: 'p1', pos: { x, y }, life: 8, stun: 0, effectId: '' };
    (s.creatures ??= []).push(c);
    return c;
  };

  it('washes a creature within 2 squares in view 2 squares away, and hurts it for each square it could not move', () => {
    const s = open();
    place(s, 'p0', { x: 3, y: 2 });
    const c = brute(s, 4, 2);
    water(s);
    expect(c.pos).toEqual({ x: 6, y: 2 });
    expect(c.life).toBe(8);
    const t = open();
    place(t, 'p0', { x: 3, y: 2 });
    const d = brute(t, 4, 2);
    t.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'E')].kind = 'wall';
    water(t);
    expect(d.pos).toEqual({ x: 4, y: 2 });
    expect(d.life).toBe(6);
    const u = open();
    place(u, 'p0', { x: 3, y: 2 });
    const e = brute(u, 4, 2);
    u.board.edges[edgeKeyOf({ x: 5, y: 2 }, 'E')].kind = 'wall';
    water(u);
    expect(e.pos).toEqual({ x: 5, y: 2 });
    expect(e.life).toBe(7);
  });

  it('leaves a creature farther than 2 squares alone', () => {
    const s = open();
    place(s, 'p0', { x: 0, y: 2 });
    const c = brute(s, 3, 2);
    water(s);
    expect(c.pos).toEqual({ x: 3, y: 2 });
  });
});

describe('Ugly', () => {
  const cast = (s: GameState) => {
    const c = give(s, 'p0', 'grimoire-ugly');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
  };

  it('is offered to a visible caster only, and sends a foe who sees you along the first shortest route out of your sight, with logs', () => {
    const s = open();
    s.board.closedSeams = ['we', 'ns'];
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    // a wall along the row makes the square north of the foe out of sight
    for (const x of [2, 3]) s.board.edges[edgeKeyOf({ x, y: 2 }, 'N')].kind = 'wall';
    const c = give(s, 'p0', 'grimoire-ugly');
    expect(variants(s, 'p0', c)).toHaveLength(1);
    cast(s);
    expect(events(s, 'ugly')[0]).toMatchObject({ playerId: 'p0', msg: { key: 'grimoire.ugly.log', params: { name: 'P0' } } });
    expect(events(s, 'move').at(-1)).toMatchObject({ playerId: 'p1', msg: { key: 'grimoire.ugly.flee', params: { name: 'P1' } } });
    expect(P(s, 'p1').pos).toEqual({ x: 4, y: 1 });
  });

  it('the route is the first of the shortest in N, E, S, W order that ends out of sight, or none', () => {
    const s = open();
    place(s, 'p0', { x: 0, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'N')].kind = 'open';
    for (const [x, y] of [
      [4, 1],
      [3, 1],
      [4, 3],
      [3, 3],
    ])
      void [x, y];
    // wall off the row so one step north is out of sight
    for (let x = 1; x < 10; x++) s.board.edges[edgeKeyOf({ x, y: 2 }, 'N')].kind = 'wall';
    const { uglyRoute } = require_grimoire();
    expect(uglyRoute(s, P(s, 'p0').pos, P(s, 'p1'))).toBeNull();
    s.board.edges[edgeKeyOf({ x: 4, y: 2 }, 'N')].kind = 'open';
    const r = uglyRoute(s, P(s, 'p0').pos, P(s, 'p1'));
    expect(r).toEqual(['N']);
    expect(P(s, 'p1').pos).toEqual({ x: 4, y: 2 });
  });

  it('does nothing for an invisible caster, a dead one, or a foe who cannot see you', () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    s.effects.push({
      id: 'inv',
      cardId: 'z',
      defId: 'mutation-invisibility',
      casterId: 'p0',
      target: { kind: 'wizard', playerId: 'p0' },
      energy: 0,
      tokens: null,
      maintained: false,
      data: { status: 'invisible' },
    });
    const c = give(s, 'p0', 'grimoire-ugly');
    expect(variants(s, 'p0', c)).toEqual([]);
    IMPLS.ugly.resolve!(s, mkFrame(s, 'grimoire-ugly', { kind: 'wizard', playerId: 'p0' }));
    expect(events(s, 'ugly')).toEqual([]);
    s.effects = [];
    P(s, 'p0').alive = false;
    IMPLS.ugly.resolve!(s, mkFrame(s, 'grimoire-ugly', { kind: 'wizard', playerId: 'p0' }));
    expect(events(s, 'ugly')).toEqual([]);
  });
});

import * as grimoireMod from '../src/cards/grimoire.js';
function require_grimoire() {
  return grimoireMod;
}
