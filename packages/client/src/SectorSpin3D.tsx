// Rotate Sector on the 3D board (wiz-war-txh.10, sectorSpin.ts): the turning sector's tile, walls, columns, doors and
// pieces each sit in a Spun group, which the spin swings from the old layout to the new about the sector's centre,
// lifting a little as it goes. Transforms only: no new materials or lights, so nothing recompiles (LightBudget,
// ShaderWarmup). The spin runs on the scene clock, so replays' slow motion and the animation speed apply.
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { SECTOR_SIZE } from '@wizwar/engine';
import { advanceSpin, currentSpin, spinCentre, spinPose, startSpin, spinFor, type Spin } from './sectorSpin';
import { onReplayFx } from './Camera3D';
import { WALL_H } from './Walls3D';

/** Advances the spin each frame; mount once, before the pieces, in the board's canvas. Replays turn it again. */
export function SpinDriver() {
  useFrame((_, dt) => advanceSpin(Math.min(dt, 0.1)));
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
