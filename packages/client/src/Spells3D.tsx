// Spell visuals for the 3D board (wiz-war-8ew.7): lasting effects drawn from game state (fog, flood,
// dust clouds, walls of fire) and one-shot bursts for spells that reshape the board (walls of earth,
// created and destroyed walls). All respect prefers-reduced-motion: shown, but still.
import { useFrame } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { GameView } from '@wizwar/engine';
import { fxUrl, useFxGeometries, useSheet } from './Fx3D';

const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Soft round puff (white with alpha falloff), tinted by material colour. */
let puffTex: THREE.Texture | null = null;
function puff() {
  if (puffTex) return puffTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.4)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  puffTex = new THREE.CanvasTexture(c);
  return puffTex;
}

/** Flame sheet: bright core fading up into transparent tongues. */
let flameTex: THREE.Texture | null = null;
function flame() {
  if (flameTex) return flameTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 9; i++) {
    const x = 4 + i * 7;
    const h = 70 + ((i * 37) % 50);
    const grad = g.createLinearGradient(0, 128, 0, 128 - h);
    grad.addColorStop(0, 'rgba(255,240,180,1)');
    grad.addColorStop(0.35, 'rgba(255,140,30,0.9)');
    grad.addColorStop(1, 'rgba(255,40,0,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(x - 6, 128);
    g.quadraticCurveTo(x - 4, 128 - h * 0.5, x, 128 - h);
    g.quadraticCurveTo(x + 4, 128 - h * 0.5, x + 6, 128);
    g.fill();
  }
  flameTex = new THREE.CanvasTexture(c);
  flameTex.colorSpace = THREE.SRGBColorSpace;
  return flameTex;
}

export const hasEffect = (view: GameView, suffix: string) => view.effects.some((e) => e.defId === suffix || e.defId.endsWith(`-${suffix}`));

// ---------------------------------------------------------------------------
// Lasting effects

/** Wall of Fire: crossed flame sheets that flicker and sway, with a warm light. */
export function FlameSheet({ length, horizontal }: { length: number; horizontal: boolean }) {
  const a = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!a.current || reducedMotion) return;
    const t = clock.elapsedTime;
    a.current.children.forEach((c, i) => {
      c.scale.y = 0.85 + 0.25 * Math.sin(t * (7 + i) + i) * Math.sin(t * 3.1 + i * 2);
      c.position.x = Math.sin(t * 2 + i) * 0.02;
    });
  });
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: flame(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }),
    [],
  );
  return (
    <group rotation={[0, horizontal ? 0 : Math.PI / 2, 0]}>
      <group ref={a}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} position={[0, 0.3, (i - 1) * 0.04]} material={mat}>
            <planeGeometry args={[length, 0.6]} />
          </mesh>
        ))}
      </group>
      <pointLight color="#ff7a1a" intensity={1.4} distance={2.2} position={[0, 0.35, 0]} />
    </group>
  );
}

/** Dust Cloud: slowly churning puffs of grit filling the square. */
export function DustCloud() {
  const ref = useRef<THREE.Group>(null);
  const puffs = useMemo(() => Array.from({ length: 9 }, (_, i) => ({ a: (i / 9) * Math.PI * 2, r: 0.12 + (i % 3) * 0.1, y: 0.18 + (i % 4) * 0.12, s: 0.45 + (i % 3) * 0.15 })), []);
  useFrame(({ clock }) => {
    if (!ref.current || reducedMotion) return;
    const t = clock.elapsedTime;
    ref.current.children.forEach((c, i) => {
      const p = puffs[i];
      const a = p.a + t * 0.4 * (i % 2 ? 1 : -1);
      c.position.set(Math.cos(a) * p.r, p.y + Math.sin(t + i) * 0.03, Math.sin(a) * p.r);
    });
  });
  return (
    <group ref={ref}>
      {puffs.map((p, i) => (
        <sprite key={i} position={[Math.cos(p.a) * p.r, p.y, Math.sin(p.a) * p.r]} scale={[p.s, p.s, 1]}>
          <spriteMaterial map={puff()} color="#cdbb9a" transparent opacity={0.75} depthWrite={false} />
        </sprite>
      ))}
    </group>
  );
}

/** Fog: low banks of mist drifting across the whole board (painted, churning banks once fx-fog has art). */
export function Fog({ width, height }: { width: number; height: number }) {
  const banks = useMemo(() => Array.from({ length: Math.max(4, Math.round((width * height) / 6)) }, (_, i) => ({ x: ((i * 7.3) % width) + 0.5, z: ((i * 4.1) % height) + 0.5, s: 2.2 + (i % 3) * 0.8, v: 0.15 + (i % 4) * 0.05 })), [width, height]);
  if (!fxUrl('fx-fog')) return <PuffFog banks={banks} width={width} />;
  return (
    <Suspense fallback={<PuffFog banks={banks} width={width} />}>
      <PaintedFog banks={banks} width={width} />
    </Suspense>
  );
}
type Bank = { x: number; z: number; s: number; v: number };
function useDrift(banks: Bank[], width: number) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current || reducedMotion) return;
    const t = clock.elapsedTime;
    ref.current.children.forEach((c, i) => {
      const b = banks[i];
      c.position.x = ((b.x + t * b.v) % width + width) % width;
    });
  });
  return ref;
}
function PuffFog({ banks, width }: { banks: Bank[]; width: number }) {
  const ref = useDrift(banks, width);
  return (
    <group ref={ref}>
      {banks.map((b, i) => (
        <sprite key={i} position={[b.x, 0.35 + (i % 3) * 0.12, b.z]} scale={[b.s, b.s * 0.45, 1]}>
          <spriteMaterial map={puff()} color="#dfe6ee" transparent opacity={0.5} depthWrite={false} />
        </sprite>
      ))}
    </group>
  );
}
function PaintedFog({ banks, width }: { banks: Bank[]; width: number }) {
  const ref = useDrift(banks, width);
  const sheet = useSheet('fx-fog', 16);
  const mats = useMemo(
    () =>
      banks.map(() => {
        const map = sheet.texture.clone();
        map.repeat.set(1 / sheet.cols, 1 / sheet.rows);
        return new THREE.SpriteMaterial({ map, color: '#dfe6ee', transparent: true, opacity: 0.5, depthWrite: false });
      }),
    [banks, sheet],
  );
  useEffect(() => () => mats.forEach((m) => (m.map?.dispose(), m.dispose())), [mats]);
  useFrame(({ clock }) => {
    // each bank churns through the loop at its own place in it
    mats.forEach((m, i) => {
      const f = reducedMotion ? i % sheet.frames : Math.floor(clock.elapsedTime * 5 + i * 5) % sheet.frames;
      m.map!.offset.set((f % sheet.cols) / sheet.cols, 1 - (Math.floor(f / sheet.cols) + 1) / sheet.rows);
    });
  });
  return (
    <group ref={ref}>
      {banks.map((b, i) => (
        <sprite key={i} position={[b.x, 0.3 + (i % 3) * 0.1, b.z]} scale={[b.s * 1.2, b.s * 1.2, 1]} material={mats[i]} />
      ))}
    </group>
  );
}

/** Flood: a sheet of water over the board that rises in when cast and ripples. */
function Flood({ width, height }: { width: number; height: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const level = useRef(reducedMotion ? 1 : 0);
  useFrame(({ clock }, dt) => {
    const m = ref.current;
    if (!m) return;
    level.current = Math.min(1, level.current + dt / 1.5);
    m.position.y = 0.01 + level.current * 0.07 + (reducedMotion ? 0 : Math.sin(clock.elapsedTime * 1.5) * 0.005);
    (m.material as THREE.MeshStandardMaterial).opacity = 0.2 + level.current * 0.25;
  });
  return (
    <mesh ref={ref} rotation={[-Math.PI / 2, 0, 0]} position={[width / 2, 0.01, height / 2]}>
      <planeGeometry args={[width, height]} />
      <meshStandardMaterial color="#2f7fc1" transparent opacity={0.2} roughness={0.05} metalness={0.3} depthWrite={false} />
    </mesh>
  );
}

/** Board-wide lasting spells. */
export function Ambience({ view }: { view: GameView }) {
  return (
    <group>
      {hasEffect(view, 'fog') && <Fog width={view.board.width} height={view.board.height} />}
      {hasEffect(view, 'flood') && <Flood width={view.board.width} height={view.board.height} />}
    </group>
  );
}

// ---------------------------------------------------------------------------
// One-shot bursts

/** Rocks and dust erupting from a point (walls rising or being smashed). */
export function Erupt({ at, color, done }: { at: [number, number, number]; color: string; done: () => void }) {
  const ref = useRef<THREE.Group>(null);
  const start = useRef<number | null>(null);
  const bits = useMemo(() => Array.from({ length: 10 }, (_, i) => new THREE.Vector3(Math.cos(i * 2.4) * 0.6, 1.4 + (i % 3) * 0.5, Math.sin(i * 2.4) * 0.6)), []);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    start.current ??= clock.elapsedTime;
    const t = reducedMotion ? 1 : (clock.elapsedTime - start.current) / 0.9;
    g.children.forEach((c, i) => {
      const v = bits[i];
      if (!v) return;
      c.position.set(v.x * t, Math.max(0, v.y * t - 2.4 * t * t), v.z * t);
      c.visible = t < 1;
    });
    if (t >= 1 && (!reducedMotion || clock.elapsedTime - start.current > 1)) done();
  });
  const chunk = (i: number, geo?: THREE.BufferGeometry) => (
    <mesh key={i} geometry={geo} scale={geo ? 0.8 + (i % 3) * 0.3 : 1}>
      {!geo && <dodecahedronGeometry args={[0.04 + (i % 3) * 0.015]} />}
      <meshStandardMaterial color={color} roughness={1} />
    </mesh>
  );
  const plain = bits.map((_, i) => chunk(i));
  return (
    <group ref={ref} position={at}>
      {fxUrl('fx-rocks') ? (
        <Suspense fallback={plain}>
          <RockChunks n={bits.length} chunk={chunk} />
        </Suspense>
      ) : (
        plain
      )}
    </group>
  );
}
/** The painted stone chunks (fx-rocks), one per bit of the eruption. */
function RockChunks({ n, chunk }: { n: number; chunk: (i: number, geo?: THREE.BufferGeometry) => React.JSX.Element }) {
  const geos = useFxGeometries('fx-rocks');
  return <>{Array.from({ length: n }, (_, i) => chunk(i, geos[i % geos.length]))}</>;
}
