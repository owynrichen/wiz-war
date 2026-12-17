// Line of sight against a brute-force reference (wiz-war-czh.19.2). hasLos is the hottest code in the engine, so it is
// not mutated; these properties pin it instead: on random boards it must equal an independent exact-arithmetic
// version of the rule (a wall, closed door or Wall of Fire crossed in its interior blocks; a vertex where a wall meets
// is a column and blocks a line through it), be symmetric, and never gain sight when an edge is closed.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { edgeBlocksLos, edgeKeyOf, hasLos, newGame } from '../src/index.js';
import type { BoardState, Edge, Pos } from '../src/index.js';

const RUNS = Number(process.env.PROP_RUNS ?? 30);
const params = { seed: Number(process.env.PROP_SEED ?? 20261216), numRuns: RUNS };

const fresh = (seed: number, players: number): BoardState => {
  const s = newGame({ seed, side: 'A', players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}` })) });
  s.board.closedSeams = ['we', 'ns']; // no wrap and no portals: the straight line is the whole rule
  s.board.portals = [];
  return s.board;
};
const squares = (b: BoardState): Pos[] => Object.keys(b.squares).map((k) => ({ x: Number(k.split(',')[0]), y: Number(k.split(',')[1]) }));

type Pt = [number, number];
const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
/** Do segments p-q and a-b cross at a point interior to both? (coordinates are exact integers) */
function properCross(p: Pt, q: Pt, a: Pt, b: Pt): boolean {
  const d1 = cross(p, q, a);
  const d2 = cross(p, q, b);
  const d3 = cross(a, b, p);
  const d4 = cross(a, b, q);
  return d1 * d2 < 0 && d3 * d4 < 0;
}
/** Does the open segment p-q pass through the point v? */
function through(p: Pt, q: Pt, v: Pt): boolean {
  if (cross(p, q, v) !== 0) return false;
  const dot = (v[0] - p[0]) * (q[0] - p[0]) + (v[1] - p[1]) * (q[1] - p[1]);
  return dot > 0 && dot < (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
}

/** The rule, written independently of board.ts: everything is doubled so centres are odd and vertices even. */
function reference(b: BoardState, a: Pos, c: Pos): boolean {
  if (a.x === c.x && a.y === c.y) return true;
  const p: Pt = [2 * a.x + 1, 2 * a.y + 1];
  const q: Pt = [2 * c.x + 1, 2 * c.y + 1];
  const x0 = Math.min(a.x, c.x);
  const x1 = Math.max(a.x, c.x) + 1;
  const y0 = Math.min(a.y, c.y);
  const y1 = Math.max(a.y, c.y) + 1;
  for (const [key, e] of Object.entries(b.edges)) {
    const [t, rest] = key.split(':');
    const [x, y] = rest.split(',').map(Number);
    if (x < x0 - 1 || x > x1 || y < y0 - 1 || y > y1) continue;
    const s: Pt = [2 * x, 2 * y];
    const f: Pt = t === 'h' ? [2 * x + 2, 2 * y] : [2 * x, 2 * y + 2];
    if (e && edgeBlocksLos(e) && properCross(p, q, s, f)) return false;
  }
  const solid = (k: string) => !!b.edges[k] && b.edges[k].kind !== 'open';
  for (let vx = x0; vx <= x1; vx++)
    for (let vy = y0; vy <= y1; vy++) {
      const column = solid(`h:${vx - 1},${vy}`) || solid(`h:${vx},${vy}`) || solid(`v:${vx},${vy - 1}`) || solid(`v:${vx},${vy}`);
      if (column && through(p, q, [2 * vx, 2 * vy])) return false;
    }
  return true;
}

type Mutation = { edge: number; kind: 'open' | 'wall' | 'door'; held: boolean; overlay: boolean };
const mutationsArb = fc.array(fc.record({ edge: fc.nat(10_000), kind: fc.constantFrom('open', 'wall', 'door', 'wall'), held: fc.boolean(), overlay: fc.boolean() }) as fc.Arbitrary<Mutation>, {
  minLength: 0,
  maxLength: 80,
});
function randomised(seed: number, players: number, muts: Mutation[]): BoardState {
  const b = fresh(seed, players);
  const keys = Object.keys(b.edges).filter((k) => !b.edges[k].outer);
  for (const m of muts) {
    const e: Edge = b.edges[keys[m.edge % keys.length]];
    e.kind = m.kind;
    if (m.kind === 'door' && m.held) e.heldBy = 'p0';
    else delete e.heldBy;
    if (m.overlay) e.overlay = 'fire';
    else delete e.overlay;
  }
  return b;
}
const boardArb = fc.record({
  seed: fc.integer({ min: 1, max: 1000 }),
  players: fc.integer({ min: 2, max: 4 }),
  muts: mutationsArb,
  picks: fc.array(fc.tuple(fc.nat(10_000), fc.nat(10_000)), { minLength: 20, maxLength: 60 }),
});

describe('line of sight against a brute-force reference', () => {
  it('equals the reference on random boards of walls, doors (held and not) and fire', () => {
    fc.assert(
      fc.property(boardArb, ({ seed, players, muts, picks }) => {
        const b = randomised(seed, players, muts);
        const sq = squares(b);
        for (const [i, j] of picks) {
          const a = sq[i % sq.length];
          const c = sq[j % sq.length];
          expect(hasLos(b, a, c), `${a.x},${a.y} to ${c.x},${c.y}`).toBe(reference(b, a, c));
        }
      }),
      params,
    );
  });

  it('is symmetric', () => {
    fc.assert(
      fc.property(boardArb, ({ seed, players, muts, picks }) => {
        const b = randomised(seed, players, muts);
        const sq = squares(b);
        for (const [i, j] of picks) {
          const a = sq[i % sq.length];
          const c = sq[j % sq.length];
          expect(hasLos(b, a, c)).toBe(hasLos(b, c, a));
        }
      }),
      params,
    );
  });

  it('is also symmetric with the wrap-around seams and portals open', () => {
    fc.assert(
      fc.property(boardArb, ({ seed, players, muts, picks }) => {
        const b = randomised(seed, players, muts);
        delete b.closedSeams;
        b.portals = newGame({ seed, side: 'A', players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}` })) }).board.portals;
        const sq = squares(b);
        for (const [i, j] of picks) {
          const a = sq[i % sq.length];
          const c = sq[j % sq.length];
          expect(hasLos(b, a, c)).toBe(hasLos(b, c, a));
        }
      }),
      params,
    );
  });

  it('closing an edge never gains sight, and opening one never loses it', () => {
    fc.assert(
      fc.property(boardArb, fc.nat(10_000), ({ seed, players, muts, picks }, which) => {
        const b = randomised(seed, players, muts);
        const keys = Object.keys(b.edges).filter((k) => !b.edges[k].outer);
        const k = keys[which % keys.length];
        const sq = squares(b);
        const before = picks.map(([i, j]) => hasLos(b, sq[i % sq.length], sq[j % sq.length]));
        const was = b.edges[k].kind;
        b.edges[k].kind = 'wall';
        const closed = picks.map(([i, j]) => hasLos(b, sq[i % sq.length], sq[j % sq.length]));
        before.forEach((v, n) => expect(closed[n] && !v).toBe(false));
        b.edges[k].kind = 'open';
        const opened = picks.map(([i, j]) => hasLos(b, sq[i % sq.length], sq[j % sq.length]));
        closed.forEach((v, n) => expect(v && !opened[n]).toBe(false));
        b.edges[k].kind = was;
      }),
      params,
    );
  });

  it('neighbouring squares see each other exactly when the edge between them does not block', () => {
    fc.assert(
      fc.property(boardArb, ({ seed, players, muts }) => {
        const b = randomised(seed, players, muts);
        for (const a of squares(b))
          for (const dir of ['E', 'S'] as const) {
            const c = { x: a.x + (dir === 'E' ? 1 : 0), y: a.y + (dir === 'S' ? 1 : 0) };
            if (!b.squares[`${c.x},${c.y}`]) continue;
            const e = b.edges[edgeKeyOf(a, dir)];
            expect(hasLos(b, a, c)).toBe(!(e && edgeBlocksLos(e)));
          }
      }),
      params,
    );
  });
});
