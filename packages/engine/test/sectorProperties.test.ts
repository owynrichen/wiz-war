// Walls, doors and seams stay consistent after Rotate Sector and Swap Sectors (wiz-war-czh.19.3): the gap czh.19 named.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { edgeSquares, newGame, onBoard } from '../src/index.js';
import { inSector, rotateSector } from '../src/cards/neutral.js';
import { swapSectors } from '../src/cards/grimoire.js';
import type { GameState } from '../src/types.js';

const RUNS = Number(process.env.PROP_RUNS ?? 30);
const params = { seed: Number(process.env.PROP_SEED ?? 20261219), numRuns: RUNS };

type Op = { swap: false; sector: number; rot: number } | { swap: true; a: number; b: number };
const opsArb = fc.array(
  fc.oneof(
    fc.record({ swap: fc.constant(false as const), sector: fc.nat(10), rot: fc.integer({ min: 1, max: 3 }) }),
    fc.record({ swap: fc.constant(true as const), a: fc.nat(10), b: fc.nat(10) }),
  ) as fc.Arbitrary<Op>,
  { minLength: 1, maxLength: 12 },
);
const gameArb = fc.record({ seed: fc.integer({ min: 1, max: 5000 }), players: fc.integer({ min: 2, max: 4 }) });

const make = (seed: number, players: number): GameState => {
  const s = newGame({ seed, side: 'A', players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}` })) });
  // some interesting contents: a wall or door everywhere is already there; add objects and cracks
  let n = 0;
  for (const k of Object.keys(s.board.squares).slice(0, 12)) {
    const [x, y] = k.split(',').map(Number);
    s.objects.push({ id: `ox${n++}`, kind: 'item', pos: { x, y }, cracks: 0 });
  }
  return s;
};
const apply = (s: GameState, op: Op) => {
  const n = s.board.sectors.length;
  if (op.swap) {
    const a = op.a % n;
    const b = op.b % n;
    if (a !== b) swapSectors(s, a, b);
  } else rotateSector(s, op.sector % n, op.rot);
};
const kinds = (s: GameState) =>
  Object.values(s.board.edges)
    .map((e) => `${e.kind}${e.outer ? 'o' : ''}`)
    .sort()
    .join(',');
const doors = (s: GameState) =>
  Object.values(s.board.edges)
    .filter((e) => e.homeOf)
    .map((e) => e.homeOf)
    .sort()
    .join(',');
const sectorIndexOf = (s: GameState, p: { x: number; y: number }) => s.board.sectors.findIndex((pl) => inSector(p, pl.origin));

function consistent(s: GameState): void {
  // every edge is filed under its own key, and sits on the board (at least one side is a square)
  for (const [k, e] of Object.entries(s.board.edges)) {
    expect(e.key).toBe(k);
    const [a, b] = edgeSquares(k);
    expect(onBoard(s.board, a) || onBoard(s.board, b), `edge ${k} floats off the board`).toBe(true);
    expect(['open', 'wall', 'door']).toContain(e.kind);
  }
  // the squares keep their sector index in step with the placements
  for (const [k, sq] of Object.entries(s.board.squares)) {
    const [x, y] = k.split(',').map(Number);
    expect(sectorIndexOf(s, { x, y }), `square ${k}`).toBe(sq.sector);
  }
  // wizards, objects, treasures and homes still stand on squares; each home is a square of its own
  for (const p of s.players) expect(onBoard(s.board, p.pos)).toBe(true);
  for (const o of s.objects) expect(onBoard(s.board, o.pos)).toBe(true);
  for (const t of s.treasures) if (t.pos) expect(onBoard(s.board, t.pos)).toBe(true);
  const homes = Object.values(s.board.homes).map((h) => `${h.x},${h.y}`);
  expect(new Set(homes).size).toBe(homes.length);
  for (const h of Object.values(s.board.homes)) expect(onBoard(s.board, h)).toBe(true);
  // a player's door still touches the sector their home is in
  for (const e of Object.values(s.board.edges)) {
    if (!e.homeOf) continue;
    const home = sectorIndexOf(s, s.board.homes[e.homeOf]);
    expect(
      edgeSquares(e.key).some((q) => sectorIndexOf(s, q) === home),
      `door ${e.key} of ${e.homeOf}`,
    ).toBe(true);
  }
  // closed seams only name seams that exist
  for (const seam of s.board.closedSeams ?? []) expect(['we', 'ns'].includes(seam) || (s.board.portals ?? []).some((p) => `portal:${p.color}` === seam)).toBe(true);
}

describe('rotate and swap sector keep the board consistent', () => {
  it('after any sequence: edges, squares, homes, doors and contents agree, and the walls and doors are neither lost nor gained', () => {
    fc.assert(
      fc.property(gameArb, opsArb, ({ seed, players }, ops) => {
        const s = make(seed, players);
        const before = { kinds: kinds(s), doors: doors(s), edges: Object.keys(s.board.edges).sort().join(), objects: s.objects.length };
        consistent(s);
        for (const op of ops) {
          apply(s, op);
          consistent(s);
        }
        expect(kinds(s)).toBe(before.kinds);
        expect(doors(s)).toBe(before.doors);
        expect(Object.keys(s.board.edges).sort().join()).toBe(before.edges);
        expect(s.objects.length).toBe(before.objects);
      }),
      params,
    );
  });

  it('four quarter turns, a turn and its complement, and two identical swaps all undo themselves', () => {
    fc.assert(
      fc.property(gameArb, fc.nat(10), fc.integer({ min: 1, max: 3 }), fc.nat(10), fc.nat(10), ({ seed, players }, sector, rot, a, b) => {
        const s = make(seed, players);
        const n = s.board.sectors.length;
        const snap = () =>
          JSON.stringify({
            e: Object.fromEntries(Object.entries(s.board.edges).sort(([a], [b]) => (a < b ? -1 : 1))),
            p: s.players.map((p) => p.pos),
            o: s.objects.map((o) => o.pos),
            h: s.board.homes,
            t: s.treasures.map((t) => t.pos),
            sq: s.board.squares,
          });
        const start = snap();
        for (let i = 0; i < 4; i++) rotateSector(s, sector % n, 1);
        expect(snap()).toBe(start);
        rotateSector(s, sector % n, rot);
        rotateSector(s, sector % n, 4 - rot);
        expect(snap()).toBe(start);
        const x = a % n;
        const y = b % n;
        if (x !== y) {
          swapSectors(s, x, y);
          swapSectors(s, x, y);
          expect(snap()).toBe(start);
        }
      }),
      params,
    );
  });
});
