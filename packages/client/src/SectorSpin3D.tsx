// Rotate Sector on the 3D board (wiz-war-txh.10, sectorSpin.ts): the turning sector's tile, walls, columns, doors and
// pieces each sit in a Spun group, which the spin swings from the old layout to the new about the sector's centre,
// lifting a little as it goes. Transforms only: no new materials or lights, so nothing recompiles (LightBudget,
// ShaderWarmup). The spin runs on the scene clock, so replays' slow motion and the animation speed apply.
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { SECTOR_SIZE } from '@wizwar/engine';
import { advanceSpin, currentSpin, inSector, spinCentre, startSpin, spinFor, type Spin } from './sectorSpin';
import { onReplayFx } from './Camera3D';
import { WALL_H } from './Walls3D';

const debug = typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug3d');
interface SpinRecord {
  seq: number;
  sector: number;
  quarters: number;
  fade: boolean;
  start: number;
  frames: number;
  end?: number;
}

/** Advances the spin each frame; mount once, before the pieces, in the board's canvas. Replays turn it again. */
export function SpinDriver() {
  const last = useRef<Spin | null>(null);
  useFrame((_, dt) => {
    const s = currentSpin();
    if (debug) {
      // ?debug3d: each spin's start, frames and end, for the browser tests (e2e/rotate-sector.mjs)
      const log = ((window as unknown as { __wizwarSpins?: SpinRecord[] }).__wizwarSpins ??= []);
      if (s !== last.current) {
        if (last.current && log.length) log[log.length - 1].end = performance.now();
        if (s) log.push({ seq: s.seq, sector: s.sector, quarters: s.quarters, fade: s.fade, start: performance.now(), frames: 0 });
      }
      if (s) log[log.length - 1].frames++;
    }
    last.current = s;
    advanceSpin(Math.min(dt, 0.1));
  });
  useEffect(
    () =>
      onReplayFx((view, events) => {
        for (const e of events) {
          const s = spinFor(view, e);
          if (s) startSpin(s);
        }
      }),
    [],
  );
  return null;
}

/** Applies the spin's pose to a group (identity when it isn't turning). Exported for the Library's sample. */
export function poseGroup(g: THREE.Group, s: Spin | null, centre: [number, number], t?: number) {
  if (!s || s.fade) {
    g.position.set(0, 0, 0);
    g.rotation.set(0, 0, 0);
    return;
  }
  const { yaw, lift } = spinPose(t ?? s.t, s.quarters);
  const [cx, cz] = centre;
  const c = Math.cos(yaw);
  const sn = Math.sin(yaw);
  // rotate about (cx, cz): p' = R (p - c) + c, so the group sits at c - R c
  g.position.set(cx - (cx * c + cz * sn), lift, cz - (-cx * sn + cz * c));
  g.rotation.set(0, yaw, 0);
}

/** A group that turns with the spinning sector when `inside` says its content is on it. */
export function Spun({ inside, children }: { inside: (s: Spin) => boolean; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const moved = useRef(false);
  const test = useRef(inside);
  test.current = inside;
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const s = currentSpin();
    const on = !!s && !s.fade && test.current(s);
    if (!on && !moved.current) return;
    poseGroup(g, on ? s : null, s ? spinCentre(s) : [0, 0]);
    moved.current = on;
  });
  return <group ref={ref}>{children}</group>;
}

/** Reduced motion: a dark veil over the sector that clears quickly, a crossfade to the new layout. */
export function SpinVeil() {
  const mesh = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    const s = currentSpin();
    const m = mesh.current;
    if (!m || !mat.current) return;
    m.visible = !!s?.fade;
    if (!s?.fade) return;
    const [cx, cz] = spinCentre(s);
    m.position.set(cx, WALL_H + 0.05, cz);
    mat.current.opacity = 0.85 * (1 - s.t);
  });
  return (
    <mesh ref={mesh} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={5}>
      <planeGeometry args={[SECTOR_SIZE, SECTOR_SIZE]} />
      {/* the same basic transparent material as the square highlights, so it shares their shader program */}
      <meshBasicMaterial ref={mat} color="#120d09" transparent opacity={0} depthWrite={false} />
    </mesh>
  );
}

// the 3D-only parts, kept out of the 2D app's first chunk

/** How high the sector lifts while it turns (board units). */
export const SPIN_LIFT = 0.16;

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

/** A position in board units (x, z) that turns with the sector. */
export const pointInSector = (s: Spin, x: number, z: number) => inSector(s, { x: Math.floor(x), y: Math.floor(z) });
