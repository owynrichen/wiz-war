// Classic Grimoire (specs/019-classic-grimoire): the plumbing (420k.7) and, as they land, the cards.
import { describe, expect, it } from 'vitest';
import grimoire from '../../../data/cards/expansions/grimoire.json';
import ninthDeck from '../../../data/cards/decks/ninth-edition.json';
import { CARD_DEFS, EXPANSIONS, newGame, PLAYABLE_EXPANSION_SCHOOLS, READY_EXPANSION_SCHOOLS, selectableSchools } from '../src/index.js';
import { edgeBlocksLos, edgeKeyOf, hasLos, seamOf, step } from '../src/board.js';
import { baseSpeed, checkStep } from '../src/rules.js';
import { listActions } from '../src/legal.js';
import { hasStatus } from '../src/statuses.js';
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

describe('Classic Grimoire walls, doors and statuses (420k.9)', () => {
  const open = () => {
    const s = setup();
    s.config.expansions = ['classic-grimoire'];
    clearWalls(s);
    // no wrap-around: lines of sight only across the open floor
    s.board.closedSeams = ['we', 'ns'];
    return s;
  };

  it('Wall of Water washes foes 2 squares away, with crush damage against a wall', () => {
    const s = open();
    place(s, 'p0', { x: 3, y: 3 });
    place(s, 'p1', { x: 4, y: 3 });
    s.board.edges[edgeKeyOf({ x: 5, y: 3 }, 'E')].kind = 'wall';
    const c = give(s, 'p0', 'grimoire-wall-of-water');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(P(s, 'p1').pos).toEqual({ x: 5, y: 3 });
    expect(P(s, 'p1').life).toBe(14);
  });

  it('Wall of Water counters a Fire attack', () => {
    const s = open();
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    const fb = give(s, 'p0', 'elemental-fireball');
    const w = give(s, 'p1', 'grimoire-wall-of-water');
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    act(s, 'p1', { type: 'respond', cardId: w, target: { kind: 'spell', frameId: s.stack[0].id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(15);
  });

  it('Wall of Shadow blocks LOS; fire burns it; as a counter it makes an LOS attack miss', () => {
    const s = open();
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    const key = edgeKeyOf({ x: 3, y: 2 }, 'E');
    const c = give(s, 'p0', 'grimoire-wall-of-shadow');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'edge', key } });
    pass(s);
    expect(s.board.edges[key].overlay).toBe('shadow');
    expect(hasLos(s.board, { x: 2, y: 2 }, { x: 5, y: 2 })).toBe(false);
    // a Wall of Fire on its line replaces it
    const wf = give(s, 'p0', 'elemental-wall-of-fire');
    act(s, 'p0', { type: 'cast', cardId: wf, target: { kind: 'edge', key } });
    pass(s);
    expect(s.board.edges[key].overlay).toBe('fire');

    const t = open();
    place(t, 'p0', { x: 2, y: 2 });
    place(t, 'p1', { x: 5, y: 2 });
    const fb = give(t, 'p0', 'elemental-fireball');
    const ws = give(t, 'p1', 'grimoire-wall-of-shadow');
    act(t, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    const opts = listActions(t, 'p1').filter((a) => a.action.type === 'respond' && (a.action as { cardId?: string }).cardId === ws);
    expect(opts.length).toBeGreaterThan(0);
    act(t, 'p1', opts[0].action);
    pass(t);
    expect(P(t, 'p1').life).toBe(15);
  });

  it('Remove Lock opens a door for good', () => {
    const s = setup();
    const door = Object.values(s.board.edges).find((e) => e.kind === 'door' && e.homeOf === 'p1')!;
    const [kind, xy] = door.key.split(':');
    const [x, y] = xy.split(',').map(Number);
    place(s, 'p0', { x, y });
    const c = give(s, 'p0', 'grimoire-remove-lock');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'edge', key: door.key } });
    pass(s);
    expect(door.unlocked).toBe(true);
    expect(checkStep(s, P(s, 'p0'), kind === 'h' ? 'N' : 'W').ok).toBe(true);
  });

  it('Shrink: base move 2, drops the treasure, evades on 3-4, ended by a Transformation', () => {
    const s = open();
    const t = s.treasures.find((x) => x.ownerId === 'p1')!;
    P(s, 'p0').treasure = t.id;
    t.carriedBy = 'p0';
    t.pos = null;
    const c = give(s, 'p0', 'grimoire-shrink');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(hasStatus(s, 'p0', 'shrunk')).toBe(true);
    expect(P(s, 'p0').treasure).toBeNull();
    expect(baseSpeed(s, P(s, 'p0'))).toBe(2);
    const big = give(s, 'p0', 'mutation-big-man-form');
    act(s, 'p0', { type: 'cast', cardId: big, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(hasStatus(s, 'p0', 'shrunk')).toBe(false);
  });

  it('Ugly sends foes in LOS out of sight', () => {
    const s = open();
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    // walls round a nook the foe can step into
    s.board.edges[edgeKeyOf({ x: 4, y: 3 }, 'W')].kind = 'wall';
    s.board.edges[edgeKeyOf({ x: 4, y: 3 }, 'E')].kind = 'wall';
    s.board.edges[edgeKeyOf({ x: 4, y: 3 }, 'S')].kind = 'wall';
    const c = give(s, 'p0', 'grimoire-ugly');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' } });
    pass(s);
    expect(hasLos(s.board, { x: 2, y: 2 }, P(s, 'p1').pos)).toBe(false);
  });
});

describe('Classic Grimoire items and attacks (420k.10)', () => {
  const open = () => {
    const s = setup();
    s.config.expansions = ['classic-grimoire'];
    clearWalls(s);
    s.board.closedSeams = ['we', 'ns'];
    return s;
  };
  const carry = (s: ReturnType<typeof setup>, pid: string, defId: string) => {
    const c = give(s, pid, defId);
    const p = P(s, pid);
    p.hand.splice(p.hand.indexOf(c), 1);
    p.items.push(c);
    return c;
  };

  it('Dagger: punches for 3, or thrown for 3 and dropped in the target square', () => {
    const s = open();
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 2, y: 2 });
    const d = carry(s, 'p0', 'grimoire-dagger');
    act(s, 'p0', { type: 'punch', target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').life).toBe(12);
    const t = open();
    place(t, 'p0', { x: 2, y: 2 });
    place(t, 'p1', { x: 5, y: 2 });
    const d2 = carry(t, 'p0', 'grimoire-dagger');
    act(t, 'p0', { type: 'useItem', cardId: d2, target: { kind: 'wizard', playerId: 'p1' } });
    pass(t);
    expect(P(t, 'p1').life).toBe(12);
    expect(t.objects.find((o) => o.cardId === d2)?.pos).toEqual({ x: 5, y: 2 });
    void d;
  });

  it('Teleport Foe moves the target up to the spell energy', () => {
    const s = open();
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 4, y: 2 });
    const c = give(s, 'p0', 'grimoire-teleport-foe');
    const opts = listActions(s, 'p0').filter((a) => a.action.type === 'cast' && (a.action as { cardId: string }).cardId === c);
    expect(opts.length).toBeGreaterThan(0);
    const far = opts.find((a) => JSON.stringify((a.action as { params?: { to?: unknown } }).params?.to) === JSON.stringify({ x: 4, y: 3 }))!;
    act(s, 'p0', far.action);
    pass(s);
    expect(P(s, 'p1').pos).toEqual({ x: 4, y: 3 });
    expect(s.turn.attacks).toBe(1);
  });

  it('Drag pulls a wizard, and a lying treasure home, which then scores', () => {
    const s = open();
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 2, y: 5 });
    const c = give(s, 'p0', 'grimoire-drag');
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').pos).toEqual({ x: 2, y: 4 });

    const t = open();
    const home = t.board.homes.p0;
    place(t, 'p0', home);
    place(t, 'p1', { x: 0, y: 0 });
    const enemy = t.treasures.filter((x) => x.ownerId === 'p1');
    enemy[0].pos = { x: home.x, y: home.y + 2 };
    enemy[1].pos = { ...home };
    const ownT = t.treasures.find((x) => x.ownerId === 'p0')!;
    void ownT;
    const d = give(t, 'p0', 'grimoire-drag');
    const e2 = give(t, 'p0', 'elemental-energy-4');
    const tr = enemy[0];
    act(t, 'p0', { type: 'cast', cardId: d, target: { kind: 'treasure', treasureId: tr.id }, energyCardIds: [e2] });
    pass(t);
    expect(tr.pos).toEqual(home);
    expect(t.winner).toBe('p0');
  });

  it('Drag cannot pull a carried treasure', () => {
    const s = open();
    place(s, 'p0', { x: 2, y: 2 });
    const t = s.treasures.find((x) => x.ownerId === 'p1')!;
    t.pos = { x: 2, y: 4 };
    t.carriedBy = 'p1';
    const c = give(s, 'p0', 'grimoire-drag');
    const opts = listActions(s, 'p0').filter((a) => a.action.type === 'cast' && (a.action as { cardId: string }).cardId === c && (a.action as { target: { kind: string } }).target.kind === 'treasure');
    expect(opts.find((a) => (a.action as { target: { treasureId?: string } }).target.treasureId === t.id)).toBeUndefined();
  });

  it('Shadowstone heals its carrier by the physical damage they deal', () => {
    const s = open();
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 2, y: 2 });
    P(s, 'p0').life = 10;
    carry(s, 'p0', 'grimoire-shadowstone');
    act(s, 'p0', { type: 'punch', target: { kind: 'wizard', playerId: 'p1' } });
    pass(s);
    expect(P(s, 'p1').life).toBe(14);
    expect(P(s, 'p0').life).toBe(11);
  });
});

describe('Classic Grimoire counters and self (420k.14)', () => {
  const open = () => {
    const s = setup();
    s.config.expansions = ['classic-grimoire'];
    clearWalls(s);
    s.board.closedSeams = ['we', 'ns'];
    place(s, 'p0', { x: 2, y: 2 });
    place(s, 'p1', { x: 5, y: 2 });
    return s;
  };

  it('Reflection turns an attack back on its caster, and the reflector scores the kill', () => {
    const s = open();
    P(s, 'p0').life = 4;
    const fb = give(s, 'p0', 'elemental-fireball');
    const r = give(s, 'p1', 'grimoire-reflection');
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    act(s, 'p1', { type: 'respond', cardId: r, target: { kind: 'spell', frameId: s.stack[0].id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(15);
    expect(P(s, 'p0').alive).toBe(false);
    expect(P(s, 'p1').killVP).toBe(1);
  });

  it('Heal turns magical damage into life', () => {
    const s = open();
    P(s, 'p1').life = 10;
    const fb = give(s, 'p0', 'elemental-fireball');
    const h = give(s, 'p1', 'grimoire-heal');
    act(s, 'p0', { type: 'cast', cardId: fb, target: { kind: 'wizard', playerId: 'p1' } });
    act(s, 'p1', { type: 'respond', cardId: h, target: { kind: 'spell', frameId: s.stack[0].id } });
    pass(s);
    expect(P(s, 'p1').life).toBe(15);
  });

  it('Power Run trades life for movement, never the last point', () => {
    const s = open();
    const c = give(s, 'p0', 'grimoire-power-run');
    const mv = s.turn.movement;
    act(s, 'p0', { type: 'cast', cardId: c, target: { kind: 'wizard', playerId: 'p0' }, params: { n: 3 } });
    pass(s);
    expect(P(s, 'p0').life).toBe(12);
    expect(s.turn.movement).toBe(mv + 3);
    P(s, 'p0').life = 2;
    const c2 = give(s, 'p0', 'grimoire-power-run');
    const ns = listActions(s, 'p0')
      .filter((a) => a.action.type === 'cast' && (a.action as { cardId: string }).cardId === c2)
      .map((a) => (a.action as { params: { n: number } }).params.n);
    expect(ns).toEqual([1]);
  });

  it('the school is complete and ready', () => {
    expect(GRIMOIRE_MISSING).toEqual([]);
    expect(READY_EXPANSION_SCHOOLS.has('Grimoire')).toBe(true);
    expect(selectableSchools(['classic-grimoire'])).toContain('Grimoire');
  });
});

describe('the 9th edition deck (420k.16)', () => {
  const cfg = {
    seed: 9,
    side: 'A' as const,
    players: [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
    ],
  };
  it('is one shared 87-card deck from the list, every id a real card', () => {
    for (const c of ninthDeck.cards) expect(CARD_DEFS[c.id], c.id).toBeDefined();
    expect(ninthDeck.cards.reduce((n, c) => n + c.copies, 0)).toBe(87);
    const s = newGame({ ...cfg, deck: 'ninth-edition', expansions: ['classic-grimoire'] });
    expect(s.deck.length + s.players.reduce((n, p) => n + p.hand.length, 0)).toBe(87);
    expect(s.schools).toContain('Grimoire');
    const t = newGame({ ...cfg, deck: 'ninth-edition', expansions: ['classic-grimoire'] });
    expect(t.deck).toEqual(s.deck);
  });
});

describe('Classic Grimoire legal actions (420k.17)', () => {
  it('spells whose energy changes nothing are offered without energy cards', () => {
    const s = setup();
    s.config.expansions = ['classic-grimoire'];
    const c = give(s, 'p0', 'grimoire-power-run');
    give(s, 'p0', 'elemental-energy-4');
    const runs = listActions(s, 'p0').filter((a) => a.action.type === 'cast' && (a.action as { cardId: string }).cardId === c);
    expect(runs).toHaveLength(4);
    for (const a of runs) expect((a.action as { energyCardIds?: string[] }).energyCardIds ?? []).toEqual([]);
  });
});
