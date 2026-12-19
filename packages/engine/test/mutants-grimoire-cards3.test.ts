// Third round of tests for surviving mutants of cards/grimoire.ts (wiz-war-czh.19.3,
// docs/architecture/change-safety.md#mutation-testing): Swap Sectors' edge bookkeeping, Trade Lairs, Renew Portals,
// Drag, Shadowstone, Power Run and the Reflection and Heal guards. Log events are checked by key and params.
import { describe, expect, it, vi } from 'vitest';
import grimoire from '../../../data/cards/expansions/grimoire.json';
import { CARD_DEFS, castVariants, newGame } from '../src/index.js';
import { edgeKeyOf, edgeSquares } from '../src/board.js';
import { counterOptions } from '../src/engine.js';
import { inSector } from '../src/cards/neutral.js';
import { swapSectors, tradeLairs } from '../src/cards/grimoire.js';
import { CREATURE_RULES, SQUARES_MOVED } from '../src/hooks.js';
import { IMPLS } from '../src/registry.js';
import { damageWizard } from '../src/rules.js';
import type { Frame, GameState } from '../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

for (const c of grimoire) CARD_DEFS[c.id] ??= c as unknown as (typeof CARD_DEFS)[string];

const four = (): GameState => newGame({ seed: 3, side: 'A', expansions: ['classic-grimoire'], players: [0, 1, 2, 3].map((i) => ({ id: `p${i}`, name: `P${i}` })) });
const open = (): GameState => {
  const s = setup();
  s.config.expansions = ['classic-grimoire', 'bestial-forces'];
  clearWalls(s);
  s.board.closedSeams = ['we', 'ns'];
  return s;
};
const events = (s: GameState, type: string) => s.log.filter((e) => e.type === type);
const variants = (s: GameState, pid: string, cardId: string) => castVariants(s, pid, { cardId, energyCardIds: [] } as never);
const mk = (s: GameState, defId: string, target: unknown, params: Record<string, unknown> = {}, over: Partial<Frame> = {}): Frame =>
  ({
    id: 'fz',
    kind: 'card',
    cardId: give(s, 'p0', defId),
    defId,
    casterId: 'p0',
    target,
    params,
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
const carry = (s: GameState, pid: string, defId: string) => {
  const c = give(s, pid, defId);
  P(s, pid).hand = P(s, pid).hand.filter((x) => x !== c);
  P(s, pid).items.push(c);
  return c;
};

describe('swapSectors bookkeeping on a four-sector board', () => {
  it("moves every interior edge of both sectors to the matching key, keeps its data, and leaves the other sectors' edges where they are", () => {
    const s = four();
    const [a, b, c] = [0, 3, 1].map((i) => ({ ...s.board.sectors[i].origin }));
    const interior = (o: { x: number; y: number }) => Object.values(s.board.edges).filter((e) => edgeSquares(e.key).every((q) => inSector(q, o)));
    // mark every interior edge with a number the swap must carry along
    let n = 1;
    const marks = new Map<string, number>();
    for (const o of [a, b, c]) for (const e of interior(o)) marks.set(e.key, (e.cracks = n++));
    const at = (o: { x: number; y: number }) => interior(o).length;
    const counts = { a: at(a), b: at(b) };
    swapSectors(s, 0, 3);
    expect(at(a)).toBe(counts.a);
    expect(at(b)).toBe(counts.b);
    for (const [key, mark] of marks) {
      const [sq] = edgeSquares(key);
      const inA = inSector(sq, a);
      const inB = inSector(sq, b);
      const shifted = (p: { x: number; y: number }) => (inA ? { x: p.x - a.x + b.x, y: p.y - a.y + b.y } : inB ? { x: p.x - b.x + a.x, y: p.y - b.y + a.y } : p);
      const [x, y] = [key.slice(2).split(',').map(Number)[0], key.slice(2).split(',').map(Number)[1]];
      const to = shifted({ x, y });
      const nk = `${key[0]}:${to.x},${to.y}`;
      expect(s.board.edges[nk], `${key} -> ${nk}`).toBeDefined();
      expect(s.board.edges[nk].key).toBe(nk);
      expect(s.board.edges[nk].cracks, `${key} -> ${nk}`).toBe(mark);
    }
    for (const [k, e] of Object.entries(s.board.edges)) expect(e.key).toBe(k);
  });

  it('moves a wizard, an object, a treasure and a home in each swapped sector, and none outside them; sector numbers follow the squares', () => {
    const s = four();
    const [a, b, c] = [0, 3, 1].map((i) => ({ ...s.board.sectors[i].origin }));
    place(s, 'p0', { x: a.x + 1, y: a.y + 2 });
    place(s, 'p1', { x: b.x + 3, y: b.y + 1 });
    place(s, 'p2', { x: c.x + 2, y: c.y + 2 });
    s.objects.push(
      { id: 'oa', kind: 'item', pos: { x: a.x + 4, y: a.y }, cracks: 0 },
      { id: 'ob', kind: 'item', pos: { x: b.x, y: b.y + 4 }, cracks: 0 },
      { id: 'oc', kind: 'item', pos: { x: c.x + 1, y: c.y + 1 }, cracks: 0 },
    );
    s.treasures.push({ id: 'tc', ownerId: 'p2', pos: { x: c.x + 3, y: c.y + 3 }, carriedBy: null }, { id: 'ta', ownerId: 'p0', pos: { x: a.x + 2, y: a.y + 3 }, carriedBy: null });
    const homeC = Object.entries(s.board.homes).filter(([, h]) => inSector(h, c));
    const homeA = Object.entries(s.board.homes).filter(([, h]) => inSector(h, a));
    swapSectors(s, 0, 3);
    expect(P(s, 'p0').pos).toEqual({ x: b.x + 1, y: b.y + 2 });
    expect(P(s, 'p1').pos).toEqual({ x: a.x + 3, y: a.y + 1 });
    expect(P(s, 'p2').pos).toEqual({ x: c.x + 2, y: c.y + 2 });
    expect(s.objects.find((o) => o.id === 'oa')!.pos).toEqual({ x: b.x + 4, y: b.y });
    expect(s.objects.find((o) => o.id === 'ob')!.pos).toEqual({ x: a.x, y: a.y + 4 });
    expect(s.objects.find((o) => o.id === 'oc')!.pos).toEqual({ x: c.x + 1, y: c.y + 1 });
    expect(s.treasures.find((t) => t.id === 'tc')!.pos).toEqual({ x: c.x + 3, y: c.y + 3 });
    expect(s.treasures.find((t) => t.id === 'ta')!.pos).toEqual({ x: b.x + 2, y: b.y + 3 });
    for (const [pid, h] of homeC) expect(s.board.homes[pid]).toEqual(h);
    for (const [pid, h] of homeA) expect(s.board.homes[pid]).toEqual({ x: h.x - a.x + b.x, y: h.y - a.y + b.y });
    for (const [k, sq] of Object.entries(s.board.squares)) {
      const [x, y] = k.split(',').map(Number);
      expect(sq.sector).toBe(s.board.sectors.findIndex((pl) => inSector({ x, y }, pl.origin)));
    }
  });

  it('tells the expansion code only when someone listens', () => {
    const s = four();
    const seen = vi.fn();
    SQUARES_MOVED.push(seen);
    try {
      swapSectors(s, 0, 3);
    } finally {
      SQUARES_MOVED.length = 0;
    }
    expect(seen).toHaveBeenCalledTimes(1);
    swapSectors(s, 0, 3);
  });

  it('resets the borders: a destroyed wall on the edge of a swapped sector is rebuilt and its cracks cleared', () => {
    const s = four();
    const a = s.board.sectors[0].origin;
    const key = edgeKeyOf({ x: a.x + 5, y: a.y + 1 }, 'W');
    Object.assign(s.board.edges[key], { kind: 'open', destroyed: true, cracks: 3, maxCracks: 5 });
    swapSectors(s, 0, 3);
    expect(s.board.edges[key]).toMatchObject({ kind: 'wall', destroyed: false, cracks: 0 });
  });
});

describe('Trade Lairs in a crowd', () => {
  it("only the two traders' doors change hands; a third player's stay; the trade can win the game", () => {
    const s = four();
    const before = Object.values(s.board.edges)
      .filter((e) => e.homeOf)
      .map((e) => [e.key, e.homeOf]);
    tradeLairs(s, 'p0', 'p1');
    for (const [k, owner] of before) expect(s.board.edges[k as string].homeOf).toBe(owner === 'p0' ? 'p1' : owner === 'p1' ? 'p0' : owner);
    // the trade checks for a win: a wizard already at the victory points who has not been checked yet wins now
    const t = open();
    t.victoryPoints = 2;
    P(t, 'p0').killVP = 2;
    tradeLairs(t, 'p0', 'p1');
    expect(t.winner).toBe('p0');
  });

  it('is offered for a foe whose lair or yours you can see; hidden from both, none; nothing without a home', () => {
    const s = open();
    const c = give(s, 'p0', 'grimoire-trade-lairs');
    const mine = s.board.homes.p0;
    const theirs = s.board.homes.p1;
    place(s, 'p0', { x: 9, y: 4 });
    s.board.closedSeams = ['we', 'ns'];
    for (const e of Object.values(s.board.edges)) if (!e.outer) e.kind = 'wall';
    place(s, 'p0', { ...mine });
    expect(variants(s, 'p0', c)).toHaveLength(1); // your own lair is in view (the square you stand on)
    place(s, 'p0', { x: theirs.x === 0 ? 9 : 0, y: theirs.y === 0 ? 4 : 0 });
    const hidden = variants(s, 'p0', c);
    expect(hidden.length).toBe(0);
    delete s.board.homes.p0;
    place(s, 'p0', { ...theirs });
    expect(variants(s, 'p0', c)).toEqual([]);
  });

  it('resolves for a living foe and caster only, and for a wizard target only', () => {
    const s = open();
    const h = { ...s.board.homes.p0 };
    P(s, 'p1').alive = false;
    IMPLS['trade-lairs'].resolve!(s, mk(s, 'grimoire-trade-lairs', { kind: 'wizard', playerId: 'p1' }));
    IMPLS['trade-lairs'].resolve!(s, mk(s, 'grimoire-trade-lairs', { kind: 'none' }));
    expect(s.board.homes.p0).toEqual(h);
    P(s, 'p1').alive = true;
    P(s, 'p0').alive = false;
    IMPLS['trade-lairs'].resolve!(s, mk(s, 'grimoire-trade-lairs', { kind: 'wizard', playerId: 'p1' }));
    expect(s.board.homes.p0).toEqual(h);
  });
});

describe('Abolish and Renew Portals details', () => {
  const abolish = (s: GameState, seam: string) => {
    const a = give(s, 'p0', 'grimoire-abolish-portals');
    act(s, 'p0', { type: 'cast', cardId: a, target: { kind: 'none' }, params: { seam } });
    pass(s);
  };

  it("Renew Portals is offered only while an Abolish Portals is in play, not for another spell's effect", () => {
    const s = open();
    s.board.closedSeams = undefined;
    const r = give(s, 'p0', 'grimoire-renew-portals');
    s.cards.zz = { id: 'zz', defId: 'elemental-fireball' };
    s.effects.push({ id: 'zz', cardId: 'zz', defId: 'elemental-fireball', casterId: 'p1', target: { kind: 'none' }, energy: 0, tokens: null, maintained: false, data: {} });
    expect(variants(s, 'p0', r)).toEqual([]);
    abolish(s, 'we');
    const vs = variants(s, 'p0', r);
    expect(vs).toHaveLength(1);
    expect((vs[0].label as { key: string }).key).toBe('grimoire.renew.variant');
  });

  it("as a counter it answers only another wizard's uncancelled Abolish Portals card", () => {
    const s = open();
    s.board.closedSeams = undefined;
    const r = give(s, 'p1', 'grimoire-renew-portals');
    const a = give(s, 'p0', 'grimoire-abolish-portals');
    act(s, 'p0', { type: 'cast', cardId: a, target: { kind: 'none' }, params: { seam: 'we' } });
    const f = s.stack[0];
    const offered = () => counterOptions(s, 'p1', f).some((o) => o.cardId === r);
    expect(offered()).toBe(true);
    f.canceled = true;
    expect(offered()).toBe(false);
    f.canceled = false;
    f.kind = 'use';
    expect(offered()).toBe(false);
    f.kind = 'card';
    const opt = counterOptions(s, 'p1', f).find((o) => o.cardId === r)!;
    expect(opt.variants).toHaveLength(1);
    expect(opt.variants[0].target).toEqual({ kind: 'spell', frameId: f.id });
    expect((opt.variants[0].label as { key: string }).key).toBe('grimoire.renew.counter');
    act(s, 'p1', { type: 'respond', cardId: r, target: opt.variants[0].target });
    expect(events(s, 'cancel').find((e) => (e.msg as { key: string }).key === 'grimoire.renew.countered')).toMatchObject({ playerId: 'p1' });
    expect(f.canceled).toBe(true);
  });

  it('an uncountered Renew ends every Abolish (and nothing else) and logs it; a missing target frame does nothing', () => {
    const s = open();
    s.board.closedSeams = undefined;
    abolish(s, 'we');
    abolish(s, 'ns');
    s.cards.zz = { id: 'zz', defId: 'elemental-fireball' };
    s.effects.push({ id: 'zz', cardId: 'zz', defId: 'elemental-fireball', casterId: 'p1', target: { kind: 'none' }, energy: 0, tokens: null, maintained: false, data: {} });
    IMPLS['renew-portals'].resolve!(s, mk(s, 'grimoire-renew-portals', { kind: 'spell', frameId: 'gone' }));
    expect(events(s, 'global').filter((e) => (e.msg as { key: string }).key === 'grimoire.renew.log')).toEqual([]);
    expect(s.effects.filter((e) => e.data?.seam)).toHaveLength(2);
    IMPLS['renew-portals'].resolve!(s, mk(s, 'grimoire-renew-portals', { kind: 'none' }));
    expect(s.effects.map((e) => e.id)).toEqual(['zz']);
    expect(events(s, 'global').at(-1)).toMatchObject({ playerId: 'p0', msg: { key: 'grimoire.renew.log' } });
    expect(s.board.closedSeams).toBeUndefined();
  });

  it('an Abolish that ends without a seam leaves the closed seams alone; the variants name each seam', () => {
    const s = open();
    s.board.closedSeams = ['we'];
    IMPLS['abolish-portals'].onEnd!(s, 'x', { data: {} } as never);
    IMPLS['abolish-portals'].onEnd!(s, 'x', undefined);
    expect(s.board.closedSeams).toEqual(['we']);
    s.board.closedSeams = undefined;
    IMPLS['abolish-portals'].onEnd!(s, 'x', { data: { seam: 'we' } } as never);
    expect(s.board.closedSeams).toBeUndefined();
    const c = give(s, 'p0', 'grimoire-abolish-portals');
    const vs = variants(s, 'p0', c);
    expect(vs.map((v) => (v.label as { params: { seam: { key: string } } }).params.seam.key)).toEqual(['grimoire.seam.we', 'grimoire.seam.ns']);
    expect((vs[0].label as { key: string }).key).toBe('grimoire.abolish.variant');
    abolish(s, 'we');
    expect(events(s, 'global').at(-1)).toMatchObject({ playerId: 'p0', data: { seam: 'we' }, msg: { key: 'grimoire.abolish.log', params: { seam: { key: 'grimoire.seam.we' } } } });
  });
});

describe('Drag in detail', () => {
  const frame = (s: GameState, target: unknown, energy: number) => mk(s, 'grimoire-drag', target, {}, { energy, isAttack: true });
  const drag = (s: GameState, target: unknown, energy: number) => IMPLS.drag.resolve!(s, frame(s, target, energy));
  const item = (s: GameState, id: string, x: number, y: number) => s.objects.push({ id, kind: 'item', pos: { x, y }, cracks: 0 });

  it('is an attack on a wizard or a creature, and not on an item or a treasure', () => {
    const s = open();
    expect(IMPLS.drag.isAttack!(mk(s, 'grimoire-drag', { kind: 'wizard', playerId: 'p1' }))).toBe(true);
    expect(IMPLS.drag.isAttack!(mk(s, 'grimoire-drag', { kind: 'creature', creatureId: 'k' }))).toBe(true);
    expect(IMPLS.drag.isAttack!(mk(s, 'grimoire-drag', { kind: 'object', objectId: 'o' }))).toBe(false);
    expect(IMPLS.drag.isAttack!(mk(s, 'grimoire-drag', { kind: 'treasure', treasureId: 't' }))).toBe(false);
  });

  it('pulls a creature in line toward you by its energy through the creature rules, and stops when it is on you or cannot move', () => {
    const s = open();
    place(s, 'p0', { x: 0, y: 2 });
    const push = vi.fn(() => true);
    const pos = { x: 6, y: 2 };
    const prev = [CREATURE_RULES.pos, CREATURE_RULES.push];
    CREATURE_RULES.pos = () => ({ ...pos });
    CREATURE_RULES.push = (...a) => {
      push(...(a as []));
      pos.x -= 1;
      return true;
    };
    try {
      drag(s, { kind: 'creature', creatureId: 'k1' }, 3);
      expect(push).toHaveBeenCalledTimes(3);
      expect(push).toHaveBeenCalledWith(s, 'k1', 'W', { noDoors: true });
      push.mockClear();
      pos.x = 2;
      drag(s, { kind: 'creature', creatureId: 'k1' }, 5);
      expect(push).toHaveBeenCalledTimes(2);
      push.mockClear();
      pos.x = 6;
      pos.y = 3; // not in line
      drag(s, { kind: 'creature', creatureId: 'k1' }, 3);
      expect(push).not.toHaveBeenCalled();
      pos.y = 2;
      CREATURE_RULES.push = () => (push(), false);
      drag(s, { kind: 'creature', creatureId: 'k1' }, 3);
      expect(push).toHaveBeenCalledTimes(1);
      CREATURE_RULES.pos = () => null;
      push.mockClear();
      drag(s, { kind: 'creature', creatureId: 'k1' }, 3);
      expect(push).not.toHaveBeenCalled();
    } finally {
      [CREATURE_RULES.pos, CREATURE_RULES.push] = prev as never;
    }
  });

  it('a wizard out of line, or one who dodges, is not moved; the pull stops at the caster', () => {
    const s = open();
    place(s, 'p0', { x: 0, y: 2 });
    place(s, 'p1', { x: 5, y: 3 });
    drag(s, { kind: 'wizard', playerId: 'p1' }, 4);
    expect(P(s, 'p1').pos).toEqual({ x: 5, y: 3 });
    expect(events(s, 'move')).toEqual([]);
    place(s, 'p1', { x: 3, y: 2 });
    drag(s, { kind: 'wizard', playerId: 'p1' }, 5);
    expect(P(s, 'p1').pos).toEqual({ x: 0, y: 2 });
    expect(events(s, 'move').at(-1)).toMatchObject({ playerId: 'p1', msg: { key: 'grimoire.drag.log' } });
    const t = open();
    place(t, 'p0', { x: 0, y: 2 });
    place(t, 'p1', { x: 4, y: 2 });
    const f = frame(t, { kind: 'wizard', playerId: 'p1' }, 4);
    f.mods.evaded = ['p1'];
    IMPLS.drag.resolve!(t, f);
    expect(P(t, 'p1').pos).toEqual({ x: 4, y: 2 });
  });

  it('a wizard who dies on the way stops the pull; a door is not opened', () => {
    const s = open();
    place(s, 'p0', { x: 0, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    s.board.edges[edgeKeyOf({ x: 3, y: 2 }, 'E')].kind = 'wall';
    drag(s, { kind: 'wizard', playerId: 'p1' }, 4);
    expect(P(s, 'p1').pos).toEqual({ x: 4, y: 2 });
    const t = open();
    place(t, 'p0', { x: 0, y: 2 });
    place(t, 'p1', { x: 5, y: 2 });
    t.board.edges[edgeKeyOf({ x: 3, y: 2 }, 'E')].kind = 'door';
    t.board.edges[edgeKeyOf({ x: 3, y: 2 }, 'E')].homeOf = 'p1';
    drag(t, { kind: 'wizard', playerId: 'p1' }, 4);
    expect(P(t, 'p1').pos).toEqual({ x: 4, y: 2 });
  });

  it('an item or treasure that is gone, carried or out of line stays; one pulled to you stays put the next time; a treasure home wins', () => {
    const s = open();
    place(s, 'p0', { x: 0, y: 2 });
    drag(s, { kind: 'object', objectId: 'nope' }, 3);
    drag(s, { kind: 'treasure', treasureId: 'nope' }, 3);
    item(s, 'it', 5, 3);
    drag(s, { kind: 'object', objectId: 'it' }, 3);
    expect(s.objects.find((o) => o.id === 'it')!.pos).toEqual({ x: 5, y: 3 });
    expect(events(s, 'move')).toEqual([]);
    const tr = s.treasures.find((x) => x.ownerId === 'p1')!;
    tr.carriedBy = 'p1';
    tr.pos = { x: 4, y: 2 };
    drag(s, { kind: 'treasure', treasureId: tr.id }, 3);
    expect(tr.pos).toEqual({ x: 4, y: 2 });
    tr.carriedBy = null;
    s.objects.find((o) => o.id === 'it')!.pos = { x: 0, y: 2 };
    drag(s, { kind: 'object', objectId: 'it' }, 3);
    expect(s.objects.find((o) => o.id === 'it')!.pos).toEqual({ x: 0, y: 2 });
    const w = open();
    const h = w.board.homes.p0;
    place(w, 'p0', h);
    const mine = w.treasures.filter((x) => x.ownerId === 'p1');
    mine[0].pos = { x: h.x, y: h.y + 1 };
    mine[1].pos = { ...h };
    mine[0].carriedBy = null;
    drag(w, { kind: 'treasure', treasureId: mine[0].id }, 3);
    expect(w.winner).toBe('p0');
    const v = open();
    place(v, 'p0', v.board.homes.p0);
    item(v, 'it', v.board.homes.p0.x, v.board.homes.p0.y + 2);
    drag(v, { kind: 'object', objectId: 'it' }, 3);
    expect(v.winner).toBeFalsy();
  });

  it("is offered for a creature in line and in view, and for a lying treasure with a colour label, but not under a Drake's guard", () => {
    const s = open();
    place(s, 'p0', { x: 0, y: 2 });
    place(s, 'p1', { x: 9, y: 4 });
    const tr = s.treasures.find((x) => x.ownerId === 'p1')!;
    tr.carriedBy = null;
    tr.pos = { x: 4, y: 2 };
    const c = give(s, 'p0', 'grimoire-drag');
    const targets = () => variants(s, 'p0', c).map((v) => JSON.stringify(v.target));
    expect(targets()).toContain(JSON.stringify({ kind: 'treasure', treasureId: tr.id }));
    const lab = variants(s, 'p0', c).find((v) => v.target.kind === 'treasure')!.label as { key: string; params: { colour: { key: string } } };
    expect(lab).toMatchObject({ key: 'grimoire.drag.treasure', params: { colour: { key: 'colour' } } });
    s.creatures = [{ id: 'dr', kind: 'drake', controller: 'p1', summoner: 'p1', pos: { x: 4, y: 2 }, life: 5, stun: 0, effectId: '' } as never];
    expect(targets()).not.toContain(JSON.stringify({ kind: 'treasure', treasureId: tr.id }));
    s.creatures = [{ id: 'k', kind: 'brute', controller: 'p1', summoner: 'p1', pos: { x: 6, y: 2 }, life: 5, stun: 0, effectId: '' } as never];
    expect(targets()).toContain(JSON.stringify({ kind: 'creature', creatureId: 'k' }));
    s.creatures = [{ id: 'k2', kind: 'brute', controller: 'p1', summoner: 'p1', pos: { x: 6, y: 3 }, life: 5, stun: 0, effectId: '' } as never];
    expect(targets()).not.toContain(JSON.stringify({ kind: 'creature', creatureId: 'k2' }));
    s.creatures = [{ id: 'k3', kind: 'brute', controller: 'p1', summoner: 'p1', pos: { x: 3, y: 2 }, life: 5, stun: 0, effectId: '' } as never];
    s.board.edges[edgeKeyOf({ x: 2, y: 2 }, 'E')].kind = 'wall';
    expect(targets()).not.toContain(JSON.stringify({ kind: 'creature', creatureId: 'k3' }));
  });
});

describe('Shadowstone', () => {
  it('heals its carrier by the physical damage they deal to someone else, and logs it by name and amount', () => {
    const s = open();
    carry(s, 'p0', 'grimoire-shadowstone');
    P(s, 'p0').life = 10;
    damageWizard(s, 'p1', 3, { magical: false, sourceId: 'p0', isAttack: true });
    expect(P(s, 'p0').life).toBe(13);
    expect(events(s, 'heal').at(-1)).toMatchObject({ playerId: 'p0', msg: { key: 'grimoire.shadowstone.heal', params: { name: 'P0', n: 3 } } });
    damageWizard(s, 'p1', 3, { magical: true, sourceId: 'p0', isAttack: true });
    damageWizard(s, 'p0', 2, { magical: false, sourceId: 'p0', isAttack: false });
    damageWizard(s, 'p1', 2, { magical: false, sourceId: null, isAttack: false });
    expect(P(s, 'p0').life).toBe(11);
    const t = open();
    P(t, 'p0').life = 10;
    damageWizard(t, 'p1', 3, { magical: false, sourceId: 'p0', isAttack: true });
    expect(P(t, 'p0').life).toBe(10);
    carry(t, 'p0', 'grimoire-shadowstone');
    P(t, 'p0').alive = false;
    damageWizard(t, 'p1', 3, { magical: false, sourceId: 'p0', isAttack: true });
    expect(P(t, 'p0').life).toBe(10);
  });
});

describe('Reflection and Heal guards', () => {
  const fb = (s: GameState) => {
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    give(s, 'p1', 'grimoire-reflection');
    give(s, 'p1', 'grimoire-heal');
    const c = give(s, 'p0', 'elemental-fireball');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p1' } });
    return s.stack[0];
  };
  const offered = (s: GameState, f: Frame, defId: string) => counterOptions(s, 'p1', f).some((o) => s.cards[o.cardId].defId === defId);

  it('Reflection is not offered against a punch or a non-attack card; Heal needs a spell from someone else', () => {
    const s = open();
    const f = fb(s);
    expect(offered(s, f, 'grimoire-reflection')).toBe(true);
    f.kind = 'punch';
    expect(offered(s, f, 'grimoire-reflection')).toBe(false);
    f.kind = 'card';
    f.isSpell = false;
    expect(offered(s, f, 'grimoire-heal')).toBe(false);
    f.isSpell = true;
    f.casterId = 'p1';
    expect(offered(s, f, 'grimoire-heal')).toBe(false);
    f.casterId = 'p0';
    expect(offered(s, f, 'grimoire-heal')).toBe(true);
    const label = counterOptions(s, 'p1', f).find((o) => s.cards[o.cardId].defId === 'grimoire-heal')!.variants[0].label as { key: string };
    expect(label.key).toBe('grimoire.heal.counter');
    const rl = counterOptions(s, 'p1', f).find((o) => s.cards[o.cardId].defId === 'grimoire-reflection')!.variants[0].label as { key: string };
    expect(rl.key).toBe('grimoire.reflection.counter');
  });

  it('Heal adds to what the spell heals, and a Shield reduction is spent against the heal first', () => {
    const s = open();
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    const h = give(s, 'p1', 'grimoire-heal');
    const c = give(s, 'p0', 'elemental-fireball');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p1' } });
    const f = s.stack[0];
    f.reduce.p1 = 2;
    P(s, 'p1').life = 10;
    act(s, 'p1', { type: 'respond', cardId: h, target: { kind: 'spell', frameId: f.id } });
    pass(s);
    expect(f.mods.healFor).toEqual(['p1']);
    expect(P(s, 'p1').life).toBe(13);
    expect(events(s, 'heal').at(-1)!.msg).toMatchObject({ key: 'grimoire.heal.healed', params: { n: 3 } });
  });
});

describe('Power Run in detail', () => {
  const run = (s: GameState, n: unknown) => IMPLS['power-run'].resolve!(s, mk(s, 'grimoire-power-run', { kind: 'wizard', playerId: 'p0' }, { n }));

  it('trades min(n, 4, life - 1) life for movement; never the last point; nothing for a bad number or the dead', () => {
    const s = open();
    s.turn.phase = 'moveCast';
    const mv = s.turn.movement;
    run(s, 9);
    expect(P(s, 'p0').life).toBe(11);
    expect(s.turn.movement).toBe(mv + 4);
    P(s, 'p0').life = 3;
    run(s, 4);
    expect(P(s, 'p0').life).toBe(1);
    run(s, 1);
    expect(P(s, 'p0').life).toBe(1);
    P(s, 'p0').life = 15;
    run(s, 'x');
    run(s, 0);
    run(s, -2);
    expect(P(s, 'p0').life).toBe(15);
    P(s, 'p0').alive = false;
    run(s, 2);
    expect(P(s, 'p0').life).toBe(15);
  });

  it('adds movement only on your own turn and in the Move and Cast phase', () => {
    const s = open();
    s.turn.phase = 'discardDraw';
    const mv = s.turn.movement;
    run(s, 2);
    expect(s.turn.movement).toBe(mv);
    expect(P(s, 'p0').life).toBe(13);
    const t = open();
    t.turn.phase = 'moveCast';
    t.turn.active = 1;
    const m1 = t.turn.movement;
    run(t, 2);
    expect(t.turn.movement).toBe(m1);
    expect(events(t, 'powerRun').at(-1)).toMatchObject({ playerId: 'p0', msg: { key: 'grimoire.powerRun.log', params: { n: 2 } } });
  });
});

void clearWalls;
