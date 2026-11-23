// Stand-in animation and pieces for the 3D board (wiz-war-8ew.13): procedural versions of the wizard
// animation states, treasure chests, trap models and appear/disappear transitions. Real models replace
// the stand-ins through <Model>; the states and timings stay the same.
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { clipSeconds, type Clip } from './animation';

const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
/** 0 → 1 → 0 over the clip (a there-and-back motion). */
const pulse = (t: number) => Math.sin(Math.min(1, Math.max(0, t)) * Math.PI);

/**
 * Plays an animation state on a stand-in figure by moving, turning and scaling it. `started` is the
 * performance.now() time the clip began; looping states (idle, walk, stunned...) repeat.
 */
export function StandInAnimator({ clip, started, children }: { clip: Clip; started: number; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    g.position.set(0, 0, 0);
    g.rotation.set(0, 0, 0);
    g.scale.setScalar(1);
    const secs = (performance.now() - started) / 1000;
    const t = reducedMotion ? 1 : secs / clipSeconds(clip);
    const time = clock.elapsedTime;
    switch (clip) {
      case 'idle':
        if (!reducedMotion) g.scale.y = 1 + Math.sin(time * 2) * 0.015; // breathing
        break;
      case 'walk':
      case 'walk-carrying':
        if (!reducedMotion) g.rotation.z = Math.sin(time * 12) * 0.08;
        if (clip === 'walk-carrying') g.rotation.x = 0.12; // leaning under the load
        break;
      case 'punch':
      case 'kick':
      case 'weapon-attack':
        g.position.z = pulse(t * 1.4) * 0.18;
        g.rotation.x = pulse(t * 1.4) * 0.25;
        break;
      case 'throw':
        g.rotation.x = -pulse(t) * 0.3 + pulse(t * 2 - 1) * 0.4;
        break;
      case 'cast':
      case 'boost':
      case 'heal':
        g.position.y = pulse(t) * 0.12;
        g.scale.setScalar(1 + pulse(t) * 0.08);
        break;
      case 'cast-target':
        g.position.y = pulse(t) * 0.08;
        g.position.z = pulse(t) * 0.08;
        g.rotation.x = pulse(t) * 0.18;
        break;
      case 'counterspell':
        g.rotation.y = ease(t) * Math.PI * 2;
        g.position.y = pulse(t) * 0.1;
        break;
      case 'dispel':
        g.rotation.y = -ease(t) * Math.PI * 2;
        break;
      case 'open-door':
      case 'close-door':
      case 'pick-up':
      case 'drop':
      case 'use-item':
      case 'read':
        g.rotation.x = pulse(t) * 0.45; // a bow towards the door, item or floor
        break;
      case 'hit':
        if (!reducedMotion) g.position.x = Math.sin(secs * 60) * 0.04 * (1 - Math.min(1, t));
        g.rotation.x = -pulse(t) * 0.15;
        break;
      case 'hit-heavy':
      case 'knockback':
        if (!reducedMotion) g.position.x = Math.sin(secs * 50) * 0.07 * (1 - Math.min(1, t));
        g.rotation.x = -pulse(t) * 0.4;
        g.position.z = -pulse(t) * 0.12;
        break;
      case 'stunned':
        if (!reducedMotion) g.rotation.z = Math.sin(time * 5) * 0.18;
        break;
      case 'evade':
        g.position.x = pulse(t) * 0.25;
        g.rotation.z = -pulse(t) * 0.3;
        break;
      case 'block':
        g.rotation.x = -pulse(t) * 0.25;
        g.scale.setScalar(1 + pulse(t) * 0.05);
        break;
      case 'teleport-out':
        g.scale.setScalar(Math.max(0.01, 1 - ease(t)));
        g.rotation.y = ease(t) * Math.PI * 3;
        break;
      case 'teleport-in':
      case 'transform-in':
        g.scale.setScalar(Math.max(0.01, ease(t)));
        break;
      case 'transform-out':
        g.scale.setScalar(Math.max(0.01, 1 - ease(t)));
        break;
      case 'portal':
        g.scale.setScalar(1 - pulse(t) * 0.6);
        break;
      case 'death':
        g.rotation.x = -ease(t * 1.5) * (Math.PI / 2); // topples backwards and stays down
        g.position.y = ease(t * 1.5) * 0.1;
        break;
      case 'victory':
        g.position.y = Math.abs(Math.sin(secs * 6)) * 0.25;
        g.rotation.y = secs * 3;
        break;
      default:
        break;
    }
  });
  return <group ref={ref}>{children}</group>;
}

/** Treasure chest stand-in, 0.45 of a square, in the owner's colour. */
export function Chest({ color, size = 0.45 }: { color: string; size?: number }) {
  const h = size * 0.55;
  return (
    <group>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[size, h, size * 0.7]} />
        <meshStandardMaterial color={color} roughness={0.6} />
      </mesh>
      {/* rounded lid */}
      <mesh position={[0, h, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[size * 0.35, size * 0.35, size, 12, 1, false, 0, Math.PI]} />
        <meshStandardMaterial color={color} roughness={0.5} />
      </mesh>
      {/* gold bands, lock, and a glint of treasure */}
      {[-0.3, 0.3].map((x) => (
        <mesh key={x} position={[x * size, h * 0.75, 0]}>
          <boxGeometry args={[size * 0.07, h * 1.55, size * 0.73]} />
          <meshStandardMaterial color="#d9b44a" metalness={0.7} roughness={0.3} />
        </mesh>
      ))}
      <mesh position={[0, h * 0.85, size * 0.36]}>
        <boxGeometry args={[size * 0.14, size * 0.16, 0.02]} />
        <meshStandardMaterial color="#d9b44a" metalness={0.7} roughness={0.3} emissive="#7a5a10" emissiveIntensity={0.4} />
      </mesh>
    </group>
  );
}

/**
 * A trap on the board. Opponents only ever see the face-down token (the server hides which tokens are
 * real); the owner sees the trap itself, ghosted, or a plain blank token.
 */
export function TrapStandIn({ mine, real }: { mine: boolean; real: boolean }) {
  return (
    <group>
      <mesh position={[0, 0.025, 0]} castShadow>
        <cylinderGeometry args={[0.22, 0.22, 0.05, 24]} />
        <meshStandardMaterial color={mine ? (real ? '#5d1f1f' : '#8a8a8a') : '#e3d3a8'} roughness={0.9} />
      </mesh>
      {!mine && (
        // the generic face-down back: a dark rune
        <mesh position={[0, 0.052, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.08, 0.13, 6]} />
          <meshStandardMaterial color="#3e2723" />
        </mesh>
      )}
      {mine && real && (
        // a ring of spikes, ghosted so the owner can tell it apart from what others see
        <group>
          {Array.from({ length: 8 }, (_, i) => (
            <mesh key={i} position={[Math.cos((i / 8) * Math.PI * 2) * 0.24, 0.12, Math.sin((i / 8) * Math.PI * 2) * 0.24]}>
              <coneGeometry args={[0.035, 0.2, 6]} />
              <meshStandardMaterial color="#cfd8dc" metalness={0.6} roughness={0.3} transparent opacity={0.55} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
}

/**
 * A trap token stepped on (style guide, Traps): it flips over, and a real trap's spikes burst up out of the
 * floor in front of everyone, then it all sinks away; a blank just shows its plain face and fades.
 * `token` and `trap` render the token and the Booby Trap's plate and spikes.
 */
export function TrapReveal({ real, token, trap, onDone }: { real: boolean; token: (faceUp: boolean) => ReactNode; trap: ReactNode; onDone: () => void }) {
  const flip = useRef<THREE.Group>(null);
  const spikes = useRef<THREE.Group>(null);
  const all = useRef<THREE.Group>(null);
  const t0 = useRef<number | null>(null);
  const length = real ? 1.6 : 1.0;
  useFrame(({ clock }) => {
    t0.current ??= clock.elapsedTime;
    const t = reducedMotion ? length : clock.elapsedTime - t0.current;
    // 0-0.3 s: the token hops and turns over
    const f = ease(Math.min(1, t / 0.3));
    if (flip.current) {
      flip.current.rotation.x = Math.PI * f;
      // turned over, the token's top sits where its bottom was: lift by its thickness as it turns
      flip.current.position.y = Math.sin(Math.PI * f) * 0.12 + 0.05 * f;
    }
    // real: 0.25-0.4 s the spikes snap up (a little overshoot), then hold
    if (spikes.current) {
      const s = Math.min(1, Math.max(0, (t - 0.25) / 0.15));
      spikes.current.scale.y = Math.max(0.01, s >= 1 ? 1 : s * 1.15);
    }
    // the last 0.4 s: everything shrinks and sinks away
    const out = ease(Math.min(1, Math.max(0, (t - (length - 0.4)) / 0.4)));
    if (all.current) {
      all.current.scale.setScalar(Math.max(0.01, 1 - out));
      all.current.position.y = -0.08 * out;
    }
    if (t >= length) onDone();
  });
  return (
    <group ref={all}>
      <group ref={flip}>{token(real)}</group>
      {real && <group ref={spikes}>{trap}</group>}
    </group>
  );
}

/** A treasure dropped on the floor: falls from about knee height and bounces twice before it settles. */
export function Drop({ children }: { children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const t0 = useRef<number | null>(null);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    t0.current ??= clock.elapsedTime;
    const t = reducedMotion ? 1 : Math.min(1, (clock.elapsedTime - t0.current) / 0.7);
    // a fall, then two shrinking hops: |cos| of a decaying wave
    g.position.y = t >= 1 ? 0 : 0.45 * Math.abs(Math.cos(t * Math.PI * 2.5)) * (1 - t) ** 2;
    // a little squash on each landing
    const land = Math.max(0, 1 - g.position.y / 0.02);
    g.scale.set(1 + land * 0.06 * (1 - t), 1 - land * 0.1 * (1 - t), 1 + land * 0.06 * (1 - t));
  });
  return <group ref={ref}>{children}</group>;
}

/** A treasure picked up: lifts off the floor and shrinks away toward the carrier's back. */
export function Lift({ children, onDone }: { children: ReactNode; onDone: () => void }) {
  const ref = useRef<THREE.Group>(null);
  const t0 = useRef<number | null>(null);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    t0.current ??= clock.elapsedTime;
    const t = reducedMotion ? 1 : Math.min(1, (clock.elapsedTime - t0.current) / 0.45);
    g.position.y = ease(t) * 0.35;
    g.scale.setScalar(Math.max(0.01, 1 - ease(t) * 0.95));
    if (t >= 1) onDone();
  });
  return <group ref={ref}>{children}</group>;
}

/** Grows a piece in when it first appears (created objects, traps, dropped items). */
export function Appear({ children }: { children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const t0 = useRef<number | null>(null);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    t0.current ??= clock.elapsedTime;
    const t = reducedMotion ? 1 : Math.min(1, (clock.elapsedTime - t0.current) / 0.5);
    // a small overshoot, like a piece being set down
    g.scale.setScalar(Math.max(0.01, ease(t) + Math.sin(t * Math.PI) * 0.12));
  });
  return <group ref={ref}>{children}</group>;
}

/** Shrinks and sinks a piece that has just been removed (dispelled, destroyed, picked up). */
export function Vanish({ children, onDone }: { children: ReactNode; onDone: () => void }) {
  const ref = useRef<THREE.Group>(null);
  const t0 = useRef<number | null>(null);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    t0.current ??= clock.elapsedTime;
    const t = reducedMotion ? 1 : Math.min(1, (clock.elapsedTime - t0.current) / 0.5);
    g.scale.setScalar(Math.max(0.01, 1 - ease(t)));
    g.position.y = -ease(t) * 0.1;
    g.rotation.y = t * 1.5;
    if (t >= 1) onDone();
  });
  return <group ref={ref}>{children}</group>;
}

/** Keeps removed items around briefly so they can play their exit (Vanish). */
export function useLeaving<T extends { id: string }>(items: T[]): { leaving: T[]; done: (id: string) => void } {
  const prev = useRef<Map<string, T>>(new Map());
  const [leaving, setLeaving] = useState<T[]>([]);
  useEffect(() => {
    const now = new Map(items.map((x) => [x.id, x]));
    const gone = [...prev.current.values()].filter((x) => !now.has(x.id));
    prev.current = now;
    if (gone.length) setLeaving((l) => [...l.filter((x) => !now.has(x.id)), ...gone]);
  }, [items]);
  return { leaving, done: (id) => setLeaving((l) => l.filter((x) => x.id !== id)) };
}
