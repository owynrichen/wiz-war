// Tests added for surviving mutants of viewPatch.ts and board.ts (wiz-war-czh.19.1,
// docs/architecture/change-safety.md#mutation-testing): the exact ops a diff makes, and the board's edge keys and steps.
import { describe, expect, it } from 'vitest';
import { applyViewPatch, diffView, edgeKeyOf, newGame, neighbors, onBoard, seamOf, step } from '../src/index.js';
import { edgeSegment, edgeSquares } from '../src/board.js';
import type { BoardState, Dir } from '../src/types.js';
import { setup } from './helpers.js';

describe('diffView and applyViewPatch', () => {
  it('equal views give no patch', () => {
    expect(diffView({ a: 1, b: [1, 2], c: { d: null } }, { a: 1, b: [1, 2], c: { d: null } })).toBeNull();
  });

  it('a changed leaf is a set, a new key a set, a gone key a delete, a change of kind a set', () => {
    expect(diffView({ a: 1 }, { a: 2 })).toEqual([[['a'], 2]]);
    expect(diffView({ a: 1 }, { a: 1, b: 'x' })).toEqual([[['b'], 'x']]);
    expect(diffView({ a: 1, b: 2 }, { a: 1 })).toEqual([[['b']]]);
    expect(diffView({ a: [1] }, { a: { x: 1 } })).toEqual([[['a'], { x: 1 }]]);
    expect(diffView({ a: { x: 1 } }, { a: null })).toEqual([[['a'], null]]);
    expect(diffView({ a: 'x' }, { a: 1 })).toEqual([[['a'], 1]]);
  });

  it('undefined counts as absent', () => {
    expect(diffView({ a: 1, b: undefined }, { a: 1 })).toBeNull();
    expect(diffView({ a: 1 }, { a: 1, b: undefined })).toBeNull();
    expect(diffView({ a: 1, b: 2 }, { a: 1, b: undefined })).toEqual([[['b']]]);
    expect(diffView({ a: undefined }, { a: 3 })).toEqual([[['a'], 3]]);
  });

  it('nested changes carry their whole path, arrays by index', () => {
    expect(diffView({ p: [{ q: 1 }, { q: 2 }] }, { p: [{ q: 1 }, { q: 3 }] })).toEqual([[['p', 1, 'q'], 3]]);
  });

  it('a longer array appends, a shorter one is cut, an equal length patches in place', () => {
    expect(diffView({ l: [1, 2] }, { l: [1, 2, 3, 4] })).toEqual([[['l'], [3, 4], 'a']]);
    expect(diffView({ l: [1, 2, 3] }, { l: [1] })).toEqual([[['l'], 1, 't']]);
    expect(diffView({ l: [1, 2, 3] }, { l: [] })).toEqual([[['l'], 0, 't']]);
    expect(diffView({ l: [1, 2] }, { l: [1, 9, 3] })).toEqual([
      [['l', 1], 9],
      [['l'], [3], 'a'],
    ]);
  });

  it('a patch longer than the array itself sends the array whole, a short one does not', () => {
    const a = Array.from({ length: 10 }, (_, i) => i);
    const b = a.map((x) => x + 100);
    expect(diffView({ l: a }, { l: b })).toEqual([[['l'], b]]);
    const few = a.map((x, i) => (i < 6 ? x + 100 : x));
    expect(diffView({ l: a }, { l: few })).toHaveLength(6);
    const seven = a.map((x, i) => (i < 7 ? x + 100 : x));
    expect(diffView({ l: a }, { l: seven })).toEqual([[['l'], seven]]);
    // many ops but small values are still sent as ops when that is shorter
    const big = Array.from({ length: 10 }, () => ({ aVeryLongKeyName: 'a very long value that costs plenty of characters' }));
    const big2 = big.map((x, i) => (i < 8 ? { aVeryLongKeyName: 'a very long value that costs plenty of characters' + i } : x));
    expect(diffView({ l: big }, { l: big2 })!.length).toBeGreaterThan(6);
  });

  it('applying leaves the base untouched, shares what did not change, and reproduces the next view', () => {
    const a = { x: { y: [1, 2, 3] }, same: { deep: [1] }, gone: 1 };
    const b = { x: { y: [1, 2, 3, 4] }, same: a.same, n: 1 };
    const frozen = JSON.stringify(a);
    const out = applyViewPatch(a, diffView(a, b)!);
    expect(out).toEqual(b);
    expect(JSON.stringify(a)).toBe(frozen);
    expect(out.same).toBe(a.same);
    expect(out.x).not.toBe(a.x);
    const cut = applyViewPatch({ l: [1, 2, 3] }, [[['l'], 1, 't']]);
    expect(cut).toEqual({ l: [1] });
  });

  it('applying a patch that does not fit throws', () => {
    expect(() => applyViewPatch({ a: 1 }, [[['x', 'y'], 1]])).toThrow('patch: no x');
    expect(() => applyViewPatch({ a: { b: 1 } }, [[['a', 'b', 'c'], 1]])).toThrow('patch: no a.b');
    expect(() => applyViewPatch({ a: 1 }, [[['a'], [1], 'a']])).toThrow('patch: a is not an array');
    expect(() => applyViewPatch(null as never, [])).toThrow('patch: no base');
    expect(() => applyViewPatch(5 as never, [])).toThrow('patch: no base');
  });

  it('a path of [] patches the root list', () => {
    expect(applyViewPatch([1, 2] as unknown[], [[[], [3], 'a']])).toEqual([1, 2, 3]);
  });
});

describe('edge keys', () => {
  it('name the edge on each side of a square, and negative squares too', () => {
    const p = { x: 3, y: 5 };
    expect(edgeKeyOf(p, 'N')).toBe('h:3,5');
    expect(edgeKeyOf(p, 'S')).toBe('h:3,6');
    expect(edgeKeyOf(p, 'W')).toBe('v:3,5');
    expect(edgeKeyOf(p, 'E')).toBe('v:4,5');
    expect(edgeKeyOf({ x: -1, y: -2 }, 'E')).toBe('v:0,-2');
    // interned keys do not collide across x and y
    expect(edgeKeyOf({ x: 5, y: 3 }, 'N')).toBe('h:5,3');
    expect(edgeKeyOf({ x: 1, y: 4096 }, 'N')).toBe('h:1,4096');
  });

  it('edgeSquares and edgeSegment read a key back', () => {
    expect(edgeSquares('h:3,5')).toEqual([
      { x: 3, y: 4 },
      { x: 3, y: 5 },
    ]);
    expect(edgeSquares('v:3,5')).toEqual([
      { x: 2, y: 5 },
      { x: 3, y: 5 },
    ]);
    expect(edgeSegment('h:3,5')).toEqual([
      { x: 3, y: 5 },
      { x: 4, y: 5 },
    ]);
    expect(edgeSegment('v:3,5')).toEqual([
      { x: 3, y: 5 },
      { x: 3, y: 6 },
    ]);
    // twice, for the parsed-key cache
    expect(edgeSquares('h:3,5')[0]).toEqual({ x: 3, y: 4 });
  });

  it("each square's edge is the other square's opposite edge", () => {
    const OPP: Record<Dir, Dir> = { N: 'S', S: 'N', E: 'W', W: 'E' };
    const d = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] } as const;
    for (const dir of ['N', 'E', 'S', 'W'] as Dir[]) {
      const a = { x: 7, y: 7 };
      const b = { x: 7 + d[dir][0], y: 7 + d[dir][1] };
      expect(edgeKeyOf(a, dir)).toBe(edgeKeyOf(b, OPP[dir]));
    }
  });
});

describe('step, neighbors, onBoard, seamOf', () => {
  const board = (): BoardState =>
    newGame({
      seed: 1,
      side: 'A',
      players: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    }).board;
  const edgeOf = (b: BoardState) => {
    const xs = Object.keys(b.squares).map((k) => k.split(',').map(Number));
    return { minX: Math.min(...xs.map((p) => p[0])), maxX: Math.max(...xs.map((p) => p[0])), minY: Math.min(...xs.map((p) => p[1])), maxY: Math.max(...xs.map((p) => p[1])) };
  };

  it('a step inside the board crosses one edge and is not wrapped', () => {
    const b = board();
    expect(step(b, { x: 4, y: 2 }, 'E')).toEqual({ to: { x: 5, y: 2 }, edges: ['v:5,2'], wrapped: false, dir: 'E' });
    expect(step(b, { x: 4, y: 2 }, 'N')).toEqual({ to: { x: 4, y: 1 }, edges: ['h:4,2'], wrapped: false, dir: 'N' });
    expect(step(b, { x: 4, y: 2 }, 'W')!.to).toEqual({ x: 3, y: 2 });
    expect(step(b, { x: 4, y: 2 }, 'S')!.to).toEqual({ x: 4, y: 3 });
  });

  it('off the edge it wraps to the far end of the row or column, across two edges', () => {
    const b = board();
    const { minX, maxX, minY, maxY } = edgeOf(b);
    const sq = (x: number, y: number) => !!b.squares[`${x},${y}`];
    const row = Object.keys(b.squares)
      .map((k) => k.split(',').map(Number))
      .find(([x, y]) => x === minX && sq(maxX, y))!;
    const w = step(b, { x: row[0], y: row[1] }, 'W')!;
    expect(w).toMatchObject({ to: { x: maxX, y: row[1] }, wrapped: true, dir: 'W' });
    expect(w.edges).toEqual([edgeKeyOf({ x: row[0], y: row[1] }, 'W'), edgeKeyOf({ x: maxX, y: row[1] }, 'E')]);
    const col = Object.keys(b.squares)
      .map((k) => k.split(',').map(Number))
      .find(([x, y]) => y === minY && sq(x, maxY))!;
    const n = step(b, { x: col[0], y: col[1] }, 'N')!;
    expect(n).toMatchObject({ to: { x: col[0], y: maxY }, wrapped: true });
    expect(n.edges).toEqual([edgeKeyOf({ x: col[0], y: col[1] }, 'N'), edgeKeyOf({ x: col[0], y: maxY }, 'S')]);
  });

  it('a closed seam stops the wrap; a portal pair is its own seam and leads to the far portal', () => {
    const b = board();
    const { minX, maxX } = edgeOf(b);
    const row = Object.keys(b.squares)
      .map((k) => k.split(',').map(Number))
      .find(([x, y]) => x === minX && b.squares[`${maxX},${y}`])!;
    const from = { x: row[0], y: row[1] };
    expect(seamOf(b, from, 'W')).toBe('we');
    expect(seamOf(b, from, 'E')).toBe('we');
    expect(seamOf(b, from, 'N')).toBe('ns');
    expect(seamOf(b, from, 'S')).toBe('ns');
    b.closedSeams = ['we'];
    expect(step(b, from, 'W')).toBeNull();
    b.closedSeams = ['ns'];
    expect(step(b, from, 'W')).not.toBeNull();
    b.closedSeams = undefined;
    const far = { x: maxX, y: row[1] };
    const other = Object.keys(b.squares)
      .map((k) => k.split(',').map(Number))
      .find(([x]) => x === minX && row[1] !== undefined)!;
    void other;
    b.portals = [{ color: 'red', a: { pos: from, dir: 'N' }, b: { pos: far, dir: 'S' } }];
    expect(seamOf(b, from, 'N')).toBe('portal:red');
    expect(seamOf(b, far, 'S')).toBe('portal:red');
    expect(seamOf(b, from, 'W')).toBe('we');
    expect(seamOf(b, from, 'S')).toBe('ns');
    const minRowY = Math.min(
      ...Object.keys(b.squares)
        .map((k) => k.split(',').map(Number))
        .filter(([x]) => x === from.x)
        .map((p) => p[1]),
    );
    const top = { x: from.x, y: minRowY };
    b.portals = [{ color: 'red', a: { pos: top, dir: 'N' }, b: { pos: far, dir: 'E' } }];
    expect(seamOf(b, top, 'N')).toBe('portal:red');
    expect(seamOf(b, far, 'E')).toBe('portal:red');
    expect(seamOf(b, top, 'S')).toBe('ns');
    const t = step(b, top, 'N')!;
    expect(t).toMatchObject({ to: far, wrapped: true, dir: 'W' });
    expect(t.edges).toEqual([edgeKeyOf(top, 'N'), edgeKeyOf(far, 'E')]);
    expect(step(b, far, 'E')).toMatchObject({ to: top, wrapped: true, dir: 'S' });
    b.closedSeams = ['portal:red'];
    expect(step(b, top, 'N')).toBeNull();
    expect(step(b, far, 'E')).toBeNull();
  });

  it('neighbors lists every step, in N E S W order', () => {
    const b = board();
    const ns = neighbors(b, { x: 4, y: 2 });
    expect(ns.map((n) => n.dir)).toEqual(['N', 'E', 'S', 'W']);
    expect(ns.map((n) => n.step.to)).toEqual([
      { x: 4, y: 1 },
      { x: 5, y: 2 },
      { x: 4, y: 3 },
      { x: 3, y: 2 },
    ]);
    b.closedSeams = ['we', 'ns'];
    const { minX } = edgeOf(b);
    const row = Object.keys(b.squares)
      .map((k) => k.split(',').map(Number))
      .find(([x]) => x === minX)!;
    expect(neighbors(b, { x: row[0], y: row[1] }).map((n) => n.dir)).not.toContain('W');
  });

  it('onBoard is true for squares and false outside, including negatives', () => {
    const b = board();
    expect(onBoard(b, { x: 4, y: 2 })).toBe(true);
    expect(onBoard(b, { x: -1, y: 2 })).toBe(false);
    expect(onBoard(b, { x: 4, y: -1 })).toBe(false);
    expect(onBoard(b, { x: 500, y: 2 })).toBe(false);
    expect(onBoard(b, { x: 4, y: 500 })).toBe(false);
    const { maxX, maxY } = edgeOf(b);
    expect(onBoard(b, { x: maxX + 1, y: 0 })).toBe(false);
    expect(onBoard(b, { x: 0, y: maxY + 1 })).toBe(false);
    for (const k of Object.keys(b.squares)) {
      const [x, y] = k.split(',').map(Number);
      expect(onBoard(b, { x, y })).toBe(true);
    }
  });
});

void setup;

describe('onBoard on odd boards', () => {
  const board = (keys: string[]): BoardState => ({ width: 0, height: 0, squares: Object.fromEntries(keys.map((k) => [k, { sector: 0 }])), edges: {}, sectors: [], homes: {} });

  it('a hole inside the bounding box is off the board, and the box edge is exact', () => {
    const b = board(['0,0', '2,0', '0,2', '2,2']);
    expect(onBoard(b, { x: 2, y: 0 })).toBe(true);
    expect(onBoard(b, { x: 1, y: 1 })).toBe(false);
    expect(onBoard(b, { x: 3, y: 0 })).toBe(false);
    expect(onBoard(b, { x: 0, y: 3 })).toBe(false);
    expect(onBoard(b, { x: -1, y: 0 })).toBe(false);
    expect(onBoard(b, { x: 0, y: -1 })).toBe(false);
    expect(onBoard(b, { x: 2, y: 2 })).toBe(true);
  });

  it('negative or odd square keys use the slow lookup', () => {
    const b = board(['-1,0', '0,0', '1,1']);
    expect(onBoard(b, { x: -1, y: 0 })).toBe(true);
    expect(onBoard(b, { x: 1, y: 1 })).toBe(true);
    expect(onBoard(b, { x: 1, y: 0 })).toBe(false);
    expect(onBoard(b, { x: -2, y: 0 })).toBe(false);
  });
});
