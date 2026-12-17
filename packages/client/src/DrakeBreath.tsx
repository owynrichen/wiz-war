// The Drake's fire breath (wiz-war-pjh.8): its attack clip opens the jaw on frames 10-20 at 30 fps
// (tools/blender/bf_rig.py), so a cone of Draconic gold with an ember-red core spills from the jaw over exactly
// those frames, with embers and a hit flash on the target. Flame Breath cast through the Drake plays the same effect.
// Reduced motion: only the hit flash. 2D: a matching flame wedge from the token (BreathShape2D).
import { useFrame } from '@react-three/fiber';
import { useEffect, useId, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { GameEvent, GameView, Pos, Target } from '@wizwar/engine';
import { flash, fxQuality, particles, reducedMotion } from './Fx3D';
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

// the flame: scrolling noise licks along the cone, a colour ramp runs from white-yellow at the jaw through gold and
// ember red to a dark smoky tip, and the soft rim breaks into ragged tongues
const VERT = `
uniform float uTime; uniform float uSpread; uniform float uCurl;
varying float vK; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() {
  vec3 p = position;
  float k = p.z;
  float ang = atan(p.y, p.x);
  p.xy *= uSpread * (1.0 + 0.2 * sin(k * 9.0 - uTime * 11.0 + ang * 3.0));
  p.y += k * k * uCurl;
  vK = k; vUv = uv;
  vN = normalMatrix * normal;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
uniform float uTime; uniform float uOn;
uniform vec3 uHot; uniform vec3 uGold; uniform vec3 uCore; uniform vec3 uSmoke;
varying float vK; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float k = vK;
  vec2 q = vec2(vUv.x * 6.0, k * 3.5 - uTime * 4.5);
  float f = n(q) * 0.6 + n(q * 2.3 + 7.0) * 0.4;
  float rim = abs(dot(normalize(vN), normalize(vV)));
  float a = smoothstep(0.0, 0.55, rim) * smoothstep(0.12 + 0.5 * k, 0.5 + 0.5 * k, f + rim * 0.4) * (1.0 - smoothstep(0.82, 1.0, k));
  vec3 c = mix(uHot, uGold, smoothstep(0.0, 0.22, k));
  c = mix(c, uCore, smoothstep(0.25, 0.6, k));
  c = mix(c, uSmoke, smoothstep(0.6, 1.0, k));
  gl_FragColor = vec4(c * (0.75 + 0.7 * f), a * uOn);
}`;

/** A soft round sprite for the flame puffs, embers and the scorch glow. */
function softTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, 'white');
  r.addColorStop(1, 'transparent');
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

export function DrakeBreath({ from, to, done }: { from: [number, number, number]; to: [number, number, number]; done: () => void }) {
  const t0 = useRef<number | null>(null);
  const fin = useRef(false);
  const cone = useRef<THREE.Group>(null);
  const glow = useRef<THREE.Mesh>(null);
  const len = Math.max(0.6, Math.hypot(to[0] - from[0], to[2] - from[2]) - 0.3);
  const yaw = Math.atan2(to[0] - from[0], to[2] - from[2]);
  const low = fxQuality.low;
  const n = particles(N, 8);
  const seeds = useMemo(() => Array.from({ length: n * 2 }, () => [Math.random(), Math.random() - 0.5, Math.random() - 0.5]), [n]);
  const mk = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    return g;
  };
  const geos = useMemo(() => ({ ember: mk(), puff: mk() }), [n]); // eslint-disable-line react-hooks/exhaustive-deps
  const tex = useMemo(softTexture, []);
  const flame = useMemo(() => {
    const hot = new THREE.Color(BREATH_GOLD).lerp(new THREE.Color(1, 1, 1), 0.75);
    return new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOn: { value: 0 },
        uSpread: { value: 1 },
        uCurl: { value: 0 },
        uHot: { value: hot },
        uGold: { value: new THREE.Color(BREATH_GOLD) },
        uCore: { value: new THREE.Color(BREATH_CORE) },
        uSmoke: { value: new THREE.Color(BREATH_CORE).multiplyScalar(0.25) },
      },
    });
  }, []);
  const mats = useMemo(() => {
    const pm = (color: string, size: number) => new THREE.PointsMaterial({ color, size, map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    return {
      ember: pm(BREATH_GOLD, 0.08),
      puff: pm(BREATH_CORE, 0.3),
      glow: new THREE.MeshBasicMaterial({ color: BREATH_CORE, map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    };
  }, [tex]);
  const cone$ = useMemo(() => {
    const g = new THREE.ConeGeometry(0.5, 1, low ? 12 : 24, low ? 4 : 12, true);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, 0.5);
    return g;
  }, [low]);
  useEffect(
    () => () => {
      geos.ember.dispose();
      geos.puff.dispose();
      cone$.dispose();
      flame.dispose();
      tex.dispose();
      Object.values(mats).forEach((m) => m.dispose());
    },
    [geos, cone$, flame, tex, mats],
  );
  // the jaw's glow on nearby surfaces, then the hit flash on the target, as the jaw opens
  useEffect(() => {
    const a = setTimeout(() => flash([from[0], 0.5, from[2]], BREATH_CORE, 6, 0.5), JAW_OPEN * 1000);
    const b = setTimeout(() => flash(to, BREATH_GOLD, 9, 0.35), JAW_OPEN * 1000 + 120);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [from, to]);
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
    const life = THREE.MathUtils.clamp((t - JAW_OPEN) / (LIFE - JAW_OPEN), 0, 1);
    if (cone.current) {
      cone.current.scale.set(1, 1, Math.max(0.05, len * grow));
      cone.current.visible = on > 0;
    }
    const u = flame.uniforms;
    u.uTime.value = t;
    u.uOn.value = on * 1.4;
    u.uSpread.value = 0.7 + 0.8 * life;
    u.uCurl.value = 0.1 + 0.25 * life;
    mats.ember.opacity = on;
    mats.puff.opacity = 0.35 * on;
    // the target glows as the flame arrives, scorched by the time it dies back
    if (glow.current) {
      glow.current.visible = !low && on > 0;
      mats.glow.opacity = Math.sin(Math.PI * Math.min(1, grow)) * 0.8 * on;
    }
    const drift = (g: THREE.BufferGeometry, from0: number, spread: number, rise: number) => {
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < n; i++) {
        const [s, a, b] = seeds[from0 + i];
        const k = (s + (t - JAW_OPEN) * 1.4) % 1;
        p.setXYZ(i, a * k * spread, b * k * spread + k * k * rise, k * len * Math.max(grow, 0.2));
      }
      p.needsUpdate = true;
    };
    drift(geos.ember, 0, 1.0, 0.9);
    drift(geos.puff, n, 0.6, 0.35);
  });
  const rel: [number, number, number] = [to[0] - from[0], 0, to[2] - from[2]];
  const dist = Math.hypot(rel[0], rel[2]);
  return (
    <group position={[from[0], 0.5, from[2]]} rotation={[0, yaw, 0]}>
      {/* the cone points down +z; its apex is the jaw */}
      <group ref={cone} visible={false}>
        <mesh geometry={cone$} material={flame} frustumCulled={false} />
      </group>
      <points geometry={geos.ember} material={mats.ember} frustumCulled={false} />
      {!low && <points geometry={geos.puff} material={mats.puff} frustumCulled={false} />}
      <mesh ref={glow} material={mats.glow} visible={false} position={[0, -0.45, dist]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.3, 1.3]} />
      </mesh>
    </group>
  );
}

/** The 2D flame: layered tongues (gold, ember, red core, a hot heart) with a turbulence-ragged edge, flickering, widening from the token to the target (positions in pixels). */
export function BreathShape2D({ a, b }: { a: [number, number]; b: [number, number] }) {
  const id = useId().replace(/:/g, '');
  const ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  const len = Math.max(20, Math.hypot(b[0] - a[0], b[1] - a[1]) - 14);
  // a flame tongue curling up and back: widest two thirds along, ending in a ragged lick
  const tongue = (w: number, l = len) =>
    `M0,0 C${l * 0.3},${-w * 0.6} ${l * 0.7},${-w * 1.1} ${l},${-w * 0.2} C${l + 10},${-w * 0.1} ${l + 10},${w * 0.1} ${l},${w * 0.3} C${l * 0.7},${w * 1.1} ${l * 0.3},${w * 0.6} 0,0Z`;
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
      <defs>
        <filter id={`flame-${id}`} x="-10%" y="-40%" width="130%" height="180%">
          <feTurbulence type="fractalNoise" baseFrequency="0.05 0.09" numOctaves="2" seed="3" result="n">
            <animate attributeName="baseFrequency" dur="0.5s" values="0.05 0.09;0.06 0.12;0.05 0.09" repeatCount="indefinite" />
          </feTurbulence>
          <feDisplacementMap in="SourceGraphic" in2="n" scale="14" />
        </filter>
      </defs>
      <g transform={`translate(${a[0]} ${a[1]}) rotate(${ang})`}>
        <g filter={`url(#flame-${id})`}>
          <path className="fx2d-breath-outer" d={tongue(len * 0.3)} />
          <path className="fx2d-breath-mid" d={tongue(len * 0.21, len * 0.85)} />
          <path className="fx2d-breath-core" d={tongue(len * 0.12, len * 0.62)} />
          <path className="fx2d-breath-hot" d={tongue(len * 0.06, len * 0.38)} />
        </g>
      </g>
      <circle className="fx2d-hit fx2d-breath-hit" cx={b[0]} cy={b[1]} r={20} />
    </g>
  );
}
