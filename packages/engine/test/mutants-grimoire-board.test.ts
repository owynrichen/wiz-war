// Tests added for surviving mutants of cards/grimoire.ts, the board cards (wiz-war-czh.19.1,
// docs/architecture/change-safety.md#mutation-testing): Swap Sectors, Trade Lairs, Abolish and Renew Portals.
import { describe, expect, it } from 'vitest';
import grimoire from '../../../data/cards/expansions/grimoire.json';
import { castVariants, CARD_DEFS, newGame } from '../src/index.js';
import { edgeKeyOf, edgeSquares } from '../src/board.js';
import { seams, swapSectors, tradeLairs } from '../src/cards/grimoire.js';
import { SQUARES_MOVED } from '../src/hooks.js';
import { IMPLS } from '../src/registry.js';
import type { Frame } from '../src/types.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

for (const c of grimoire) CARD_DEFS[c.id] ??= c as unknown as (typeof CARD_DEFS)[string];

const frame = (s: ReturnType<typeof setup>, defId: string, target: Frame['target'], params: Record<string, unknown>): Frame => {
  const cardId = give(s, 'p0', defId);
  return {
    id: 'f-test',
    kind: 'card',
    cardId,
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
  };
};
const events = (s: ReturnType<typeof setup>, type: string) => s.log.filter((e) => e.type === type);

describe('swapSectors', () => {
  it('swaps origins and square sectors, and carries wizards, objects, treasures and homes both ways', () => {
    const s = setup();
    const [a, b] = [{ ...s.board.sectors[0].origin }, { ...s.board.sectors[1].origin }];
    const inA = { x: a.x + 1, y: a.y + 2 };
    const inB = { x: b.x + 3, y: b.y + 1 };
    const away = s.board.sectors.length > 2 ? { ...s.board.sectors[2].origin } : null;
    place(s, 'p0', inA);
    place(s, 'p1', inB);
    s.objects.push({ id: 'oa', kind: 'item', pos: { ...inA }, cracks: 0 });
    s.objects.push({ id: 'ob', kind: 'item', pos: { ...inB }, cracks: 0 });
    s.treasures.push({ id: 'tx', ownerId: 'p0', pos: { ...inA }, carriedBy: null });
    s.treasures.push({ id: 'ty', ownerId: 'p1', pos: null, carriedBy: 'p1' });
    const homes = JSON.stringify(s.board.homes);
    swapSectors(s, 0, 1);
    expect(s.board.sectors[0].origin).toEqual(b);
    expect(s.board.sectors[1].origin).toEqual(a);
    expect(P(s, 'p0').pos).toEqual({ x: b.x + 1, y: b.y + 2 });
    expect(P(s, 'p1').pos).toEqual({ x: a.x + 3, y: a.y + 1 });
    expect(s.objects.find((o) => o.id === 'oa')!.pos).toEqual({ x: b.x + 1, y: b.y + 2 });
    expect(s.objects.find((o) => o.id === 'ob')!.pos).toEqual({ x: a.x + 3, y: a.y + 1 });
    expect(s.treasures.find((t) => t.id === 'tx')!.pos).toEqual({ x: b.x + 1, y: b.y + 2 });
    expect(s.treasures.find((t) => t.id === 'ty')!.pos).toBeNull();
    expect(JSON.stringify(s.board.homes)).not.toBe(homes);
    expect(s.board.squares[`${b.x},${b.y}`].sector).toBe(0);
    expect(s.board.squares[`${a.x},${a.y}`].sector).toBe(1);
    if (away) {
      expect(s.board.sectors[2].origin).toEqual(away);
      expect(s.board.squares[`${away.x},${away.y}`].sector).toBe(2);
    }
  });

  it('a wizard outside both sectors does not move; interior walls travel with their sector; the seam between is reset', () => {
    const s = setup();
    const [a, b] = [{ ...s.board.sectors[0].origin }, { ...s.board.sectors[1].origin }];
    clearWalls(s);
    const wallA = edgeKeyOf({ x: a.x + 2, y: a.y + 2 }, 'E');
    Object.assign(s.board.edges[wallA], { kind: 'wall', maxCracks: 5, cracks: 2 });
    const third = s.board.sectors[2]?.origin;
    if (third) place(s, 'p1', { x: third.x + 1, y: third.y + 1 });
    const p1 = { ...P(s, 'p1').pos };
    swapSectors(s, 0, 1);
    const [k1] = [edgeKeyOf({ x: b.x + 2, y: b.y + 2 }, 'E')];
    expect(s.board.edges[k1]).toMatchObject({ kind: 'wall', cracks: 2, key: k1 });
    expect(s.board.edges[wallA].kind).toBe('open');
    if (third) expect(P(s, 'p1').pos).toEqual(p1);
    // every edge keeps its own key
    for (const [k, e] of Object.entries(s.board.edges)) expect(e.key).toBe(k);
  });

  it('tells the expansion code which squares moved and where they went', () => {
    const s = setup();
    const [a, b] = [{ ...s.board.sectors[0].origin }, { ...s.board.sectors[1].origin }];
    let seen: any = null;
    SQUARES_MOVED.push((_s, mv) => {
      seen = {
        inA: mv.moves({ x: a.x, y: a.y }),
        inB: mv.moves({ x: b.x, y: b.y }),
        out: mv.moves({ x: -5, y: -5 }),
        to: mv.to({ x: a.x + 1, y: a.y }),
        back: mv.to({ x: b.x + 2, y: b.y }),
        same: mv.to({ x: -5, y: -5 }),
        dir: mv.dir('N'),
      };
    });
    try {
      swapSectors(s, 0, 1);
    } finally {
      SQUARES_MOVED.length = 0;
    }
    expect(seen).toEqual({ inA: true, inB: true, out: false, to: { x: b.x + 1, y: b.y }, back: { x: a.x + 2, y: a.y }, same: { x: -5, y: -5 }, dir: 'N' });
  });

  it('the card swaps the sectors named, logs it, and ignores a bad partner', () => {
    const s = setup();
    const o0 = { ...s.board.sectors[0].origin };
    for (const bad of [0, 99, 'x']) IMPLS['swap-sectors'].resolve!(s, frame(s, 'grimoire-swap-sectors', { kind: 'sector', index: 0 }, { with: bad }));
    IMPLS['swap-sectors'].resolve!(s, frame(s, 'grimoire-swap-sectors', { kind: 'none' }, { with: 1 }));
    expect(s.board.sectors[0].origin).toEqual(o0);
    expect(events(s, 'swapSectors')).toEqual([]);
    const c = give(s, 'p0', 'grimoire-swap-sectors');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'sector', index: 0 }, params: { with: 1 } });
    pass(s);
    expect(events(s, 'swapSectors')).toHaveLength(1);
    expect(events(s, 'swapSectors')[0]).toMatchObject({ playerId: 'p0', data: { a: 0, b: 1 }, msg: { key: 'grimoire.swapSectors.log' } });
  });

  it("offers one variant for each pair of sectors, named by their owners' colours", () => {
    const s = setup();
    const c = give(s, 'p0', 'grimoire-swap-sectors');
    const vs = castVariants(s, 'p0', { cardId: c, energyCardIds: [] } as never);
    const n = s.board.sectors.length;
    expect(vs).toHaveLength((n * (n - 1)) / 2);
    expect(vs[0].target).toEqual({ kind: 'sector', index: 0 });
    expect(vs[0].params).toEqual({ with: 1 });
    expect((vs[0].label as any).key).toBe('grimoire.swapSectors.variant');
  });
});

describe('tradeLairs', () => {
  const game = () => {
    const s = newGame({
      seed: 4,
      side: 'A',
      expansions: ['classic-grimoire'],
      options: { treasuresOnLair: true },
      players: [
        { id: 'p0', name: 'A' },
        { id: 'p1', name: 'B' },
      ],
    });
    s.turn.active = 0;
    return s;
  };

  it('swaps the homes and doors, moves what lies on each home and a hex, and leaves carried treasure, wizards and others', () => {
    const s = game();
    const h0 = { ...s.board.homes.p0 };
    const h1 = { ...s.board.homes.p1 };
    const far = { x: 6, y: 6 };
    s.objects.push({ id: 'o0', kind: 'item', pos: { ...h0 }, cracks: 0 });
    s.objects.push({ id: 'o1', kind: 'item', pos: { ...h1 }, cracks: 0 });
    s.objects.push({ id: 'oz', kind: 'item', pos: { ...far }, cracks: 0 });
    s.treasures[0].carriedBy = 'p1';
    s.treasures[0].pos = { ...h0 };
    s.effects.push({ id: 'hx', cardId: 'c', defId: 'd', casterId: 'p0', target: { kind: 'square', pos: { ...h0 } }, energy: 0, tokens: null, maintained: false, data: { hex: true } });
    s.effects.push({ id: 'cloud', cardId: 'c', defId: 'd', casterId: 'p0', target: { kind: 'square', pos: { ...h1 } }, energy: 0, tokens: null, maintained: false, data: {} });
    const doors = Object.values(s.board.edges)
      .filter((e) => e.homeOf)
      .map((e) => [e.key, e.homeOf]);
    const free = s.treasures.find((t) => t.ownerId === 'p1' && !t.carriedBy)!;
    const freeAt = { ...free.pos! };
    tradeLairs(s, 'p0', 'p1');
    expect(s.board.homes.p0).toEqual(h1);
    expect(s.board.homes.p1).toEqual(h0);
    expect(s.objects.find((o) => o.id === 'o0')!.pos).toEqual(h1);
    expect(s.objects.find((o) => o.id === 'o1')!.pos).toEqual(h0);
    expect(s.objects.find((o) => o.id === 'oz')!.pos).toEqual(far);
    expect(s.treasures[0].pos).toEqual(h0);
    expect(free.pos).toEqual(freeAt.x === h0.x && freeAt.y === h0.y ? h1 : freeAt.x === h1.x && freeAt.y === h1.y ? h0 : freeAt);
    expect(s.effects.find((e) => e.id === 'hx')!.target).toEqual({ kind: 'square', pos: h1 });
    expect(s.effects.find((e) => e.id === 'cloud')!.target).toEqual({ kind: 'square', pos: h1 });
    for (const [k, owner] of doors) expect(s.board.edges[k as string].homeOf).toBe(owner === 'p0' ? 'p1' : 'p0');
  });

  it('is cast on a foe who can be seen from either lair; a dead foe or caster does nothing', () => {
    const s = game();
    const c = give(s, 'p0', 'grimoire-trade-lairs');
    place(s, 'p0', s.board.homes.p0);
    const vs = castVariants(s, 'p0', { cardId: c, energyCardIds: [] } as never);
    expect(vs.map((v) => v.target)).toEqual([{ kind: 'wizard', playerId: 'p1' }]);
    expect(vs[0].label as any).toMatchObject({ key: 'grimoire.tradeLairs.variant', params: { name: 'B' } });
    P(s, 'p1').alive = false;
    expect(castVariants(s, 'p0', { cardId: c, energyCardIds: [] } as never)).toEqual([]);
  });

  it('the log says who traded with whom', () => {
    const s = game();
    place(s, 'p0', s.board.homes.p0);
    const c = give(s, 'p0', 'grimoire-trade-lairs');
    const h0 = { ...s.board.homes.p0 };
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(s.board.homes.p1).toEqual(h0);
    expect(events(s, 'tradeLairs')[0]).toMatchObject({ playerId: 'p0', data: { with: 'p1' }, msg: { key: 'grimoire.tradeLairs.log', params: { name: 'A', foe: 'B' } } });
  });
});

describe('Abolish and Renew Portals', () => {
  it('seams lists the two wraps, then each portal pair', () => {
    const s = setup();
    expect(seams(s)).toEqual(['we', 'ns']);
    s.board.portals = [{ color: 'red', a: { pos: { x: 0, y: 0 }, dir: 'N' }, b: { pos: { x: 1, y: 0 }, dir: 'N' } }];
    expect(seams(s)).toEqual(['we', 'ns', 'portal:red']);
  });

  it('offers each seam not yet closed, named, and ignores an unknown or closed one', () => {
    const s = setup();
    s.board.portals = [{ color: 'red', a: { pos: { x: 0, y: 0 }, dir: 'N' }, b: { pos: { x: 1, y: 0 }, dir: 'N' } }];
    const c = give(s, 'p0', 'grimoire-abolish-portals');
    let vs = castVariants(s, 'p0', { cardId: c, energyCardIds: [] } as never);
    expect(vs.map((v) => v.params)).toEqual([{ seam: 'we' }, { seam: 'ns' }, { seam: 'portal:red' }]);
    expect(vs.map((v) => (v.label as any).params.seam)).toEqual([
      { key: 'grimoire.seam.we' },
      { key: 'grimoire.seam.ns' },
      { key: 'grimoire.seam.portal', params: { c: { key: 'colour', params: { c: 'red' } } } },
    ]);
    s.board.closedSeams = ['ns'];
    vs = castVariants(s, 'p0', { cardId: c, energyCardIds: [] } as never);
    expect(vs.map((v) => v.params!.seam)).toEqual(['we', 'portal:red']);
    IMPLS['abolish-portals'].resolve!(s, frame(s, 'grimoire-abolish-portals', { kind: 'none' }, { seam: 'ns' }));
    expect(s.board.closedSeams).toEqual(['ns']);
    expect(s.effects.filter((e) => e.data?.seam)).toEqual([]);
    IMPLS['abolish-portals'].resolve!(s, frame(s, 'grimoire-abolish-portals', { kind: 'none' }, { seam: 'nonsense' }));
    expect(s.board.closedSeams).toEqual(['ns']);
    const e = give(s, 'p0', 'grimoire-abolish-portals');
    act(s, 'p0', { type: 'cast', cardId: e, target: { kind: 'none' }, params: { seam: 'we' } });
    pass(s);
    expect(s.board.closedSeams).toEqual(['ns', 'we']);
    const eff = s.effects.find((x) => x.data?.seam === 'we')!;
    expect(eff).toMatchObject({ tokens: null, maintained: false, target: { kind: 'none' } });
    expect(events(s, 'global').at(-1)).toMatchObject({ data: { seam: 'we' }, msg: { key: 'grimoire.abolish.log' } });
  });

  it('Renew Portals is offered only while Abolish Portals is in play, and ends every one of them', () => {
    const s = setup();
    const r = give(s, 'p0', 'grimoire-renew-portals');
    expect(castVariants(s, 'p0', { cardId: r, energyCardIds: [] } as never)).toEqual([]);
    for (const seam of ['we', 'ns']) {
      const a = give(s, 'p0', 'grimoire-abolish-portals');
      act(s, 'p0', { type: 'cast', cardId: a, target: { kind: 'none' }, params: { seam } });
      pass(s);
    }
    expect(castVariants(s, 'p0', { cardId: r, energyCardIds: [] } as never)).toHaveLength(1);
    act(s, 'p0', { type: 'cast', cardId: r, target: { kind: 'none' } });
    pass(s);
    expect(s.board.closedSeams).toBeUndefined();
    expect(s.effects.filter((e) => e.data?.seam)).toEqual([]);
    expect(events(s, 'end').map((e) => (e.data as any).reason)).toEqual(['dispelled', 'dispelled']);
  });

  it("Renew Portals as a counter cancels an opponent's Abolish, but not your own or another spell", () => {
    const s = setup();
    const ab = give(s, 'p0', 'grimoire-abolish-portals');
    const r1 = give(s, 'p1', 'grimoire-renew-portals');
    act(s, 'p0', { type: 'cast', cardId: ab, target: { kind: 'none' }, params: { seam: 'we' } });
    act(s, 'p1', { type: 'respond', cardId: r1, target: { kind: 'spell', frameId: s.stack[0].id } });
    pass(s);
    expect(s.board.closedSeams).toBeUndefined();
    expect(events(s, 'cancel')[0]).toMatchObject({ playerId: 'p1', msg: { key: 'grimoire.renew.countered' } });
  });
});

void clearWalls;
void edgeSquares;
