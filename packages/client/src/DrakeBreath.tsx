// The Drake's fire breath (wiz-war-pjh.8): its attack clip opens the jaw on frames 10-20 at 30 fps
// (tools/blender/bf_rig.py), so a cone of Draconic gold with an ember-red core spills from the jaw over exactly
// those frames, with embers and a hit flash on the target. Flame Breath cast through the Drake plays the same effect.
// Reduced motion: only the hit flash. 2D: a matching flame wedge from the token (BreathShape2D).
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { GameEvent, GameView, Pos, Target } from '@wizwar/engine';
import { flash, particles, reducedMotion } from './Fx3D';
import { DRACONIC_CORE, SCHOOL_FX } from './spellFxData';

export const BREATH_GOLD = SCHOOL_FX.Draconic;
export const BREATH_CORE = DRACONIC_CORE;
export const JAW_OPEN = 10 / 30;
export const JAW_SHUT = 20 / 30;
const LIFE = JAW_SHUT + 0.45;

/** Who breathes where: a Drake's attack, or Flame Breath cast through the Drake. */
export function breathOf(view: GameView, ev: GameEvent, targetSquare: (t: Target) => Pos | null): { from: Pos; to: Pos } | null {
  const via = ev.type === 'cast' ? (ev.data?.via as string | undefined) : (ev.data?.creatureId as string | undefined);
  const flame = ev.type === 'cast' && /(^|-)flame-breath$/.test(String(ev.data?.defId ?? ''));
  if (!via || !(ev.type === 'creatureAttack' || flame)) return null;
  const c = view.creatures?.find((x) => x.id === via);
  const target = ev.data?.target as Target | undefined;
  const to = target && targetSquare(target);
  return c?.kind === 'drake' && to ? { from: c.pos, to } : null;
}

const N = 36;

export function DrakeBreath({ from, to, done }: { from: [number, number, number]; to: [number, number, number]; done: () => void }) {
  const t0 = useRef<number | null>(null);
  const fin = useRef(false);
  const cone = useRef<THREE.Group>(null);
  const pts = useRef<THREE.Points>(null);
  const len = Math.max(0.6, Math.hypot(to[0] - from[0], to[2] - from[2]) - 0.3);
  const yaw = Math.atan2(to[0] - from[0], to[2] - from[2]);
  const n = particles(N, 8);
  const seeds = useMemo(() => Array.from({ length: n }, () => [Math.random(), Math.random() - 0.5, Math.random() - 0.5]), [n]);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    return g;
  }, [n]);
  const mats = useMemo(
    () => ({
      outer: new THREE.MeshBasicMaterial({ color: BREATH_GOLD, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
      core: new THREE.MeshBasicMaterial({ color: BREATH_CORE, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
      ember: new THREE.PointsMaterial({ color: BREATH_GOLD, size: 0.07, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    }),
    [],
  );
  const cone$ = useMemo(() => new THREE.ConeGeometry(1, 1, 16, 1, true), []);
  useEffect(
    () => () => {
      geo.dispose();
      cone$.dispose();
      Object.values(mats).forEach((m) => m.dispose());
    },
    [geo, cone$, mats],
  );
  // the hit flash lands as the jaw opens, and the whole effect is gone with the jaw shut
  useEffect(() => {
    const id = setTimeout(() => flash(to, BREATH_GOLD, 9, 0.35), JAW_OPEN * 1000 + 120);
    return () => clearTimeout(id);
  }, [to]);
  useFrame(({ clock }) => {
    if (fin.current) return;
    t0.current ??= clock.elapsedTime;
    const t = clock.elapsedTime - t0.current;
    if (reducedMotion || t >= LIFE) {
      fin.current = true;
      done();
      return;
    }
    // grow over the open frames, then thin out
    const grow = THREE.MathUtils.clamp((t - JAW_OPEN) / (JAW_SHUT - JAW_OPEN), 0, 1);
    const fade = t < JAW_SHUT ? 1 : 1 - (t - JAW_SHUT) / (LIFE - JAW_SHUT);
    const on = t >= JAW_OPEN ? fade : 0;
    if (cone.current) {
      const l = Math.max(0.05, len * grow);
      cone.current.scale.set(1, 1, l);
      cone.current.visible = on > 0;
    }
    mats.outer.opacity = 0.45 * on;
    mats.core.opacity = 0.7 * on;
    mats.ember.opacity = on;
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    seeds.forEach(([s, a, b], i) => {
      const k = (s + (t - JAW_OPEN) * 1.6) % 1;
      const d = k * len * Math.max(grow, 0.2);
      p.setXYZ(i, a * k * 0.9, b * k * 0.9 + k * 0.2, d);
    });
    p.needsUpdate = true;
  });
  return (
    <group position={[from[0], 0.5, from[2]]} rotation={[0, yaw, 0]}>
      {/* the cone points down +z; its apex is the jaw */}
      <group ref={cone} visible={false} position={[0, 0, 0]}>
        <mesh geometry={cone$} material={mats.outer} position={[0, 0, 0.5]} rotation={[-Math.PI / 2, 0, 0]} scale={[0.45, 1, 0.45]} />
        <mesh geometry={cone$} material={mats.core} position={[0, 0, 0.5]} rotation={[-Math.PI / 2, 0, 0]} scale={[0.2, 1, 0.2]} />
      </group>
      <points ref={pts} geometry={geo} material={mats.ember} frustumCulled={false} />
    </group>
  );
}

/** The 2D flame wedge: gold outer, red core, widening from the token to the target (positions in pixels). */
export function BreathShape2D({ a, b }: { a: [number, number]; b: [number, number] }) {
  const ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  const len = Math.max(20, Math.hypot(b[0] - a[0], b[1] - a[1]) - 14);
  const wedge = (w: number) => `0,0 ${len},${-w} ${len + 8},0 ${len},${w}`;
  return (
    <g
      className="fx2d fx2d-breath"
      pointerEvents="none"
      aria-hidden="true"
      style={{
        color: BREATH_GOLD,
        ['--breath-core' as string]: BREATH_CORE,
        ['--breath-open' as string]: `${JAW_OPEN}s`,
        ['--breath-secs' as string]: `${JAW_SHUT + 0.1}s`,
        ['--breath-hit' as string]: `${JAW_OPEN + 0.12}s`,
      }}
    >
      <g transform={`translate(${a[0]} ${a[1]}) rotate(${ang})`}>
        <polygon className="fx2d-breath-outer" points={wedge(len * 0.3)} />
        <polygon className="fx2d-breath-core" points={wedge(len * 0.12)} />
      </g>
      <circle className="fx2d-hit fx2d-breath-hit" cx={b[0]} cy={b[1]} r={20} />
    </g>
  );
}
