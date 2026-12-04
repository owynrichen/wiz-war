// Feedback effects (wiz-war-txh.7): small procedural bursts for hits, heals, deaths, stuns, deflects,
// teleports, transforms, item use and sprung traps. No art assets; each runs its own timeline and calls `done`.
// With reduced motion they hold a still frame briefly; on low quality they use fewer particles.
import { useFrame } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { CARD_DEFS, type GameEvent, type Pos, type Target } from '@wizwar/engine';
import { FX_SLOW, fxQuality, fxUrl, reducedMotion as rm, Sprites, useSheet } from './Fx3D';
import { ITEM_GLOW, slug } from './pieceModels';
import { itemEffect } from './spellFxData';

const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

type Vec = [number, number, number];
export type BurstStyle = 'sparks' | 'sparkles' | 'wisp' | 'stars' | 'deflect' | 'implode' | 'burst' | 'morph' | 'pulse' | 'smoke';

/** How long each style plays, in seconds. */
const SECS: Record<BurstStyle, number> = { sparks: 0.55, sparkles: 1.1, wisp: 1.8, stars: 0.9, deflect: 0.5, implode: 0.55, burst: 0.7, morph: 1.1, pulse: 0.7, smoke: 1.5 };
const COUNT: Record<BurstStyle, number> = { sparks: 12, sparkles: 10, wisp: 8, stars: 5, deflect: 8, implode: 14, burst: 14, morph: 16, pulse: 0, smoke: 8 };

// phones and tablets get the low-quality particle count even before the frame rate sags (wiz-war-8ew.42)
const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
// geometries shared by every burst (they used to be built per particle per burst)
const GEO = {
  star: new THREE.OctahedronGeometry(0.05),
  smoke: new THREE.SphereGeometry(0.09, 8, 6),
  wisp: new THREE.SphereGeometry(0.07, 8, 6),
  spark: new THREE.SphereGeometry(0.035, 6, 4),
  dome: new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
  shell: new THREE.SphereGeometry(1, 16, 10),
  ring: new THREE.RingGeometry(0.8, 1, 32),
};

type Particle = { dir: THREE.Vector3; speed: number; phase: number };

function particles(n: number, seed: number): Particle[] {
  let r = seed * 9301 + 49297;
  const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + rnd() * 0.5;
    const up = rnd();
    return { dir: new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize(), speed: 0.6 + rnd() * 0.6, phase: rnd() };
  });
}

/** Where particle `p` sits at time t (0..1), relative to the effect's origin, and its scale and opacity. */
function place(style: BurstStyle, p: Particle, i: number, n: number, t: number, out: THREE.Vector3): [number, number] {
  const fade = 1 - t;
  switch (style) {
    case 'sparks':
      out.copy(p.dir).multiplyScalar(t * 0.55 * p.speed);
      out.y -= t * t * 0.25;
      return [1 - t * 0.6, fade];
    case 'sparkles': {
      const a = p.phase * Math.PI * 2 + t * 3;
      out.set(Math.cos(a) * 0.25, t * 0.9 * p.speed, Math.sin(a) * 0.25);
      return [0.6 + Math.sin(t * 12 + i) * 0.4, fade];
    }
    case 'wisp': {
      const a = p.phase * Math.PI * 2 + t * 5;
      const r = 0.18 * (1 - t);
      out.set(Math.cos(a) * r, t * 1.4 * (0.7 + p.speed * 0.3) - p.phase * 0.2, Math.sin(a) * r);
      return [0.8 * (1 - t * 0.5), Math.min(1, t * 6) * fade];
    }
    case 'stars': {
      const a = (i / n) * Math.PI * 2 + t * 4;
      out.set(Math.cos(a) * 0.25, 0.5 + Math.sin(t * Math.PI) * 0.15, Math.sin(a) * 0.25);
      return [Math.sin(t * Math.PI) * 1.2, 1];
    }
    case 'deflect':
      out.copy(p.dir).multiplyScalar(0.35 + t * 0.3);
      out.y = Math.abs(out.y) + 0.1;
      return [1 - t, fade];
    case 'implode':
      out.copy(p.dir).multiplyScalar(0.6 * (1 - t));
      out.y += t * 0.3;
      return [1 - t * 0.5, Math.min(1, t * 4)];
    case 'burst':
      out.copy(p.dir).multiplyScalar(t * 0.7 * p.speed);
      return [1 - t * 0.7, fade];
    case 'morph': {
      const a = p.phase * Math.PI * 2 + t * 8;
      const r = 0.45 * Math.sin(t * Math.PI);
      out.set(Math.cos(a) * r, t * 0.9, Math.sin(a) * r);
      return [1, fade];
    }
    case 'smoke':
      out.set(p.dir.x * 0.3 * t, 0.15 + t * 0.6 * p.speed, p.dir.z * 0.3 * t);
      return [1 + t * 2.5, 0.55 * fade];
    default:
      out.set(0, 0, 0);
      return [0, 0];
  }
}

/** The painted flipbooks each burst plays over its particles (approved sheets, tinted): a ring of force for
 * hits, heals, stuns, deflects, teleports, sprung traps and item pulses (the shield's hex shimmer too, for a
 * deflect), a puff of smoke for deaths, morphs and trap smoke. [sheet, frames, size from-to, additive, opacity] per piece. */
type Paint = [string, number, [number, number], boolean, number, number?];
export const BURST_ART: Record<BurstStyle, Paint[]> = {
  sparks: [['fx-shockwave', 16, [0.15, 0.7], true, 0.9]],
  sparkles: [['fx-shockwave', 16, [0.2, 0.9], true, 0.6, -0.35]],
  wisp: [['fx-smoke-puff', 15, [0.25, 0.8], false, 0.5]],
  stars: [['fx-shockwave', 16, [0.1, 0.5], true, 0.7, 0.15]],
  deflect: [
    ['fx-hex', 16, [0.5, 0.7], true, 0.6],
    ['fx-shockwave', 16, [0.2, 0.8], true, 0.8],
  ],
  implode: [['fx-shockwave', 16, [0.9, 0.1], true, 0.8]],
  burst: [['fx-shockwave', 16, [0.2, 1], true, 0.9]],
  morph: [['fx-smoke-puff', 15, [0.3, 0.9], false, 0.7]],
  pulse: [['fx-shockwave', 16, [0.15, 0.75], true, 0.85]],
  smoke: [['fx-smoke-puff', 15, [0.3, 1], false, 0.75]],
};
/** Which bursts paint their sheets: none without the art, with reduced motion or on low quality. */
const paints = (style: BurstStyle) => (rm || fxQuality.low || !fxQuality.sheets ? [] : BURST_ART[style].filter(([id]) => !!fxUrl(id)));
function PaintLayer({ at, color, style, scale }: { at: Vec; color: string; style: BurstStyle; scale: number }) {
  const list = paints(style);
  return (
    <>
      {list.map((pt, i) => (
        <PaintPiece key={i} at={at} color={color} paint={pt} secs={SECS[style]} scale={scale} />
      ))}
    </>
  );
}
function PaintPiece({ at, color, paint: [id, frames, size, additive, opacity, dy = 0], secs, scale }: { at: Vec; color: string; paint: Paint; secs: number; scale: number }) {
  const sheet = useSheet(id, frames);
  const sprites = useMemo(() => new Sprites(), []);
  useEffect(() => () => sprites.dispose(), [sprites]);
  useMemo(() => {
    // smoke is tinted lightly toward the burst's colour
    const tint = id === 'fx-smoke-puff' ? new THREE.Color(color).lerp(new THREE.Color('#9a958f'), 0.6).getStyle() : color;
    sprites.add(sheet, {
      at: new THREE.Vector3(at[0], at[1] + dy, at[2]),
      vel: id === 'fx-smoke-puff' ? new THREE.Vector3(0, 0.3, 0) : undefined,
      drag: 1,
      size: [size[0] * scale, size[1] * scale],
      life: Math.min(secs, 0.9),
      additive,
      opacity,
      color: tint,
      fadeIn: additive ? 0 : 0.1,
    });
  }, [sprites, sheet, at, color, id, size, additive, opacity, dy, secs, scale]);
  useFrame((_, d) => sprites.update(Math.min(d, 0.05) / FX_SLOW));
  return <primitive object={sprites.group} />;
}

/** A burst of particles plus an optional glow shell / ground ring, in one colour. */
export function Burst({ at, color, style, done, scale = 1 }: { at: Vec; color: string; style: BurstStyle; done: () => void; scale?: number }) {
  const low = fxQuality.low || coarse;
  const n = Math.max(style === 'pulse' ? 0 : 3, Math.round(COUNT[style] * (low ? 0.4 : 1)));
  const ps = useMemo(() => particles(n, at[0] * 31 + at[2] * 17 + n), [n, at]);
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const shell = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const start = useRef<number | null>(null);
  const finished = useRef(false);
  const v = useMemo(() => new THREE.Vector3(), []);
  const secs = SECS[style];
  const smoke = style === 'smoke';
  const hasShell = style === 'deflect' || style === 'burst' || style === 'morph' || style === 'implode' || style === 'wisp';
  const hasRing = style === 'pulse' || style === 'burst' || style === 'implode' || style === 'wisp' || style === 'morph';
  useFrame(({ clock }) => {
    if (finished.current) return;
    start.current ??= clock.elapsedTime;
    const el = clock.elapsedTime - start.current;
    // reduced motion: hold a mid-effect still frame, then end
    const t = reducedMotion ? 0.35 : Math.min(1, el / secs);
    ps.forEach((p, i) => {
      const m = refs.current[i];
      if (!m) return;
      const [s, o] = place(style, p, i, n, t, v);
      m.position.copy(v).multiplyScalar(scale);
      m.scale.setScalar(Math.max(0.001, s));
      (m.material as THREE.MeshBasicMaterial).opacity = o;
    });
    if (shell.current) {
      const k = style === 'implode' ? 1 - t : t;
      shell.current.scale.setScalar((style === 'deflect' ? 0.35 + k * 0.15 : 0.1 + k * 0.5) * scale);
      (shell.current.material as THREE.MeshBasicMaterial).opacity = (style === 'deflect' ? 0.6 : 0.45) * (1 - t);
    }
    if (ring.current) {
      const k = style === 'implode' ? 1 - t : t;
      ring.current.scale.setScalar((0.15 + k * 0.6) * scale);
      (ring.current.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - t);
    }
    if ((!reducedMotion && t >= 1) || (reducedMotion && el > 1)) {
      finished.current = true;
      done();
    }
  });
  return (
    <>
      <Suspense fallback={null}>
        <PaintLayer at={at} color={color} style={style} scale={scale} />
      </Suspense>
      <group position={at}>
        {ps.map((_, i) => (
          <mesh key={i} ref={(m) => (refs.current[i] = m)} geometry={style === 'stars' ? GEO.star : smoke ? GEO.smoke : style === 'wisp' ? GEO.wisp : GEO.spark}>
            <meshBasicMaterial color={smoke ? '#8a8580' : color} transparent depthWrite={false} blending={smoke ? THREE.NormalBlending : THREE.AdditiveBlending} />
          </mesh>
        ))}
        {hasShell && (
          <mesh ref={shell} position={[0, style === 'wisp' ? 0.1 : 0, 0]} geometry={style === 'deflect' ? GEO.dome : GEO.shell}>
            <meshBasicMaterial color={color} transparent depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} />
          </mesh>
        )}
        {hasRing && (
          <mesh ref={ring} position={[0, 0.06 - at[1], 0]} rotation={[-Math.PI / 2, 0, 0]} geometry={GEO.ring}>
            <meshBasicMaterial color={color} transparent depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
        )}
      </group>
    </>
  );
}

export type FeedbackFx = { id: number; kind: 'burst'; at: Vec; color: string; style: BurstStyle; delay?: number };
type Bolt = { id: number; kind: 'bolt'; from: Vec; to: Vec; color: string; size: number };
type NumberFx = { id: number; kind: 'number'; at: Vec; text: string; color?: string };

export const HIT = '#ffcc80';
export const HEAL = '#69f0ae';
export const SOUL = '#cfe8ff';
export const STUN = '#ffeb3b';
export const DEFLECT = '#90caf9';
export const TELEPORT = '#b388ff';
export const TRAP = '#ff7043';
const GOLD = '#f3c96b';

type Where = { wizardAt: (pid: string | undefined) => Vec | null; targetAt: (t: Target | undefined) => Vec | null; schoolColor: (school: string) => string | undefined };

const sq = (p: Pos, y: number): Vec => [p.x + 0.5, y, p.y + 0.5];

/** An item's feedback colour: its stone's glow, else its school's, else gold. */
function itemColor(defId: string | undefined, where: Where): string {
  if (!defId) return GOLD;
  return ITEM_GLOW[`item-${slug(defId)}`] ?? where.schoolColor(CARD_DEFS[defId]?.school ?? '') ?? GOLD;
}

/** Feedback for non-cast log events: hits, heals, deaths, stuns, deflects, teleports, transforms, item use,
 * throws and sprung traps. Null for events it doesn't handle (wiz-war-txh.7). */
export function feedbackFx(_view: unknown, ev: GameEvent, where: Where, nextId: () => number): (FeedbackFx | Bolt | NumberFx)[] | null {
  const burst = (at: Vec, color: string, style: BurstStyle, delay?: number): FeedbackFx => ({ id: nextId(), kind: 'burst', at, color, style, ...(delay ? { delay } : {}) });
  const at = where.wizardAt(ev.playerId);
  switch (ev.type) {
    case 'damage':
      if (!(ev.data?.amount > 0) || !at) return [];
      return [burst(at, HIT, 'sparks'), { id: nextId(), kind: 'number', at: [at[0], 1.1, at[2]], text: `−${ev.data!.amount}` }];
    case 'heal':
      if (!at) return [];
      return [
        burst([at[0], 0.2, at[2]], HEAL, 'sparkles'),
        ...(ev.data?.amount > 0 ? [{ id: nextId(), kind: 'number' as const, at: [at[0], 1.1, at[2]] as Vec, text: `+${ev.data!.amount}`, color: HEAL }] : []),
      ];
    case 'death':
      return at ? [burst([at[0], 0.3, at[2]], SOUL, 'wisp')] : [];
    case 'stun':
      return at ? [burst([at[0], 0.45, at[2]], STUN, 'stars')] : [];
    case 'evade':
    case 'block':
      return at ? [burst(at, DEFLECT, 'deflect')] : [];
    case 'move':
      if (!ev.data?.teleport) return null;
      return [burst(sq(ev.data.from, 0.45), TELEPORT, 'implode'), burst(sq(ev.data.to, 0.45), TELEPORT, 'burst', 0.45)];
    case 'transform': {
      if (!at) return [];
      const school = ev.data?.defId ? CARD_DEFS[ev.data.defId]?.school : undefined;
      return [burst(at, where.schoolColor(school ?? '') ?? '#7cd67c', 'morph')];
    }
    case 'use':
      // items with their own effect play it instead (spellFxData.ts)
      if (itemEffect(ev.data?.defId)) return [];
      return at ? [burst(at, itemColor(ev.data?.defId, where), 'pulse')] : [];
    case 'throw': {
      // the Large Rock's lob and Heave-Ho's fling are drawn by their own effects
      if (!ev.data?.defId || itemEffect(ev.data.defId)) return [];
      if (!at) return [];
      const to = where.targetAt(ev.data?.target) ?? (ev.data?.land ? sq(ev.data.land, 0.3) : null);
      if (!to) return [];
      return [{ id: nextId(), kind: 'bolt', from: at, to, color: ev.data?.defId ? itemColor(ev.data.defId, where) : '#a1887f', size: 0.08 }, burst(to, HIT, 'sparks', 0.5)];
    }
    case 'trap':
      if (!ev.data?.real || !at) return [];
      return [burst([at[0], 0.2, at[2]], TRAP, 'burst'), burst([at[0], 0.1, at[2]], '#8a8580', 'smoke', 0.15)];
    default:
      return null;
  }
}

/** Waits `secs` (none with reduced motion) before mounting its children. */
export function Delayed({ secs, children }: { secs?: number; children: ReactNode }) {
  const [on, setOn] = useState(!secs || reducedMotion);
  const start = useRef<number | null>(null);
  useFrame(({ clock }) => {
    if (on) return;
    start.current ??= clock.elapsedTime;
    if (clock.elapsedTime - start.current >= secs!) setOn(true);
  });
  return on ? <>{children}</> : null;
}

export function FeedbackView({ fx, done }: { fx: FeedbackFx; done: () => void }) {
  return (
    <Delayed secs={fx.delay}>
      <Burst at={fx.at} color={fx.color} style={fx.style} done={done} />
    </Delayed>
  );
}
