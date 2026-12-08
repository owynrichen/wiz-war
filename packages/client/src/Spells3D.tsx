// Spell visuals for the 3D board (wiz-war-8ew.7): lasting effects drawn from game state (fog, flood,
// dust clouds, walls of fire) and one-shot bursts for spells that reshape the board (walls of earth,
// created and destroyed walls). All respect prefers-reduced-motion: shown, but still.
import { useFrame, useLoader } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { GameView } from '@wizwar/engine';
import { fxQuality, fxUrl, particles, shareTexture, useFxGeometries, useSheet } from './Fx3D';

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
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ map: flame(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }), []);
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
  const banks = useMemo(
    () =>
      Array.from({ length: Math.max(4, Math.round((width * height) / 6)) }, (_, i) => ({
        x: ((i * 7.3) % width) + 0.5,
        z: ((i * 4.1) % height) + 0.5,
        s: 2.2 + (i % 3) * 0.8,
        v: 0.15 + (i % 4) * 0.05,
      })),
    [width, height],
  );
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
      c.position.x = (((b.x + t * b.v) % width) + width) % width;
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
        const map = shareTexture(sheet.texture);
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

/** Foam and ripple lines on water, drawn once on a canvas (white, alpha), until fx-foam has art. Tiles. */
let foamTex: THREE.Texture | null = null;
function canvasFoam() {
  if (foamTex) return foamTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  let seed = 11;
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  g.strokeStyle = 'rgba(255,255,255,0.8)';
  g.lineCap = 'round';
  // wavy ripple lines, drawn three times over (shifted a tile) so the edges wrap
  for (let i = 0; i < 26; i++) {
    const x = rnd() * 256;
    const y = rnd() * 256;
    const len = 30 + rnd() * 60;
    g.lineWidth = 1 + rnd() * 2.5;
    for (const [dx, dy] of [
      [0, 0],
      [-256, 0],
      [0, -256],
      [-256, -256],
      [256, 0],
      [0, 256],
    ]) {
      g.beginPath();
      for (let k = 0; k <= 12; k++) {
        const px = x + dx + (k / 12) * len;
        const py = y + dy + Math.sin(k * 0.9 + i) * 4;
        if (k) g.lineTo(px, py);
        else g.moveTo(px, py);
      }
      g.stroke();
    }
  }
  g.fillStyle = 'rgba(255,255,255,0.7)';
  for (let i = 0; i < 120; i++) {
    g.beginPath();
    g.arc(rnd() * 256, rnd() * 256, 0.8 + rnd() * 2, 0, Math.PI * 2);
    g.fill();
  }
  foamTex = new THREE.CanvasTexture(c);
  foamTex.wrapS = foamTex.wrapT = THREE.RepeatWrapping;
  return foamTex;
}

/** Flood: water rises in over the board: a deep surface with two layers of foam and ripples drifting across it
 * (fx-foam once it has art), rows of painted wave crests (fx-wave) rolling across and breaking, and foam
 * lapping in rings round every wizard and piece standing in it. */
export function Flood({ width, height, x0 = 0, z0 = 0, pieces = [], walls = [] }: { width: number; height: number; x0?: number; z0?: number; pieces?: [number, number][]; walls?: Wall[] }) {
  return fxUrl('fx-foam') ? (
    <Suspense fallback={<FloodWater width={width} height={height} x0={x0} z0={z0} pieces={pieces} walls={walls} foam={canvasFoam()} />}>
      <PaintedFoamFlood width={width} height={height} x0={x0} z0={z0} pieces={pieces} walls={walls} />
    </Suspense>
  ) : (
    <FloodWater width={width} height={height} x0={x0} z0={z0} pieces={pieces} walls={walls} foam={canvasFoam()} />
  );
}
function PaintedFoamFlood(p: { width: number; height: number; x0: number; z0: number; pieces: [number, number][]; walls: Wall[] }) {
  const tex = useLoader(THREE.TextureLoader, fxUrl('fx-foam')!);
  useMemo(() => {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  }, [tex]);
  return <FloodWater {...p} foam={tex} />;
}
function FloodWater({ width, height, x0, z0, pieces, walls, foam }: { width: number; height: number; x0: number; z0: number; pieces: [number, number][]; walls: Wall[]; foam: THREE.Texture }) {
  const water = useRef<THREE.Mesh>(null);
  const level = useRef(reducedMotion ? 1 : 0);
  const foams = useMemo(
    () =>
      [0.55, 0.35].map((o, i) => {
        const map = shareTexture(foam);
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.repeat.set(width / (1.6 + i), height / (1.6 + i));
        return new THREE.MeshBasicMaterial({ map, color: '#e8f6ff', transparent: true, opacity: o, depthWrite: false });
      }),
    [foam, width, height],
  );
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ map: foam, color: '#f2fbff', transparent: true, opacity: 0.7, depthWrite: false }), [foam]);
  useEffect(
    () => () => {
      foams.forEach((m) => (m.map?.dispose(), m.dispose()));
      ringMat.dispose();
    },
    [foams, ringMat],
  );
  const rings = useRef<THREE.Group>(null);
  useFrame(({ clock }, dt) => {
    level.current = Math.min(1, level.current + dt / 1.5);
    const t = reducedMotion ? 0 : clock.elapsedTime;
    const y = 0.01 + level.current * 0.07 + (reducedMotion ? 0 : Math.sin(t * 1.5) * 0.005);
    if (water.current) {
      water.current.position.y = y;
      (water.current.material as THREE.MeshStandardMaterial).opacity = 0.25 + level.current * 0.3;
    }
    // the foam layers drift in different directions, so the surface churns
    foams[0].map!.offset.set(t * 0.05, t * 0.02);
    foams[1].map!.offset.set(-t * 0.03, t * 0.045);
    foams.forEach((m, i) => (m.opacity = (i ? 0.35 : 0.55) * level.current));
    rings.current?.children.forEach((c, i) => {
      // foam lapping round each piece: swelling and settling
      const k = 1 + 0.12 * Math.sin(t * 2.2 + i * 1.7);
      c.scale.set(k, k, 1);
      c.position.y = y + 0.006;
    });
    ringMat.opacity = 0.7 * level.current;
  });
  return (
    <group position={[x0, 0, z0]}>
      <mesh ref={water} rotation={[-Math.PI / 2, 0, 0]} position={[width / 2, 0.01, height / 2]}>
        <planeGeometry args={[width, height]} />
        <meshStandardMaterial color="#2f7fc1" transparent opacity={0.25} roughness={0.05} metalness={0.3} depthWrite={false} />
      </mesh>
      {foams.map((m, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[width / 2, 0.085 + i * 0.003, height / 2]} material={m} renderOrder={1}>
          <planeGeometry args={[width, height]} />
        </mesh>
      ))}
      <group ref={rings}>
        {pieces.map(([px, pz], i) => (
          <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[px - x0, 0.09, pz - z0]} material={ringMat} renderOrder={1}>
            <ringGeometry args={[0.18, 0.34, 24]} />
          </mesh>
        ))}
      </group>
      {walls.length > 0 && <WallFoam walls={walls} foam={foam} x0={x0} z0={z0} />}
      {fxUrl('fx-wave') && (
        <Suspense fallback={null}>
          <RollingWaves width={width} height={height} />
        </Suspense>
      )}
    </group>
  );
}

/** A wall standing in the flood: its middle, and which way it runs. */
export type Wall = { x: number; z: number; horizontal: boolean };

/** Foam piled against both faces of every wall standing in the water, churning. One instanced draw. */
function WallFoam({ walls, foam, x0, z0 }: { walls: Wall[]; foam: THREE.Texture; x0: number; z0: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => new THREE.PlaneGeometry(1.05, 0.22).rotateX(-Math.PI / 2), []);
  const map = useMemo(() => {
    const m = foam.clone();
    m.wrapS = m.wrapT = THREE.RepeatWrapping;
    m.repeat.set(2, 0.4);
    m.needsUpdate = true;
    return m;
  }, [foam]);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ map, color: '#f4fbff', transparent: true, opacity: 0.85, depthWrite: false }), [map]);
  useEffect(
    () => () => {
      geo.dispose();
      map.dispose();
      mat.dispose();
    },
    [geo, map, mat],
  );
  const n = walls.length * 2;
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    const tmp = new THREE.Object3D();
    walls.forEach((w, i) => {
      for (const side of [0, 1]) {
        const off = (side ? 1 : -1) * 0.13;
        tmp.position.set(w.x - x0 + (w.horizontal ? 0 : off), 0.088, w.z - z0 + (w.horizontal ? off : 0));
        tmp.rotation.set(0, w.horizontal ? 0 : Math.PI / 2, 0);
        tmp.updateMatrix();
        m.setMatrixAt(i * 2 + side, tmp.matrix);
      }
    });
    m.instanceMatrix.needsUpdate = true;
  }, [walls, x0, z0]);
  useFrame(({ clock }) => {
    if (reducedMotion) return;
    const t = clock.elapsedTime;
    // the foam surges along the wall and back
    map.offset.set(Math.sin(t * 0.7) * 0.15 + t * 0.03, t * 0.05);
    mat.opacity = 0.7 + 0.15 * Math.sin(t * 1.9);
  });
  return <instancedMesh ref={ref} args={[geo, mat, n]} frustumCulled={false} renderOrder={1} />;
}

/** Rows of painted wave crests rolling across the water and breaking, over and over, overlapping. */
function RollingWaves({ width, height }: { width: number; height: number }) {
  const sheet = useSheet('fx-wave', 16);
  const n = particles(Math.min(fxQuality.low ? 8 : 22, Math.max(6, Math.round((width * height) / 5))), 2);
  const waves = useMemo(
    () => Array.from({ length: n }, (_, i) => ({ x: ((i * 7.3) % width) + 0.3, z: ((i * 3.7 + (i % 3) * 1.3) % height) + 0.3, ph: (i * 0.37) % 1, s: 0.9 + (i % 4) * 0.25 })),
    [n, width, height],
  );
  const mats = useMemo(
    () =>
      waves.map(() => {
        const map = shareTexture(sheet.texture);
        map.repeat.set(1 / sheet.cols, 1 / sheet.rows);
        return new THREE.SpriteMaterial({ map, color: '#8fcaf5', transparent: true, depthWrite: false, rotation: 0 });
      }),
    [waves, sheet],
  );
  useEffect(() => () => mats.forEach((m) => (m.map?.dispose(), m.dispose())), [mats]);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    ref.current?.children.forEach((c, i) => {
      const w = waves[i];
      // each crest rolls a little way across as it heaves up, breaks and dies, then rises again elsewhere
      const u = reducedMotion ? 0.45 : (t / 2.4 + w.ph) % 1;
      const f = Math.min(sheet.frames - 1, Math.floor(u * sheet.frames));
      mats[i].map!.offset.set((f % sheet.cols) / sheet.cols, 1 - (Math.floor(f / sheet.cols) + 1) / sheet.rows);
      mats[i].opacity = Math.min(1, u * 6, (1 - u) * 4) * 0.9;
      c.position.set((((w.x + u * 0.8) % width) + width) % width, 0.28 * w.s, w.z);
    });
  });
  return (
    <group ref={ref}>
      {waves.map((w, i) => (
        <sprite key={i} material={mats[i]} scale={[0.9 * w.s, 0.9 * w.s, 1]} />
      ))}
    </group>
  );
}

/** The walls standing on the board (printed, created and doors), for foam to pile against. */
function floodWalls(view: GameView): Wall[] {
  return Object.values(view.board.edges)
    .filter((e) => e.kind !== 'open' && !e.destroyed)
    .map((e) => {
      const [t, rest] = e.key.split(':');
      const [x, y] = rest.split(',').map(Number);
      return t === 'h' ? { x: x + 0.5, z: y, horizontal: true } : { x, z: y + 0.5, horizontal: false };
    });
}

/** Board-wide lasting spells. */
export function Ambience({ view }: { view: GameView }) {
  // player-made global effects (specs/012-card-creator 4.7g) borrow the base visuals by their rules: a sight limit is
  // fog, a blocked Fire or Water trait is the flood
  const rules: { rule: string; trait?: string }[] = view.effects.flatMap((e) => e.data?.global?.rules ?? []);
  const fog = hasEffect(view, 'fog') || rules.some((r) => r.rule === 'losMax');
  const flood = hasEffect(view, 'flood') || rules.some((r) => r.rule === 'blockTrait' && (r.trait === 'Fire' || r.trait === 'Water'));
  return (
    <group>
      {fog && <Fog width={view.board.width} height={view.board.height} />}
      {flood && (
        <Flood
          width={view.board.width}
          height={view.board.height}
          pieces={view.players.filter((p) => p.pos).map((p) => [p.pos!.x + 0.5, p.pos!.y + 0.5] as [number, number])}
          walls={floodWalls(view)}
        />
      )}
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
