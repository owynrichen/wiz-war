// Classic Grimoire (specs/019-classic-grimoire): the plumbing (420k.7) and, as they land, the cards.
import { describe, expect, it } from 'vitest';
import grimoire from '../../../data/cards/expansions/grimoire.json';
import { CARD_DEFS, EXPANSIONS, newGame, PLAYABLE_EXPANSION_SCHOOLS, READY_EXPANSION_SCHOOLS, selectableSchools } from '../src/index.js';
import { edgeBlocksLos, edgeKeyOf, hasLos, seamOf, step } from '../src/board.js';
import { checkStep } from '../src/rules.js';
import { GRIMOIRE_MISSING, swapSectors } from '../src/cards/grimoire.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

describe('Classic Grimoire plumbing', () => {
  it('is an expansion with one 24-copy school, not offered until every card is built', () => {
    expect(EXPANSIONS['classic-grimoire']).toEqual(['Grimoire']);
    expect(grimoire.reduce((n, c) => n + c.copies, 0)).toBe(24);
    if (GRIMOIRE_MISSING.length) {
      expect(READY_EXPANSION_SCHOOLS.has('Grimoire')).toBe(false);
      expect(PLAYABLE_EXPANSION_SCHOOLS).not.toContain('Grimoire');
      expect(selectableSchools(['classic-grimoire'])).not.toContain('Grimoire');
    }
  });

  it('a match with the expansion but no ready school is the base game', () => {
    const cfg = {
      seed: 5,
      side: 'A' as const,
      players: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    };
    if (GRIMOIRE_MISSING.length) expect(newGame({ ...cfg, expansions: ['classic-grimoire'] }).deck).toEqual(newGame(cfg).deck);
  });

  it('closed seams stop steps and LOS across the wrap (Abolish Portals)', () => {
    const s = setup();
    clearWalls(s);
    const b = s.board;
    // a row whose two outer edges are open, so it wraps
    const y = [...Array(b.height).keys()].find((r) => [edgeKeyOf({ x: b.width - 1, y: r }, 'E'), edgeKeyOf({ x: 0, y: r }, 'W')].every((k) => !edgeBlocksLos(b.edges[k])))!;
    const east = { x: b.width - 1, y };
    const west = { x: 0, y };
    expect(step(b, east, 'E')?.to).toEqual(west);
    expect(seamOf(b, east, 'E')).toBe('we');
    // a wall between them: they see each other only round the wrap
    b.edges[edgeKeyOf(west, 'E')].kind = 'wall';
    expect(hasLos(b, east, west)).toBe(true);
    expect(seamOf(b, { x: 1, y: 0 }, 'N')).toBe('ns');
    b.closedSeams = ['we'];
    expect(step(b, east, 'E')).toBeNull();
    expect(hasLos(b, east, west)).toBe(false);
    place(s, 'p0', east);
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(false);
  });

  it('an unlocked door opens for anyone (Remove Lock)', () => {
    const s = setup();
    const door = Object.values(s.board.edges).find((e) => e.kind === 'door' && e.homeOf === 'p1')!;
    const [kind, xy] = door.key.split(':');
    const [x, y] = xy.split(',').map(Number);
    // stand on the square on the door's lower or right side and step through it
    place(s, 'p0', { x, y });
    const dir = kind === 'h' ? 'N' : 'W';
    expect(edgeKeyOf({ x, y }, dir)).toBe(door.key);
    expect(checkStep(s, P(s, 'p0'), dir).ok).toBe(false);
    door.unlocked = true;
    expect(checkStep(s, P(s, 'p0'), dir).ok).toBe(true);
    expect(edgeBlocksLos(door)).toBe(true);
  });

  it('a shadow overlay blocks LOS and burns nobody', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 1 });
    const e = s.board.edges[edgeKeyOf({ x: 1, y: 1 }, 'E')];
    e.overlay = 'shadow';
    expect(hasLos(s.board, { x: 1, y: 1 }, { x: 3, y: 1 })).toBe(false);
    const life = P(s, 'p0').life;
    expect(checkStep(s, P(s, 'p0'), 'E').ok).toBe(true);
    expect(P(s, 'p0').life).toBe(life);
  });
});

// the school isn't ready until every card is built: the tests add its cards to the definitions themselves
for (const c of grimoire) CARD_DEFS[c.id] ??= c as unknown as (typeof CARD_DEFS)[string];

describe('Classic Grimoire board cards (420k.8)', () => {
  it('Swap Sectors moves both sectors and everything on them, and back again', () => {
    const s = setup();
    const before = { edges: JSON.stringify(s.board.edges), homes: JSON.stringify(s.board.homes), treasures: JSON.stringify(s.treasures) };
    const p0 = { ...P(s, 'p0').pos };
    const c = give(s, 'p0', 'grimoire-swap-sectors');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'sector', index: 0 }, params: { with: 1 } });
    pass(s);
    const [a, b] = [s.board.sectors[0].origin, s.board.sectors[1].origin];
    expect(P(s, 'p0').pos).toEqual({ x: p0.x - b.x + a.x, y: p0.y - b.y + a.y });
    expect(JSON.stringify(s.board.homes)).not.toBe(before.homes);
    expect(s.board.squares[`${a.x},${a.y}`].sector).toBe(0);
    swapSectors(s, 0, 1);
    expect(P(s, 'p0').pos).toEqual(p0);
    expect(JSON.stringify(s.board.homes)).toBe(before.homes);
    expect(JSON.stringify(s.treasures)).toBe(before.treasures);
    expect(s.board.edges).toEqual(JSON.parse(before.edges));
  });

  it('Trade Lairs swaps homes, doors and what lies there; wizards stay; nobody scores', () => {
    const s = newGame({
      seed: 4,
      side: 'A',
      options: { treasuresOnLair: true },
      players: [
        { id: 'p0', name: 'A' },
        { id: 'p1', name: 'B' },
      ],
    });
    s.turn.active = 0;
    s.turnsTaken.p0 = 2;
    const h0 = { ...s.board.homes.p0 };
    const h1 = { ...s.board.homes.p1 };
    const door0 = Object.values(s.board.edges).find((e) => e.homeOf === 'p0')!.key;
    place(s, 'p0', h0);
    const c = give(s, 'p0', 'grimoire-trade-lairs');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(s.board.homes.p0).toEqual(h1);
    expect(s.board.homes.p1).toEqual(h0);
    expect(s.board.edges[door0].homeOf).toBe('p1');
    for (const t of s.treasures) expect(t.pos).toEqual(s.board.homes[t.ownerId]);
    expect(P(s, 'p0').pos).toEqual(h0);
    expect(s.winner).toBeFalsy();
  });

  it('Abolish Portals closes a seam until Renew Portals or Dispel; Renew counters it', () => {
    const s = setup();
    const ab = give(s, 'p0', 'grimoire-abolish-portals');
    act(s, 'p0', { type: 'cast', cardId: ab, target: { kind: 'none' }, params: { seam: 'we' } });
    pass(s);
    expect(s.board.closedSeams).toEqual(['we']);
    const ab2 = give(s, 'p0', 'grimoire-abolish-portals');
    act(s, 'p0', { type: 'cast', cardId: ab2, target: { kind: 'none' }, params: { seam: 'ns' } });
    pass(s);
    expect(s.board.closedSeams).toEqual(['we', 'ns']);
    const d = give(s, 'p0', 'cantrip-dispel');
    const eff = s.effects.find((e) => e.data?.seam === 'ns')!;
    act(s, 'p0', { type: 'cast', cardId: d, target: { kind: 'effect', effectId: eff.id } });
    pass(s);
    expect(s.board.closedSeams).toEqual(['we']);
    const r = give(s, 'p0', 'grimoire-renew-portals');
    act(s, 'p0', { type: 'cast', cardId: r, target: { kind: 'none' } });
    pass(s);
    expect(s.board.closedSeams).toBeUndefined();
    // as a counter
    const ab3 = give(s, 'p0', 'grimoire-abolish-portals');
    const r2 = give(s, 'p1', 'grimoire-renew-portals');
    act(s, 'p0', { type: 'cast', cardId: ab3, target: { kind: 'none' }, params: { seam: 'we' } });
    act(s, 'p1', { type: 'respond', cardId: r2, target: { kind: 'spell', frameId: s.stack[0].id } });
    pass(s);
    expect(s.board.closedSeams).toBeUndefined();
  });
});
