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

/** Key of the edge on side `dir` of square `p`. */
export function edgeKeyOf(p: Pos, dir: Dir): string {
  switch (dir) {
    case 'N':
      return `h:${p.x},${p.y}`;
    case 'S':
      return `h:${p.x},${p.y + 1}`;
    case 'W':
      return `v:${p.x},${p.y}`;
    case 'E':
      return `v:${p.x + 1},${p.y}`;
  }
}

/** The two squares (possibly off-board) on either side of an edge. */
export function edgeSquares(key: string): [Pos, Pos] {
  const [t, rest] = key.split(':');
  const [x, y] = rest.split(',').map(Number);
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
  const [t, rest] = key.split(':');
  const [x, y] = rest.split(',').map(Number);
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

export function onBoard(board: BoardState, p: Pos): boolean {
  return !!board.squares[posKey(p)];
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

/** Geometric step from p in dir, following wrap-around. Does not check passability. */
export function step(board: BoardState, p: Pos, dir: Dir): Step | null {
  const d = DELTA[dir];
  const n = { x: p.x + d.x, y: p.y + d.y };
  const exit = edgeKeyOf(p, dir);
  if (onBoard(board, n)) return { to: n, edges: [exit], wrapped: false, dir };
  // through a portal: arrive at the matching portal, travelling away from it
  const far = portalExit(board, p, dir);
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
  const keys = [`h:${vx - 1},${vy}`, `h:${vx},${vy}`, `v:${vx},${vy - 1}`, `v:${vx},${vy}`];
  return keys.some((k) => {
    const e = board.edges[k];
    return e && e.kind !== 'open';
  });
}

function segIntersectsInterior(p1: Pos, p2: Pos, a: Pos, b: Pos): boolean {
  // proper intersection of segment p1p2 with segment ab excluding ab endpoints
  const d = (p2.x - p1.x) * (b.y - a.y) - (p2.y - p1.y) * (b.x - a.x);
  if (Math.abs(d) < 1e-12) return false; // parallel (line along a wall cannot happen between centres)
  const t = ((a.x - p1.x) * (b.y - a.y) - (a.y - p1.y) * (b.x - a.x)) / d;
  const u = ((a.x - p1.x) * (p2.y - p1.y) - (a.y - p1.y) * (p2.x - p1.x)) / d;
  const eps = 1e-9;
  return t > eps && t < 1 - eps && u > eps && u < 1 - eps;
}

function pointOnSegment(p: Pos, a: Pos, b: Pos): boolean {
  const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  if (Math.abs(cross) > 1e-9) return false;
  const dot = (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y);
  const len = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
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

function defaultEdgeBlocks(e: Edge) {
  return edgeBlocksLos(e);
}

function straightLos(board: BoardState, a: Pos, b: Pos, opts: LosOptions): boolean {
  const p1 = { x: a.x + 0.5, y: a.y + 0.5 };
  const p2 = { x: b.x + 0.5, y: b.y + 0.5 };
  const blocks = opts.edgeBlocks ?? defaultEdgeBlocks;
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x) + 1;
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y) + 1;
  // only edges inside the bounding box of the line can intersect it
  for (let x = minX; x <= maxX; x++)
    for (let y = minY; y <= maxY; y++) {
      if (x < maxX) {
        const e = board.edges[`h:${x},${y}`];
        if (e && blocks(e) && segIntersectsInterior(p1, p2, { x, y }, { x: x + 1, y })) return false;
      }
      if (y < maxY) {
        const e = board.edges[`v:${x},${y}`];
        if (e && blocks(e) && segIntersectsInterior(p1, p2, { x, y }, { x, y: y + 1 })) return false;
      }
    }
  for (let vx = minX; vx <= maxX; vx++)
    for (let vy = minY; vy <= maxY; vy++) {
      if (pointOnSegment({ x: vx, y: vy }, p1, p2) && isColumn(board, vx, vy)) return false;
    }
  if (opts.squareBlocks) {
    // any square strictly between a and b the line passes through
    const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 8;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = Math.floor(p1.x + (p2.x - p1.x) * t);
      const y = Math.floor(p1.y + (p2.y - p1.y) * t);
      const q = { x, y };
      if (samePos(q, a) || samePos(q, b)) continue;
      if (opts.squareBlocks(q)) return false;
    }
  }
  return true;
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
  const [e1, e2] = edgeSegment(key);
  const p1 = { x: a.x + 0.5, y: a.y + 0.5 };
  const p2 = { x: (e1.x + e2.x) / 2, y: (e1.y + e2.y) / 2 };
  const blocks = opts.edgeBlocks ?? defaultEdgeBlocks;
  const minX = Math.floor(Math.min(p1.x, p2.x));
  const maxX = Math.ceil(Math.max(p1.x, p2.x));
  const minY = Math.floor(Math.min(p1.y, p2.y));
  const maxY = Math.ceil(Math.max(p1.y, p2.y));
  for (let x = minX; x <= maxX; x++)
    for (let y = minY; y <= maxY; y++) {
      const h = board.edges[`h:${x},${y}`];
      if (h && h.key !== key && blocks(h) && segIntersectsInterior(p1, p2, { x, y }, { x: x + 1, y })) return false;
      const v = board.edges[`v:${x},${y}`];
      if (v && v.key !== key && blocks(v) && segIntersectsInterior(p1, p2, { x, y }, { x, y: y + 1 })) return false;
      if (pointOnSegment({ x, y }, p1, p2) && isColumn(board, x, y)) return false;
    }
  if (opts.squareBlocks) {
    const steps = Math.ceil(Math.max(Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y)) * 8);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const q = { x: Math.floor(p1.x + (p2.x - p1.x) * t), y: Math.floor(p1.y + (p2.y - p1.y) * t) };
      if (samePos(q, a) || samePos(q, s1) || samePos(q, s2)) continue;
      if (opts.squareBlocks(q)) return false;
    }
  }
  return true;
}

/** Line of sight from square a to square b (squares only). */
export function hasLos(board: BoardState, a: Pos, b: Pos, opts: LosOptions = {}): boolean {
  if (samePos(a, b)) return true;
  if (straightLos(board, a, b, opts)) return true;
  // through wrap-around/portals: along a row/column, crossing the wrap
  {
    const blocks = opts.edgeBlocks ?? defaultEdgeBlocks;
    for (const dir of ['N', 'E', 'S', 'W'] as Dir[]) {
      let p = a;
      let d: Dir = dir;
      let wrappedOnce = false;
      for (let guard = 0; guard < 40; guard++) {
        const s = step(board, p, d);
        if (!s) break;
        if (s.edges.some((k) => board.edges[k] && blocks(board.edges[k]))) break;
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
  return Object.keys(board.squares).map((k) => {
    const [x, y] = k.split(',').map(Number);
    return { x, y };
  });
}
