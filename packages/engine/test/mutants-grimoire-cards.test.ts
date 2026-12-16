// Tests added for surviving mutants of cards/grimoire.ts, the cards (wiz-war-czh.19.1,
// docs/architecture/change-safety.md#mutation-testing): Power Run, Drag. Log events are checked by key and params.
import { describe, expect, it } from 'vitest';
import grimoire from '../../../data/cards/expansions/grimoire.json';
import { CARD_DEFS, castVariants } from '../src/index.js';
import { edgeKeyOf } from '../src/board.js';
import { IMPLS } from '../src/registry.js';
import type { Frame } from '../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

for (const c of grimoire) CARD_DEFS[c.id] ??= c as unknown as (typeof CARD_DEFS)[string];

const open = () => {
  const s = setup();
  s.config.expansions = ['classic-grimoire'];
  clearWalls(s);
  s.board.closedSeams = ['we', 'ns'];
  return s;
};
const events = (s: ReturnType<typeof setup>, type: string) => s.log.filter((e) => e.type === type);
const variants = (s: ReturnType<typeof setup>, cardId: string) => castVariants(s, 'p0', { cardId, energyCardIds: [] } as never);

describe('Power Run', () => {
  it('offers 1 to 4 life, never the last point, and nothing to a stunned wizard who has attacked', () => {
    const s = open();
    const c = give(s, 'p0', 'grimoire-power-run');
    expect(variants(s, c).map((v) => v.params)).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }, { n: 4 }]);
    expect(variants(s, c).every((v) => v.target.kind === 'wizard' && (v.target as { playerId: string }).playerId === 'p0')).toBe(true);
    expect(variants(s, c)[2].label as { key: string; params: { n: number } }).toMatchObject({ key: 'grimoire.powerRun.variant', params: { n: 3 } });
    P(s, 'p0').life = 3;
    expect(variants(s, c).map((v) => v.params)).toEqual([{ n: 1 }, { n: 2 }]);
    P(s, 'p0').life = 1;
    expect(variants(s, c)).toEqual([]);
    P(s, 'p0').life = 15;
    s.turn.stunned = true;
    expect(variants(s, c)).toHaveLength(4);
    s.turn.attacked = true;
    expect(variants(s, c)).toEqual([]);
    s.turn.stunned = false;
    expect(variants(s, c)).toHaveLength(4);
  });

  it('costs the life it names, adds that much movement in your own Move and Cast phase, and logs it', () => {
    const s = open();
    const c = give(s, 'p0', 'grimoire-power-run');
    const mv = s.turn.movement;
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' }, params: { n: 4 } });
    pass(s);
    expect(P(s, 'p0').life).toBe(11);
    expect(s.turn.movement).toBe(mv + 4);
    expect(events(s, 'powerRun')[0]).toMatchObject({ playerId: 'p0', msg: { key: 'grimoire.powerRun.log', params: { name: 'P0', n: 4 } } });
  });
});

describe('Drag', () => {
  /** Resolve the card on a target without the legality checks (a wall in the line hides the target from the variants). */
  const resolve = (s: ReturnType<typeof setup>, target: unknown, energy: number) => {
    const f = {
      id: 'f',
      kind: 'card',
      cardId: '',
      defId: 'grimoire-drag',
      casterId: 'p0',
      target,
      params: {},
      energy,
      energyCardIds: [],
      modifierCardIds: [],
      origin: { ...P(s, 'p0').pos },
      status: 'resolve',
      queue: [],
      isSpell: true,
      isAttack: true,
      canceled: false,
      reduce: {},
      durationReduction: 0,
      mods: {},
    } as unknown as Frame;
    IMPLS.drag.resolve!(s, f);
  };
  const cast = (s: ReturnType<typeof setup>, target: unknown, energy = 0) => {
    const c = give(s, 'p0', 'grimoire-drag');
    const e = energy ? give(s, 'p0', `elemental-energy-${energy}`) : null;
    act(s, 'p0', { type: 'cast', cardId: c, target: target as never, ...(e ? { energyCardIds: [e] } : {}) });
    pass(s);
  };
  const item = (s: ReturnType<typeof setup>, id: string, x: number, y: number) => s.objects.push({ id, kind: 'item', pos: { x, y }, cracks: 0 });
  const at = (s: ReturnType<typeof setup>, id: string) => s.objects.find((o) => o.id === id)!.pos;

  it('pulls a wizard in line toward you by its energy, stopping next to you or at a wall', () => {
    const s = open();
    place(s, 'p0', { x: 0, y: 2 });
    place(s, 'p1', { x: 9, y: 2 });
    cast(s, { kind: 'wizard', playerId: 'p1' }, 4);
    expect(P(s, 'p1').pos).toEqual({ x: 5, y: 2 });
    expect(events(s, 'move').at(-1)).toMatchObject({ playerId: 'p1', msg: { key: 'grimoire.drag.log', params: { name: 'P1' } } });
    const t = open();
    place(t, 'p0', { x: 0, y: 2 });
    place(t, 'p1', { x: 9, y: 2 });
    t.board.edges[edgeKeyOf({ x: 7, y: 2 }, 'E')].kind = 'wall';
    resolve(t, { kind: 'wizard', playerId: 'p1' }, 4);
    expect(P(t, 'p1').pos).toEqual({ x: 8, y: 2 });
    const u = open();
    place(u, 'p0', { x: 0, y: 2 });
    place(u, 'p1', { x: 3, y: 2 });
    cast(u, { kind: 'wizard', playerId: 'p1' }, 4);
    expect(P(u, 'p1').pos).toEqual({ x: 0, y: 2 });
    const w = open();
    place(w, 'p0', { x: 4, y: 0 });
    place(w, 'p1', { x: 4, y: 4 });
    cast(w, { kind: 'wizard', playerId: 'p1' }, 0);
    expect(P(w, 'p1').pos).toEqual({ x: 4, y: 3 }); // no energy: one square
  });

  it('is offered only for what is in line with you and in view, never yourself', () => {
    const s = open();
    place(s, 'p0', { x: 0, y: 2 });
    place(s, 'p1', { x: 5, y: 4 });
    item(s, 'it1', 6, 2);
    item(s, 'it2', 6, 3);
    s.objects.push({ id: 'rb', kind: 'rosebush', pos: { x: 8, y: 2 }, cracks: 0 });
    const c = give(s, 'p0', 'grimoire-drag');
    const targets = () => variants(s, c).map((v) => JSON.stringify(v.target));
    expect(targets()).toContain(JSON.stringify({ kind: 'object', objectId: 'it1' }));
    expect(targets()).not.toContain(JSON.stringify({ kind: 'object', objectId: 'it2' }));
    expect(targets().some((t) => t.includes('"wizard"'))).toBe(false);
    place(s, 'p1', { x: 4, y: 2 });
    expect(targets()).toContain(JSON.stringify({ kind: 'wizard', playerId: 'p1' }));
    expect(targets().some((t) => t.includes('"p0"'))).toBe(false);
    s.board.edges[edgeKeyOf({ x: 3, y: 2 }, 'E')].kind = 'wall';
    expect(targets()).not.toContain(JSON.stringify({ kind: 'wizard', playerId: 'p1' }));
  });

  it('pulls a lying item one square a point of energy until it reaches you, over open floor only', () => {
    const s = open();
    place(s, 'p0', { x: 0, y: 2 });
    item(s, 'it1', 9, 2);
    cast(s, { kind: 'object', objectId: 'it1' }, 4);
    expect(at(s, 'it1')).toEqual({ x: 5, y: 2 });
    expect(events(s, 'move').at(-1)).toMatchObject({ playerId: 'p0', data: { to: { x: 5, y: 2 } }, msg: { key: 'grimoire.drag.pulled' } });
    const t = open();
    place(t, 'p0', { x: 0, y: 2 });
    item(t, 'it1', 9, 2);
    t.board.edges[edgeKeyOf({ x: 7, y: 2 }, 'W')].kind = 'wall';
    resolve(t, { kind: 'object', objectId: 'it1' }, 4);
    expect(at(t, 'it1')).toEqual({ x: 7, y: 2 });
    const u = open();
    place(u, 'p0', { x: 0, y: 2 });
    item(u, 'it1', 9, 2);
    const door = u.board.edges[edgeKeyOf({ x: 7, y: 2 }, 'W')];
    door.kind = 'door';
    resolve(u, { kind: 'object', objectId: 'it1' }, 4);
    expect(at(u, 'it1')).toEqual({ x: 7, y: 2 });
    door.heldBy = 'p1';
    resolve(u, { kind: 'object', objectId: 'it1' }, 4);
    expect(at(u, 'it1').x).toBeLessThan(7);
    const w = open();
    place(w, 'p0', { x: 0, y: 2 });
    item(w, 'it1', 9, 2);
    w.objects.push({ id: 'sb', kind: 'stone-block', pos: { x: 7, y: 2 }, cracks: 0 });
    resolve(w, { kind: 'object', objectId: 'it1' }, 4);
    expect(at(w, 'it1')).toEqual({ x: 8, y: 2 });
  });

  it('a treasure is pulled onto you and stays there; a carried one is not pulled', () => {
    const s = open();
    place(s, 'p0', { x: 0, y: 2 });
    const tr = s.treasures.find((x) => x.ownerId === 'p1')!;
    tr.pos = { x: 3, y: 2 };
    tr.carriedBy = null;
    cast(s, { kind: 'treasure', treasureId: tr.id }, 4);
    expect(tr.pos).toEqual({ x: 0, y: 2 });
    resolve(s, { kind: 'treasure', treasureId: tr.id }, 4);
    expect(tr.pos).toEqual({ x: 0, y: 2 });
    tr.carriedBy = 'p1';
    tr.pos = { x: 4, y: 2 };
    resolve(s, { kind: 'treasure', treasureId: tr.id }, 4);
    expect(tr.pos).toEqual({ x: 4, y: 2 });
  });
});

describe('Wall of Water', () => {
  const water = (s: ReturnType<typeof setup>) => {
    const c = give(s, 'p0', 'grimoire-wall-of-water');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
  };

  it('washes everyone within 2 squares in view 2 squares straight away, along the longer offset, and not those farther or unseen', () => {
    const s = open();
    place(s, 'p0', { x: 4, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    water(s);
    expect(P(s, 'p1').pos).toEqual({ x: 7, y: 2 });
    expect(P(s, 'p0').pos).toEqual({ x: 4, y: 2 });
    expect(events(s, 'wave')[0]).toMatchObject({ playerId: 'p0', msg: { key: 'grimoire.wave.log', params: { name: 'P0' } } });
    for (const [at, to] of [
      [
        { x: 3, y: 2 },
        { x: 1, y: 2 },
      ],
      [
        { x: 4, y: 3 },
        { x: 4, y: 4 }, // stopped by the outer wall after one square
      ],
      [
        { x: 4, y: 1 },
        { x: 4, y: 0 },
      ],
    ] as const) {
      const t = open();
      place(t, 'p0', { x: 4, y: 2 });
      place(t, 'p1', at);
      water(t);
      expect(P(t, 'p1').pos).toEqual(to);
    }
    const far = open();
    place(far, 'p0', { x: 0, y: 2 });
    place(far, 'p1', { x: 3, y: 2 });
    water(far);
    expect(P(far, 'p1').pos).toEqual({ x: 3, y: 2 });
    const wall = open();
    place(wall, 'p0', { x: 0, y: 2 });
    place(wall, 'p1', { x: 2, y: 2 });
    wall.board.edges[edgeKeyOf({ x: 1, y: 2 }, 'E')].kind = 'wall';
    water(wall);
    expect(P(wall, 'p1').pos).toEqual({ x: 2, y: 2 });
  });

  it('a diagonal neighbour goes sideways on a tie; squares it cannot move cost 1 damage each, logged with the number', () => {
    const s = open();
    place(s, 'p0', { x: 4, y: 2 });
    place(s, 'p1', { x: 5, y: 3 });
    water(s);
    expect(P(s, 'p1').pos).toEqual({ x: 7, y: 3 });
    const t = open();
    place(t, 'p0', { x: 4, y: 2 });
    place(t, 'p1', { x: 5, y: 2 });
    t.board.edges[edgeKeyOf({ x: 5, y: 2 }, 'E')].kind = 'wall';
    water(t);
    expect(P(t, 'p1').pos).toEqual({ x: 5, y: 2 });
    expect(P(t, 'p1').life).toBe(13);
    expect(events(t, 'wave')[1]).toMatchObject({ playerId: 'p1', msg: { key: 'grimoire.wave.crush', params: { name: 'P1', n: 2 } } });
    const u = open();
    place(u, 'p0', { x: 4, y: 2 });
    place(u, 'p1', { x: 5, y: 2 });
    u.board.edges[edgeKeyOf({ x: 6, y: 2 }, 'E')].kind = 'wall';
    water(u);
    expect(P(u, 'p1').pos).toEqual({ x: 6, y: 2 });
    expect(P(u, 'p1').life).toBe(14);
    expect(events(u, 'wave')[1].msg).toMatchObject({ params: { n: 1 } });
  });

  it('does not wash the dead or the caster', () => {
    const s = open();
    place(s, 'p0', { x: 4, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    P(s, 'p1').alive = false;
    water(s);
    expect(P(s, 'p1').pos).toEqual({ x: 5, y: 2 });
    expect(P(s, 'p0').pos).toEqual({ x: 4, y: 2 });
  });
});

describe('Remove Lock', () => {
  const doorAt = (s: ReturnType<typeof setup>) => {
    const k = edgeKeyOf(P(s, 'p0').pos, 'E');
    s.board.edges[k].kind = 'door';
    return s.board.edges[k];
  };

  it('is offered for each closed door on your square, not for sealed, unlocked, destroyed or far ones', () => {
    const s = open();
    place(s, 'p0', { x: 4, y: 2 });
    const c = give(s, 'p0', 'grimoire-remove-lock');
    expect(variants(s, c)).toEqual([]);
    const d = doorAt(s);
    expect(variants(s, c).map((v) => v.target)).toEqual([{ kind: 'edge', key: d.key }]);
    expect((variants(s, c)[0].label as { key: string }).key).toBe('grimoire.removeLock.variant');
    d.sealed = true;
    expect(variants(s, c)).toEqual([]);
    d.sealed = false;
    d.unlocked = true;
    expect(variants(s, c)).toEqual([]);
    d.unlocked = false;
    d.destroyed = true;
    expect(variants(s, c)).toEqual([]);
    d.destroyed = false;
    s.board.edges[edgeKeyOf({ x: 6, y: 2 }, 'E')].kind = 'door';
    expect(variants(s, c)).toHaveLength(1);
  });

  it('unlocks the door for everyone and logs it; a sealed door stays shut', () => {
    const s = open();
    place(s, 'p0', { x: 4, y: 2 });
    const d = doorAt(s);
    const c = give(s, 'p0', 'grimoire-remove-lock');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'edge', key: d.key } });
    pass(s);
    expect(d.unlocked).toBe(true);
    expect(events(s, 'door').at(-1)).toMatchObject({ playerId: 'p0', data: { key: d.key, action: 'unlock' }, msg: { key: 'grimoire.removeLock.log', params: { name: 'P0' } } });
    const t = open();
    place(t, 'p0', { x: 4, y: 2 });
    const e = doorAt(t);
    e.sealed = true;
    IMPLS['remove-lock'].resolve!(t, { id: 'f', kind: 'card', cardId: '', defId: 'grimoire-remove-lock', casterId: 'p0', target: { kind: 'edge', key: e.key }, params: {} } as unknown as Frame);
    expect(e.unlocked).toBeFalsy();
    IMPLS['remove-lock'].resolve!(t, { id: 'f', kind: 'card', cardId: '', defId: 'grimoire-remove-lock', casterId: 'p0', target: { kind: 'edge', key: 'h:99,99' }, params: {} } as unknown as Frame);
    IMPLS['remove-lock'].resolve!(t, { id: 'f', kind: 'card', cardId: '', defId: 'grimoire-remove-lock', casterId: 'p0', target: { kind: 'none' }, params: {} } as unknown as Frame);
  });
});

describe('Shrink', () => {
  it('slows you by 1, makes you drop and not carry a treasure, and says so; only once and not while transformed', () => {
    const s = open();
    place(s, 'p0', { x: 4, y: 2 });
    const tr = s.treasures.find((t) => t.ownerId === 'p1')!;
    tr.carriedBy = 'p0';
    tr.pos = null;
    P(s, 'p0').treasure = tr.id;
    const base = s.turn.baseSpeed;
    const mv = s.turn.movement;
    const c = give(s, 'p0', 'grimoire-shrink');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(s.turn.baseSpeed).toBe(base - 1);
    expect(s.turn.movement).toBe(mv - 1);
    expect(P(s, 'p0').treasure).toBeNull();
    expect(tr).toMatchObject({ carriedBy: null, pos: { x: 4, y: 2 } });
    expect(events(s, 'shrink')[0]).toMatchObject({ playerId: 'p0', msg: { key: 'grimoire.shrink.log', params: { name: 'P0' } } });
    const c2 = give(s, 'p0', 'grimoire-shrink');
    expect(variants(s, c2).length).toBeGreaterThan(0);
    IMPLS.shrink.resolve!(s, {
      id: 'f',
      kind: 'card',
      cardId: c2,
      defId: 'grimoire-shrink',
      casterId: 'p0',
      target: { kind: 'wizard', playerId: 'p0' },
      params: {},
      energy: 0,
      energyCardIds: [],
      modifierCardIds: [],
      origin: { x: 0, y: 0 },
      status: 'resolve',
      queue: [],
      isSpell: true,
      isAttack: false,
      canceled: false,
      reduce: {},
      durationReduction: 0,
      mods: {},
    } as unknown as Frame);
    expect(s.effects.filter((e) => e.data?.status === 'shrink' || e.defId === 'grimoire-shrink')).toHaveLength(1);
    P(s, 'p0').transformation = 'x';
    expect(variants(s, c2)).toEqual([]);
  });

  it('a Transformation ends it, and the speed comes back', () => {
    const s = open();
    const c = give(s, 'p0', 'grimoire-shrink');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(s.turn.baseSpeed).toBe(2);
    const t = give(s, 'p0', 'mutation-big-man-form');
    act(s, 'p0', { type: 'cast', cardId: t, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(s.effects.some((e) => e.defId === 'grimoire-shrink')).toBe(false);
    expect(events(s, 'end').some((e) => (e.data as { reason?: string }).reason === 'replaced')).toBe(true);
  });
});
