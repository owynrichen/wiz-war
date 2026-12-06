// Rotate Sector's board animation (wiz-war-txh.10): when a sector turns, the engine state is already the new layout;
// both boards draw that layout turned back to the old one and ease it round to rest. One spin plays at a time, shared
// by the 3D board (driven by the scene clock, so replays' slow motion and the animation speed setting apply) and the
// 2D board (CSS, timed from the same numbers). While a spin plays, board clicks are ignored so nothing can act on a
// square that is still moving. Kept free of three.js so the 2D board and tests can use it.
import { useSyncExternalStore } from 'react';
import { edgeSquares, SECTOR_SIZE, type GameEvent, type GameView, type Pos } from '@wizwar/engine';
import { prefersReducedMotion } from './ui/motion';
import { ANIM_SPEED, getSetting } from './settings';

/** Seconds of the full spin: lift, turn, settle. */
export const SPIN_SECS = 1.6;
/** Seconds of the reduced-motion crossfade. */
export const FADE_SECS = 0.3;
/** How high the sector lifts while it turns (board units). */
export const SPIN_LIFT = 0.16;

export interface Spin {
  /** the log event that turned it */
  seq: number;
  sector: number;
  origin: Pos;
  /** signed quarter turns, clockwise seen from above: 1, 2 or -1 (three clockwise turns read as one back) */
  quarters: number;
  /** a crossfade instead of a turn */
  fade: boolean;
  /** 0 to 1 (the 3D board advances it each frame; the 2D board's CSS runs on its own) */
  t: number;
}

let spin: Spin | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** ?debug3d: each spin's start, frames and end, for the browser tests (e2e/rotate-sector.mjs). */
interface SpinRecord {
  seq: number;
  sector: number;
  quarters: number;
  fade: boolean;
  start: number;
  frames: number;
  end?: number;
}
const debug = typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug3d');
const history: SpinRecord[] = debug ? ((window as unknown as { __wizwarSpins: SpinRecord[] }).__wizwarSpins = []) : [];
const record = (s: Spin) => debug && history.push({ seq: s.seq, sector: s.sector, quarters: s.quarters, fade: s.fade, start: performance.now(), frames: 0 });

/** The spin playing now, if any. */
export const currentSpin = () => spin;
/** True while a sector is turning: board clicks wait for it. */
export const spinning = () => !!spin;

export function useSpin(): Spin | null {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => spin,
    () => null,
  );
}

/** The spin a log event starts (null if it doesn't turn a sector). */
export function spinFor(view: GameView, ev: GameEvent, fade = prefersReducedMotion()): Spin | null {
  if (ev.type !== 'rotate' || typeof ev.data?.sector !== 'number' || typeof ev.data?.rot !== 'number') return null;
  const sec = view.board.sectors[ev.data.sector];
  const rot = ((ev.data.rot % 4) + 4) % 4;
  if (!sec || !rot) return null;
  return { seq: ev.seq, sector: ev.data.sector, origin: { ...sec.origin }, quarters: rot === 3 ? -1 : rot, fade, t: 0 };
}

/** Starts (or restarts, for a replay) a spin. */
export function startSpin(s: Spin) {
  spin = s;
  record(s);
  emit();
}

/** Starts the spin of any new rotate event in the log; call while rendering a board (idempotent). */
export function noteSpins(view: GameView, seen: { current: number }) {
  const last = view.log.length ? view.log[view.log.length - 1].seq : -1;
  if (last < seen.current) seen.current = last;
  if (last === seen.current) return;
  const fresh = view.log.filter((e) => e.seq > seen.current);
  seen.current = last;
  for (const e of fresh) {
    const s = spinFor(view, e);
    if (s && spin?.seq !== s.seq) {
      // started during render: the pieces read it from their effects and frames, and subscribers update after
      spin = s;
      record(s);
      queueMicrotask(emit);
    }
  }
}

/** Ends the spin (only the given one, if a newer one has started since). */
export function endSpin(seq?: number) {
  if (!spin || (seq !== undefined && spin.seq !== seq)) return;
  if (debug) history.at(-1)!.end = performance.now();
  spin = null;
  emit();
}

/** Seconds the spin lasts on the wall clock (the 2D board; the 3D board's clock applies its own speed). */
export function spinMs(s: Spin, speed = ANIM_SPEED[getSetting('gameplay.animSpeed')] ?? 1) {
  return ((s.fade ? FADE_SECS : SPIN_SECS) * 1000) / speed;
}

/** Advances the spin by `dt` scene seconds; ends it when it is done. */
export function advanceSpin(dt: number) {
  if (!spin) return;
  if (debug) history.at(-1)!.frames++;
  spin.t = Math.min(1, spin.t + dt / (spin.fade ? FADE_SECS : SPIN_SECS));
  if (spin.t >= 1) endSpin();
}

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/**
 * The sector's pose at progress t: the yaw still to go (radians, about +Y in board space; at t = 0 it shows the old
 * layout, at 1 the new) and how high it is lifted. It lifts, turns, then settles.
 */
export function spinPose(t: number, quarters: number): { yaw: number; lift: number } {
  const turn = ease((t - 0.18) / 0.64);
  const lift = SPIN_LIFT * (t < 0.18 ? ease(t / 0.18) : t > 0.82 ? 1 - ease((t - 0.82) / 0.18) : 1);
  return { yaw: ((quarters * Math.PI) / 2) * (1 - turn), lift };
}

/** The sector's centre (board units). */
export const spinCentre = (s: Spin): [number, number] => [s.origin.x + SECTOR_SIZE / 2, s.origin.y + SECTOR_SIZE / 2];

export const inSector = (s: Spin, p: Pos) => p.x >= s.origin.x && p.x < s.origin.x + SECTOR_SIZE && p.y >= s.origin.y && p.y < s.origin.y + SECTOR_SIZE;

/** A border between two squares of the turning sector (the borders around it stay put). */
export const edgeInSector = (s: Spin, key: string) => edgeSquares(key).every((p) => inSector(s, p));

/** A column point strictly inside the sector (the ones on its border stay put). */
export const columnInSector = (s: Spin, x: number, y: number) => x > s.origin.x && x < s.origin.x + SECTOR_SIZE && y > s.origin.y && y < s.origin.y + SECTOR_SIZE;

/** A position in board units (x, z) that turns with the sector. */
export const pointInSector = (s: Spin, x: number, z: number) => inSector(s, { x: Math.floor(x), y: Math.floor(z) });
