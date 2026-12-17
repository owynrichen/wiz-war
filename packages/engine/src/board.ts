import type { BoardState, Dir, Edge, EdgeKind, Portal, Pos, PlayerId, SectorPlacement } from './types.js';

export interface SectorData {
  id: string;
  color: string;
  side: 'A' | 'B';
  image: string;
  home: [number, number];
  treasureStarts: [number, number][];
  hWalls: EdgeKind[][];
  vWalls: EdgeKind[][];
}

export const SECTOR_SIZE = 5;

export const DELTA: Record<Dir, Pos> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};

export const OPPOSITE: Record<Dir, Dir> = { N: 'S', S: 'N', E: 'W', W: 'E' };
const CW: Record<Dir, Dir> = { N: 'E', E: 'S', S: 'W', W: 'N' };

export const posKey = (p: Pos) => `${p.x},${p.y}`;
export const samePos = (a: Pos, b: Pos) => a.x === b.x && a.y === b.y;

const H_KEYS = new Map<number, string>();
const V_KEYS = new Map<number, string>();
/** Interned `h:x,y` edge key (no string building on the line-of-sight hot path). */
function hKey(x: number, y: number): string {
  // Stryker disable next-line all: only an interning cache key: squares stay within +-1024, and a wrong key would need a collision that never occurs
  const n = (x + 1024) * 4096 + (y + 1024);
  let k = H_KEYS.get(n);
  // Stryker disable next-line all: a cache fill: skipping the lookup only rebuilds the same string
  if (k === undefined) H_KEYS.set(n, (k = `h:${x},${y}`));
  return k;
}
function vKey(x: number, y: number): string {
  // Stryker disable next-line all: only an interning cache key: squares stay within +-1024, and a wrong key would need a collision that never occurs
  const n = (x + 1024) * 4096 + (y + 1024);
  let k = V_KEYS.get(n);
  // Stryker disable next-line all: a cache fill: skipping the lookup only rebuilds the same string
  if (k === undefined) V_KEYS.set(n, (k = `v:${x},${y}`));
  return k;
}

/** Key of the edge on side `dir` of square `p`. */
export function edgeKeyOf(p: Pos, dir: Dir): string {
  switch (dir) {
    case 'N':
      return hKey(p.x, p.y);
    case 'S':
      return hKey(p.x, p.y + 1);
    case 'W':
      return vKey(p.x, p.y);
    case 'E':
      return vKey(p.x + 1, p.y);
  }
}

const PARSED = new Map<string, [string, number, number]>();
function parseEdge(key: string): [string, number, number] {
  let r = PARSED.get(key);
  // Stryker disable next-line all: a cache: reparsing gives the same result
  if (!r) {
    const [t, rest] = key.split(':');
    const [x, y] = rest.split(',').map(Number);
    r = [t, x, y];
    // Stryker disable next-line all: a cap on the parse cache, not a rule
    if (PARSED.size < 100_000) PARSED.set(key, r);
  }
  return r;
}

/** The two squares (possibly off-board) on either side of an edge. */
export function edgeSquares(key: string): [Pos, Pos] {
  const [t, x, y] = parseEdge(key);
  return t === 'h'
    ? [
        { x, y: y - 1 },
        { x, y },
      ]
    : [
        { x: x - 1, y },
        { x, y },
      ];
}

/** Segment endpoints of an edge in board coordinates (vertex grid). */
export function edgeSegment(key: string): [Pos, Pos] {
  const [t, x, y] = parseEdge(key);
  return t === 'h'
    ? [
        { x, y },
        { x: x + 1, y },
      ]
    : [
        { x, y },
        { x, y: y + 1 },
      ];
}

const RANK: Record<EdgeKind, number> = { open: 0, door: 1, wall: 2 };

function rotateLocal(p: Pos, rot: number): Pos {
  let { x, y } = p;
  for (let i = 0; i < rot; i++) [x, y] = [SECTOR_SIZE - 1 - y, x];
  return { x, y };
}
function rotateDir(d: Dir, rot: number): Dir {
  for (let i = 0; i < rot; i++) d = CW[d];
  return d;
}

export function layoutOrigins(n: number): Pos[] {
  if (n === 2)
    return [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
    ];
  if (n === 3)
    return [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 0, y: 5 },
    ];
  return [
    { x: 0, y: 0 },
    { x: 5, y: 0 },
    { x: 5, y: 5 },
    { x: 0, y: 5 },
  ];
}

export interface BuiltBoard {
  board: BoardState;
  treasureStarts: Record<PlayerId, Pos[]>;
}

export function sectorToBoard(pl: SectorPlacement, local: Pos): Pos {
  const r = rotateLocal(local, pl.rotation);
  return { x: pl.origin.x + r.x, y: pl.origin.y + r.y };
}

export function buildBoard(placements: SectorPlacement[], sectorDefs: SectorData[]): BuiltBoard {
  const squares: BoardState['squares'] = {};
  const edges: Record<string, Edge> = {};
  const homes: Record<PlayerId, Pos> = {};
  const treasureStarts: Record<PlayerId, Pos[]> = {};
  let width = 0;
  let height = 0;

  placements.forEach((pl, idx) => {
    const def = sectorDefs.find((s) => s.id === pl.sectorId);
    if (!def) throw new Error(`Unknown sector ${pl.sectorId}`);
    for (let y = 0; y < SECTOR_SIZE; y++)
      for (let x = 0; x < SECTOR_SIZE; x++) {
        const g = sectorToBoard(pl, { x, y });
        squares[posKey(g)] = { sector: idx };
        width = Math.max(width, g.x + 1);
        height = Math.max(height, g.y + 1);
        const sides: [Dir, EdgeKind][] = [
          ['N', def.hWalls[y][x]],
          ['S', def.hWalls[y + 1][x]],
          ['W', def.vWalls[y][x]],
          ['E', def.vWalls[y][x + 1]],
        ];
        for (const [d, kind] of sides) {
          const key = edgeKeyOf(g, rotateDir(d, pl.rotation));
          const prev = edges[key];
          if (!prev || RANK[kind] > RANK[prev.kind]) {
            edges[key] = {
              key,
              kind,
              cracks: 0,
              maxCracks: kind === 'wall' ? 5 : kind === 'door' ? 3 : null,
              homeOf: kind === 'door' ? pl.ownerId : undefined,
            };
          }
        }
      }
    homes[pl.ownerId] = sectorToBoard(pl, { x: def.home[0], y: def.home[1] });
    treasureStarts[pl.ownerId] = def.treasureStarts.map(([x, y]) => sectorToBoard(pl, { x, y }));
  });

  // Edges on the outside of the playing area are outer walls (indestructible) when walls.
  for (const e of Object.values(edges)) {
    const [a, b] = edgeSquares(e.key);
    if (!squares[posKey(a)] || !squares[posKey(b)]) {
      e.outer = true;
      if (e.kind !== 'open') e.maxCracks = null;
    }
  }
  const board: BoardState = { width, height, squares, edges, sectors: placements, homes };
  if (placements.length === 3) board.portals = lShapePortals();
  return { board, treasureStarts };
}

/**
 * The 3-player L layout (missing bottom-right quadrant) uses two portal pairs (4 markers):
 * the inner openings facing the missing quadrant connect to each other, and the two outer
 * openings that would otherwise wrap into them connect to each other.
 */
export function lShapePortals(): Portal[] {
  const mid = Math.floor(SECTOR_SIZE / 2);
  const S = SECTOR_SIZE;
  return [
    { color: 'purple', a: { pos: { x: S - 1, y: S + mid }, dir: 'E' }, b: { pos: { x: S + mid, y: S - 1 }, dir: 'S' } },
    { color: 'orange', a: { pos: { x: 0, y: S + mid }, dir: 'W' }, b: { pos: { x: S + mid, y: 0 }, dir: 'N' } },
  ];
}

interface Grid {
  w: number;
  h: number;
  cells: Uint8Array;
}
const GRIDS = new WeakMap<object, Grid>();

/** Squares never change after the board is built, so each squares record gets one occupancy grid. */
function gridOf(board: BoardState): Grid {
  let g = GRIDS.get(board.squares);
  if (g) return g;
  let w = 0;
  let h = 0;
  const pts: number[] = [];
  for (const k of Object.keys(board.squares)) {
    const i = k.indexOf(',');
    const x = Number(k.slice(0, i));
    const y = Number(k.slice(i + 1));
    pts.push(x, y);
    w = Math.max(w, x + 1);
    h = Math.max(h, y + 1);
  }
  const cells = new Uint8Array(w * h);
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i];
    const y = pts[i + 1];
    if (Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0) cells[y * w + x] = 1;
    else return slowGrid(board);
  }
  g = { w, h, cells };
  GRIDS.set(board.squares, g);
  return g;
}
const SLOW: Grid = { w: -1, h: -1, cells: new Uint8Array(0) };
function slowGrid(board: BoardState): Grid {
  GRIDS.set(board.squares, SLOW);
  return SLOW;
}

const SQUARE_LISTS = new WeakMap<object, readonly Pos[]>();

/** Every square on the board, in the squares record's key order (cached; do not mutate the result). */
export function boardSquares(board: BoardState): readonly Pos[] {
  let l = SQUARE_LISTS.get(board.squares);
  if (!l) {
    l = Object.keys(board.squares).map((k) => {
      const [x, y] = k.split(',').map(Number);
      return Object.freeze({ x, y });
    });
    SQUARE_LISTS.set(board.squares, l);
  }
  return l;
}

export function onBoard(board: BoardState, p: Pos): boolean {
  const g = gridOf(board);
  if (g === SLOW) return !!board.squares[posKey(p)];
  const { x, y } = p;
  if (!(x >= 0 && y >= 0 && x < g.w && y < g.h)) return false;
  return g.cells[y * g.w + x] === 1;
}

export function getEdge(board: BoardState, key: string): Edge | undefined {
  return board.edges[key];
}

export interface Step {
  to: Pos;
  /** edges crossed (1 normally, 2 on wrap-around or through a portal) */
  edges: string[];
  wrapped: boolean;
  /** direction of travel after the step (changes when passing through a portal) */
  dir: Dir;
}

/** Portal reached by stepping off `p` in `dir`, if any: returns the far end. */
function portalExit(board: BoardState, p: Pos, dir: Dir) {
  for (const pt of board.portals ?? []) {
    if (samePos(pt.a.pos, p) && pt.a.dir === dir) return pt.b;
    if (samePos(pt.b.pos, p) && pt.b.dir === dir) return pt.a;
  }
  return null;
}

/** The seam a step off the board crosses: a portal pair ('portal:<color>'), or the west-east ('we') or north-south
 * ('ns') wrap (Classic Grimoire Abolish Portals, specs/019 §2.3). */
export function seamOf(board: BoardState, p: Pos, dir: Dir): string {
  for (const pt of board.portals ?? []) if ((samePos(pt.a.pos, p) && pt.a.dir === dir) || (samePos(pt.b.pos, p) && pt.b.dir === dir)) return `portal:${pt.color}`;
  return dir === 'E' || dir === 'W' ? 'we' : 'ns';
}

/** Geometric step from p in dir, following wrap-around. Does not check passability. */
export function step(board: BoardState, p: Pos, dir: Dir): Step | null {
  const d = DELTA[dir];
  const n = { x: p.x + d.x, y: p.y + d.y };
  const exit = edgeKeyOf(p, dir);
  if (onBoard(board, n)) return { to: n, edges: [exit], wrapped: false, dir };
  // through a portal: arrive at the matching portal, travelling away from it
  const far = portalExit(board, p, dir);
  if (board.closedSeams && board.closedSeams.includes(seamOf(board, p, dir))) return null;
  if (far) return { to: { ...far.pos }, edges: [exit, edgeKeyOf(far.pos, far.dir)], wrapped: true, dir: OPPOSITE[far.dir] };
  // wrap: walk the opposite way to the far end of the row/column
  let q = { ...p };
  for (;;) {
    const back = { x: q.x - d.x, y: q.y - d.y };
    if (!onBoard(board, back)) break;
    q = back;
  }
  if (samePos(q, p)) return null;
  return { to: q, edges: [exit, edgeKeyOf(q, OPPOSITE[dir])], wrapped: true, dir };
}

/** Squares connected to p (orthogonal steps incl. wrap), ignoring walls. */
export function neighbors(board: BoardState, p: Pos): { dir: Dir; step: Step }[] {
  const out: { dir: Dir; step: Step }[] = [];
  for (const dir of ['N', 'E', 'S', 'W'] as Dir[]) {
    const s = step(board, p, dir);
    if (s) out.push({ dir, step: s });
  }
  return out;
}

export function isColumn(board: BoardState, vx: number, vy: number): boolean {
  const E = board.edges;
  let e = E[hKey(vx - 1, vy)];
  if (e && e.kind !== 'open') return true;
  e = E[hKey(vx, vy)];
  if (e && e.kind !== 'open') return true;
  e = E[vKey(vx, vy - 1)];
  if (e && e.kind !== 'open') return true;
  e = E[vKey(vx, vy)];
  return !!e && e.kind !== 'open';
}

/** Proper intersection of segment (p1x,p1y)-(p2x,p2y) with segment (ax,ay)-(bx,by), excluding the latter's endpoints. */
function segIntersectsInterior(p1x: number, p1y: number, p2x: number, p2y: number, ax: number, ay: number, bx: number, by: number): boolean {
  const d = (p2x - p1x) * (by - ay) - (p2y - p1y) * (bx - ax);
  if (Math.abs(d) < 1e-12) return false; // parallel (line along a wall cannot happen between centres)
  const t = ((ax - p1x) * (by - ay) - (ay - p1y) * (bx - ax)) / d;
  const u = ((ax - p1x) * (p2y - p1y) - (ay - p1y) * (p2x - p1x)) / d;
  const eps = 1e-9;
  return t > eps && t < 1 - eps && u > eps && u < 1 - eps;
}

/** Point (px,py) strictly inside segment (ax,ay)-(bx,by). */
function pointOnSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): boolean {
  const cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  if (Math.abs(cross) > 1e-9) return false;
  const dot = (px - ax) * (bx - ax) + (py - ay) * (by - ay);
  const len = (bx - ax) ** 2 + (by - ay) ** 2;
  return dot > 1e-9 && dot < len - 1e-9;
}

export interface LosOptions {
  /** extra predicate: edge blocks LOS */
  edgeBlocks?: (e: Edge) => boolean;
  /** square blocks LOS (objects that fill the square) */
  squareBlocks?: (p: Pos) => boolean;
}

/** Whether an edge blocks line of sight: walls, closed doors and Walls of Fire do; doors held open don't. */
export function edgeBlocksLos(e: Edge): boolean {
  if (e.overlay) return true;
  if (e.kind === 'door') return !e.heldBy;
  return e.kind !== 'open';
}

function straightLos(board: BoardState, a: Pos, b: Pos, opts: LosOptions): boolean {
  const p1x = a.x + 0.5;
  const p1y = a.y + 0.5;
  const p2x = b.x + 0.5;
  const p2y = b.y + 0.5;
  const blocks = opts.edgeBlocks ?? edgeBlocksLos;
  const E = board.edges;
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x) + 1;
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y) + 1;
  // only edges inside the bounding box of the line can intersect it
  for (let x = minX; x <= maxX; x++)
    for (let y = minY; y <= maxY; y++) {
      if (x < maxX && segIntersectsInterior(p1x, p1y, p2x, p2y, x, y, x + 1, y)) {
        const e = E[hKey(x, y)];
        if (e && blocks(e)) return false;
      }
      if (y < maxY && segIntersectsInterior(p1x, p1y, p2x, p2y, x, y, x, y + 1)) {
        const e = E[vKey(x, y)];
        if (e && blocks(e)) return false;
      }
    }
  for (let vx = minX; vx <= maxX; vx++)
    for (let vy = minY; vy <= maxY; vy++) {
      if (pointOnSegment(vx, vy, p1x, p1y, p2x, p2y) && isColumn(board, vx, vy)) return false;
    }
  if (opts.squareBlocks) return !lineSquaresBlocked(p1x, p1y, p2x, p2y, Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 8, opts.squareBlocks, a, b, null);
  return true;
}

/** Any square the sampled line passes through (other than the skipped ones) blocks it. Repeated samples of one square are checked once. */
function lineSquaresBlocked(p1x: number, p1y: number, p2x: number, p2y: number, steps: number, squareBlocks: (p: Pos) => boolean, s1: Pos, s2: Pos, s3: Pos | null): boolean {
  let lx = NaN;
  let ly = NaN;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = Math.floor(p1x + (p2x - p1x) * t);
    const y = Math.floor(p1y + (p2y - p1y) * t);
    if (x === lx && y === ly) continue;
    lx = x;
    ly = y;
    if ((x === s1.x && y === s1.y) || (x === s2.x && y === s2.y) || (s3 && x === s3.x && y === s3.y)) continue;
    if (squareBlocks({ x, y })) return true;
  }
  return false;
}

/**
 * Line of sight from the centre of square `a` to the centre of edge `key` (FAQ: you need LOS to the
 * centre of a wall or door to target it). Walls running alongside the viewer's own row or column are
 * only visible up to 3 squares away; past that the columns interfere (FAQ v1.1).
 */
export function edgeLos(board: BoardState, a: Pos, key: string, opts: LosOptions = {}): boolean {
  const [s1, s2] = edgeSquares(key);
  if (samePos(a, s1) || samePos(a, s2)) return true;
  const horizontal = key.startsWith('h:');
  // a wall alongside the viewer's own corridor
  if (horizontal ? s1.y === a.y || s2.y === a.y : s1.x === a.x || s2.x === a.x) {
    if (Math.abs(horizontal ? s1.x - a.x : s1.y - a.y) > 3) return false;
  }
  const [t, ex, ey] = parseEdge(key);
  const p1x = a.x + 0.5;
  const p1y = a.y + 0.5;
  // centre of the edge's segment
  const p2x = t === 'h' ? (ex + ex + 1) / 2 : (ex + ex) / 2;
  const p2y = t === 'h' ? (ey + ey) / 2 : (ey + ey + 1) / 2;
  const blocks = opts.edgeBlocks ?? edgeBlocksLos;
  const E = board.edges;
  const minX = Math.floor(Math.min(p1x, p2x));
  const maxX = Math.ceil(Math.max(p1x, p2x));
  const minY = Math.floor(Math.min(p1y, p2y));
  const maxY = Math.ceil(Math.max(p1y, p2y));
  for (let x = minX; x <= maxX; x++)
    for (let y = minY; y <= maxY; y++) {
      if (segIntersectsInterior(p1x, p1y, p2x, p2y, x, y, x + 1, y)) {
        const h = E[hKey(x, y)];
        if (h && h.key !== key && blocks(h)) return false;
      }
      if (segIntersectsInterior(p1x, p1y, p2x, p2y, x, y, x, y + 1)) {
        const v = E[vKey(x, y)];
        if (v && v.key !== key && blocks(v)) return false;
      }
      if (pointOnSegment(x, y, p1x, p1y, p2x, p2y) && isColumn(board, x, y)) return false;
    }
  if (opts.squareBlocks) return !lineSquaresBlocked(p1x, p1y, p2x, p2y, Math.ceil(Math.max(Math.abs(p2x - p1x), Math.abs(p2y - p1y)) * 8), opts.squareBlocks, a, s1, s2);
  return true;
}

/** Line of sight from square a to square b (squares only). */
export function hasLos(board: BoardState, a: Pos, b: Pos, opts: LosOptions = {}): boolean {
  if (samePos(a, b)) return true;
  if (straightLos(board, a, b, opts)) return true;
  // through wrap-around/portals: along a row/column, crossing the wrap
  {
    const blocks = opts.edgeBlocks ?? edgeBlocksLos;
    for (const dir of ['N', 'E', 'S', 'W'] as Dir[]) {
      let p = a;
      let d: Dir = dir;
      let wrappedOnce = false;
      for (let guard = 0; guard < 40; guard++) {
        const s = step(board, p, d);
        if (!s) break;
        let blocked = false;
        for (const k of s.edges) {
          const e = board.edges[k];
          if (e && blocks(e)) {
            blocked = true;
            break;
          }
        }
        if (blocked) break;
        if (s.wrapped) {
          if (wrappedOnce) break;
          wrappedOnce = true;
        }
        p = s.to;
        d = s.dir;
        if (samePos(p, b)) {
          if (wrappedOnce) return true;
          break;
        }
        if (opts.squareBlocks?.(p)) break;
      }
    }
  }
  return false;
}

/** All squares in LOS from a. */
export function losSquares(board: BoardState, a: Pos, opts: LosOptions = {}): Pos[] {
  return Object.keys(board.squares)
    .map((k) => {
      const [x, y] = k.split(',').map(Number);
      return { x, y };
    })
    .filter((p) => hasLos(board, a, p, opts));
}

/** Same square or orthogonally adjacent (sharing a border line), including across wrap edges.
 * Per the FAQ errata, squares are never diagonally adjacent. */
export function isAdjacentSquare(board: BoardState, a: Pos, b: Pos): boolean {
  if (samePos(a, b)) return true;
  return neighbors(board, a).some((n) => samePos(n.step.to, b));
}

/** Chebyshev distance (ignoring wrap). */
export function distance(a: Pos, b: Pos): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

/** Manhattan distance */
export function manhattan(a: Pos, b: Pos): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function allSquares(board: BoardState): Pos[] {
  return boardSquares(board).map(({ x, y }) => ({ x, y }));
}
