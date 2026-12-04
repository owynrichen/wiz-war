// Pure camera framing for the 3D board (wiz-war-8ew.44): which table points a view must show, and the camera
// pose that fits them to the viewport. No three.js here, so it is cheap to unit test.

import { pilePlacement } from './pileLayout';

export type V3 = [number, number, number];
export interface Pose {
  pos: V3;
  target: V3;
}
interface BoardSize {
  width: number;
  height: number;
}
type Side = 'N' | 'S' | 'W' | 'E';

/** Table card width and how far a card's footprint reaches (mirrors Board3D's play area). */
export const CARD_W = 0.93;
const CARD_REACH = (CARD_W * 1052) / 670 / 2 + 0.1;
/** Cards in play sit this far out from the board edge (Board3D playAreaSlots). */
const PLAY_OUT = 1.05;

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => mul(a, 1 / (Math.hypot(...a) || 1));

/** The board side nearest a home (as playAreaSlots picks it). */
export function sideOf(board: BoardSize, home: { x: number; y: number }): Side {
  const c = { x: home.x + 0.5, z: home.y + 0.5 };
  const d = { N: c.z, S: board.height - c.z, W: c.x, E: board.width - c.x };
  return (Object.keys(d) as Side[]).reduce((a, b) => (d[b] < d[a] ? b : a));
}

/** Unit vector pointing out from the board on a side. */
export function sideOut(side: Side): V3 {
  return side === 'N' ? [0, 0, -1] : side === 'S' ? [0, 0, 1] : side === 'W' ? [-1, 0, 0] : [1, 0, 0];
}

/**
 * Corners of a player's play area (life dial plus `cards` cards laid along the board edge by their home), with
 * room for at least a few cards so the framing doesn't jump each time one is played.
 */
export function playAreaPoints(board: BoardSize, home: { x: number; y: number }, cards: number): V3[] {
  const n = Math.max(cards + 1, 4);
  const side = sideOf(board, home);
  const c = { x: home.x + 0.5, z: home.y + 0.5 };
  const half = ((n - 1) / 2) * (CARD_W + 0.08) + CARD_W / 2;
  const near = PLAY_OUT - CARD_REACH;
  const far = PLAY_OUT + CARD_REACH;
  const pts: V3[] = [];
  for (const out of [near, far])
    for (const along of [-half, half]) {
      if (side === 'N') pts.push([c.x + along, 0, -out]);
      else if (side === 'S') pts.push([c.x + along, 0, board.height + out]);
      else if (side === 'W') pts.push([-out, 0, c.z + along]);
      else pts.push([board.width + out, 0, c.z + along]);
    }
  // the dial and cards stand a little proud of the table
  return pts.flatMap((p) => [p, [p[0], 0.35, p[2]] as V3]);
}

export interface FramePlayer {
  id: string;
  home: { x: number; y: number } | null;
  pos: { x: number; y: number } | null;
  cards: number;
}

/** Every point the Top and Angled views must show: the board, every play area and life dial, and the card piles. */
export function tablePoints(board: BoardSize, players: FramePlayer[]): V3[] {
  const pts: V3[] = [
    [0, 0, 0],
    [board.width, 0, 0],
    [0, 0, board.height],
    [board.width, 0, board.height],
    // the walls stand up from the board
    [0, 0.6, 0],
    [board.width, 0.6, 0],
    [0, 0.6, board.height],
    [board.width, 0.6, board.height],
  ];
  const homes = players.flatMap((p) => (p.home ? [p.home] : []));
  for (const p of players) if (p.home) pts.push(...playAreaPoints(board, p.home, p.cards));
  const { deck, discard } = pilePlacement(board, homes);
  for (const at of [deck, discard])
    for (const [dx, dz] of [
      [-0.5, -0.8],
      [0.5, -0.8],
      [-0.5, 0.8],
      [0.5, 0.8],
    ])
      pts.push([at[0] + dx, 0.1, at[2] + dz]);
  return pts;
}

/** Points for one player's view: their wizard (with a little room around) and their play area. */
export function playerPoints(board: BoardSize, p: FramePlayer): V3[] {
  const pts: V3[] = p.home ? playAreaPoints(board, p.home, p.cards) : [];
  if (p.pos)
    for (const [dx, dz] of [
      [-0.5, -0.5],
      [1.5, -0.5],
      [-0.5, 1.5],
      [1.5, 1.5],
    ])
      pts.push([p.pos.x + dx, 0, p.pos.y + dz], [p.pos.x + dx, 1, p.pos.y + dz]);
  return pts.length ? pts : tablePoints(board, [p]);
}

/** Directions from the target towards the camera for the presets. */
export const TOP_DIR: V3 = norm([0, 1, 0.02]);
export const ANGLE_DIR: V3 = norm([0, 0.9, 0.8]);

/** Camera axes for a view direction (`dir` points from the target to the camera). */
function axes(dir: V3) {
  const f = norm(dir);
  const right = norm(cross([0, 1, 0], f));
  const up = cross(f, right);
  return { f, right, up };
}

/** Slide a point along the view axis onto the table (y = 0): the picture doesn't change, the orbit pivot does. */
function toGround(t: V3, f: V3): V3 {
  return f[1] > 0.05 ? sub(t, mul(f, t[1] / f[1])) : [t[0], 0, t[2]];
}

/**
 * The camera pose looking along -`dir` that fits every point in the viewport (vertical field of view `fovDeg`,
 * width/height `aspect`), leaving `margin` (fraction of each half-extent) free at the edges, and the bottom
 * `inset` (fraction of the height, e.g. where the hand of cards covers the board) and top `insetTop` (the
 * camera bar) clear too.
 */
export function fitPose(points: V3[], dir: V3, fovDeg: number, aspect: number, margin = 0.06, inset = 0, insetTop = 0): Pose {
  const { f, right, up } = axes(dir);
  const full = Math.tan((fovDeg * Math.PI) / 360);
  const b = Math.min(0.45, Math.max(0, inset));
  const top = Math.min(0.25, Math.max(0, insetTop));
  const tanV = full * (1 - b - top) * (1 - margin);
  const tanH = tanV * aspect;
  const distance = (target: V3) => {
    let d = 0.1;
    for (const p of points) {
      const r = sub(p, target);
      const depthOff = dot(r, f);
      d = Math.max(d, depthOff + Math.abs(dot(r, right)) / tanH, depthOff + Math.abs(dot(r, up)) / tanV);
    }
    return d;
  };
  let target: V3 = toGround(mul(points.reduce(add, [0, 0, 0]), 1 / Math.max(1, points.length)), f);
  for (let pass = 0; pass < 5; pass++) {
    const d = distance(target);
    // re-centre: shift the target so the projected extents are balanced, then fit again
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of points) {
      const r = sub(p, target);
      const depth = d - dot(r, f);
      const x = dot(r, right) / depth;
      const y = dot(r, up) / depth;
      [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
    }
    const mx = ((x0 + x1) / 2) * d;
    const my = ((y0 + y1) / 2) * d;
    if (Math.abs(mx) < 1e-3 && Math.abs(my) < 1e-3) break;
    target = toGround(add(target, add(mul(right, mx), mul(up, my))), f);
  }
  const d = distance(target);
  // drop the camera so the picture sits in the free space above the inset
  if (b !== top) target = toGround(sub(target, mul(up, full * (b - top) * d)), f);
  return { pos: add(target, mul(f, d)), target };
}

/** Project a world point for a pose; returns normalised device coordinates (-1..1 inside the view). */
export function project(p: V3, pose: Pose, fovDeg: number, aspect: number): { x: number; y: number } {
  const { f, right, up } = axes(sub(pose.pos, pose.target));
  const r = sub(p, pose.pos);
  const depth = -dot(r, f);
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  return { x: dot(r, right) / depth / (tanV * aspect), y: dot(r, up) / depth / tanV };
}

/** The view direction for a player's view: from behind their play area, looking in across it to the board. */
export function playerDir(board: BoardSize, home: { x: number; y: number } | null): V3 {
  if (!home) return ANGLE_DIR;
  const o = sideOut(sideOf(board, home));
  return norm([o[0] * 0.75, 1, o[2] * 0.75 + (o[0] ? 0.15 : 0)]);
}

/** Pan bounds: the target may roam the table around the board, never far enough to lose it. */
export function panBounds(board: BoardSize, pad = 3) {
  return { x0: -pad, x1: board.width + pad, z0: -pad, z1: board.height + pad };
}

export function clampTarget(t: V3, b: ReturnType<typeof panBounds>): V3 {
  return [Math.min(b.x1, Math.max(b.x0, t[0])), t[1], Math.min(b.z1, Math.max(b.z0, t[2]))];
}

/**
 * A cinematic replay pose for a caster -> target line: beside the line, a little above, both in frame.
 */
export function cinematicPose(from: V3, to: V3, fovDeg: number, aspect: number, inset = 0, insetTop = 0): Pose {
  const line = sub(to, from);
  const flat = norm([line[0], 0, line[2]]);
  const side: V3 = Math.hypot(line[0], line[2]) < 0.01 ? [0, 0, 1] : [-flat[2], 0, flat[0]];
  // a low three-quarter view: behind the caster's shoulder and off to the side
  const dir = norm(add(add(mul(side, 0.8), mul(flat, -0.45)), [0, 0.65, 0]));
  const pts: V3[] = [from, to, add(from, [0, 1, 0]), add(to, [0, 1, 0])].flatMap((p) => [add(p, [0.6, 0, 0.6]), add(p, [-0.6, 0, -0.6])]);
  return fitPose(pts, dir, fovDeg, aspect, 0.15, inset, insetTop);
}

// ---------------------------------------------------------------------------
// First person (wiz-war-8ew.45): the view from a chibi wizard's eyes

/** Eye height of a chibi wizard figure, in squares. */
export const EYE_H = 0.62;
/** Resting pitch (a little down, so the squares around the wizard show) and how far the player may look. */
export const FP_PITCH = -0.5;
export const PITCH_MIN = -1.1;
export const PITCH_MAX = 0.5;

export const clampPitch = (p: number) => Math.min(PITCH_MAX, Math.max(PITCH_MIN, p));

/** Yaw (radians, as a wizard figure turns: facing +z at 0, +x at pi/2) of a board direction (dx, dy squares). */
export const yawOf = (dx: number, dy: number) => Math.atan2(dx, dy);

/**
 * Which way a first-person view faces: the way the wizard last moved, or the nearest opponent, or down the
 * board (+y) with neither.
 */
export function facingYaw(at: { x: number; y: number }, lastStep: { dx: number; dy: number } | null, opponents: { x: number; y: number }[]): number {
  if (lastStep && (lastStep.dx || lastStep.dy)) return yawOf(lastStep.dx, lastStep.dy);
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (const o of opponents) {
    const d = Math.hypot(o.x - at.x, o.y - at.y);
    if (d > 0 && d < bestD) [best, bestD] = [o, d];
  }
  return best ? yawOf(best.x - at.x, best.y - at.y) : 0;
}

/** The eye pose standing at `at` (world x, z of the figure), looking along `yaw` and `pitch` (clamped). */
export function eyePose(at: V3, yaw: number, pitch: number): Pose {
  const p = clampPitch(pitch);
  const pos: V3 = [at[0], EYE_H, at[2]];
  return { pos, target: add(pos, [Math.sin(yaw) * Math.cos(p), Math.sin(p), Math.cos(yaw) * Math.cos(p)]) };
}

/** Shortest signed turn from angle `a` to `b`. */
export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
