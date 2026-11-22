// Stylized walls, columns, doors, portals and rubble for the 3D board (wiz-war-8ew.9), following
// docs/3d-style-guide.md: fitted stone with the sector's glow at the base, rune-lit created walls, carved
// columns, banded wooden doors, and stone portal arches with swirling energy. Printed walls and columns are
// instanced (one draw call each). Every piece is a stand-in for its manifest model; when a model exists it
// is used instead (per piece, not instanced).
import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { GameView } from '@wizwar/engine';

type Board = GameView['board'];
import { Model, ModelInstances, modelUrl, type Instance } from './Model3D';

export const WALL_H = 0.42;
export const WALL_T = 0.12;
const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------------------
// Procedural textures (drawn once, shared)

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Deterministic pseudo-random numbers, so textures look the same every load. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Fitted stone blocks with mortar lines and chipped edges. `rough` gives the freshly conjured look. */
function stoneTexture(rough: boolean) {
  return canvasTexture(256, 128, (g) => {
    const r = rng(rough ? 7 : 3);
    g.fillStyle = rough ? '#3b3a3f' : '#2a2b30';
    g.fillRect(0, 0, 256, 128);
    const rows = 4;
    for (let row = 0; row < rows; row++) {
      let x = row % 2 ? -24 : 0;
      while (x < 256) {
        const w = 40 + r() * 36;
        const shade = (rough ? 78 : 62) + Math.floor(r() * 26);
        g.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 8})`;
        const y = row * 32;
        // a slightly irregular block inset by the mortar
        g.beginPath();
        g.moveTo(x + 2 + r() * 2, y + 2 + r() * 2);
        g.lineTo(x + w - 2 - r() * 2, y + 2 + r() * 2);
        g.lineTo(x + w - 2 - r() * 2, y + 30 - r() * 2);
        g.lineTo(x + 2 + r() * 2, y + 30 - r() * 2);
        g.closePath();
        g.fill();
        // speckle and chips
        for (let k = 0; k < 14; k++) {
          g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'}, ${0.05 + r() * 0.08})`;
          g.fillRect(x + r() * w, y + r() * 30, 2 + r() * 3, 1 + r() * 2);
        }
        if (rough) {
          g.strokeStyle = 'rgba(15, 12, 10, 0.6)';
          g.beginPath();
          g.moveTo(x + r() * w, y + 4);
          g.lineTo(x + r() * w, y + 16 + r() * 12);
          g.stroke();
        }
        x += w;
      }
    }
  });
}

/** Glowing rune strokes for created walls (emissive map: black is unlit). */
function runeTexture() {
  return canvasTexture(256, 128, (g) => {
    const r = rng(11);
    g.fillStyle = '#000';
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const cx = 20 + i * 42;
      const cy = 64 + (r() - 0.5) * 30;
      g.beginPath();
      g.moveTo(cx - 8, cy - 14);
      g.lineTo(cx + 6 * (r() - 0.5), cy);
      g.lineTo(cx + 8, cy - 14);
      g.moveTo(cx, cy);
      g.lineTo(cx, cy + 14);
      if (r() < 0.6) {
        g.moveTo(cx - 7, cy + 6);
        g.lineTo(cx + 7, cy + 6);
      }
      g.stroke();
    }
  });
}

/** Vertical oak planks with grain, for doors. */
function woodTexture() {
  return canvasTexture(128, 128, (g) => {
    const r = rng(5);
    for (let i = 0; i < 4; i++) {
      const b = 92 + Math.floor(r() * 30);
      g.fillStyle = `rgb(${b}, ${Math.floor(b * 0.62)}, ${Math.floor(b * 0.34)})`;
      g.fillRect(i * 32, 0, 32, 128);
      g.strokeStyle = 'rgba(40, 20, 8, 0.35)';
      for (let k = 0; k < 6; k++) {
        const x = i * 32 + 4 + r() * 24;
        g.beginPath();
        g.moveTo(x, 0);
        g.bezierCurveTo(x + 4, 40, x - 4, 80, x + 2, 128);
        g.stroke();
      }
      g.fillStyle = 'rgba(15, 8, 4, 0.7)';
      g.fillRect(i * 32, 0, 2, 128);
    }
  });
}

/** Spiral energy for portal mouths (alpha in the texture; tinted by material colour). */
function swirlTexture() {
  return canvasTexture(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 3;
    for (let arm = 0; arm < 3; arm++) {
      g.beginPath();
      for (let t = 0; t < 1; t += 0.02) {
        const a = arm * ((Math.PI * 2) / 3) + t * Math.PI * 3;
        const rad = 6 + t * 54;
        const x = 64 + Math.cos(a) * rad;
        const y = 64 + Math.sin(a) * rad;
        if (t === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
  });
}

let shared: ReturnType<typeof makeShared> | null = null;
function makeShared() {
  const stone = stoneTexture(false);
  const rough = stoneTexture(true);
  return {
    stone: new THREE.MeshStandardMaterial({ map: stone, roughness: 0.92 }),
    rough: new THREE.MeshStandardMaterial({ map: rough, roughness: 1, emissiveMap: runeTexture(), emissive: new THREE.Color('#ffcf6b'), emissiveIntensity: 0.9 }),
    rubble: new THREE.MeshStandardMaterial({ map: rough, roughness: 1, color: '#9a8f86' }),
    wood: woodTexture(),
    swirl: swirlTexture(),
    iron: new THREE.MeshStandardMaterial({ color: '#2b2b30', metalness: 0.7, roughness: 0.45 }),
  };
}
/** Materials and textures shared by every piece (created on first use, inside the WebGL scene). */
export function wallMaterials() {
  shared ??= makeShared();
  return shared;
}

// ---------------------------------------------------------------------------
// Printed walls (instanced) with the sector glow at their base

const SECTOR_GLOW: Record<string, string> = { red: '#ff3d2e', yellow: '#ffd23f', blue: '#3d8bff', green: '#3ddc6a', purple: '#b04dff' };

/** Glow colour of the sector a board point lies in (walls on a sector seam take either side's). */
export function sectorGlowAt(board: Board, x: number, y: number): string {
  return sectorGlowIn(board, x, y) ?? '#f3c96b';
}

function sectorGlowIn(board: Board, x: number, y: number): string | null {
  for (const s of board.sectors) {
    if (x >= s.origin.x && x <= s.origin.x + 5 && y >= s.origin.y && y <= s.origin.y + 5) return SECTOR_GLOW[s.sectorId.split('-')[0]] ?? '#f3c96b';
  }
  return null;
}

/**
 * Glow colours for the two faces of a wall: [front (+Z in the model), back]. Each face takes the colour of
 * the sector it faces, so a wall between two sectors glows in both; an outer wall uses its inner side's.
 */
export function wallSideGlows(board: Board, w: Pick<WallSpot, 'center' | 'horizontal'>): [string, string] {
  const [x, , z] = w.center;
  // the model's +Z faces +z for horizontal walls and +x for vertical ones (turned a quarter about Y)
  const front = w.horizontal ? sectorGlowIn(board, x, z + 0.5) : sectorGlowIn(board, x + 0.5, z);
  const back = w.horizontal ? sectorGlowIn(board, x, z - 0.5) : sectorGlowIn(board, x - 0.5, z);
  return [front ?? back ?? '#f3c96b', back ?? front ?? '#f3c96b'];
}

/** Model for a printed wall's damage: cracked below half its cracks, broken from half until it falls. */
export function wallModelId(cracks = 0, maxCracks: number | null = null): 'wall' | 'wall-cracked' | 'wall-broken' {
  if (cracks <= 0) return 'wall';
  return maxCracks && cracks / maxCracks >= 0.5 ? 'wall-broken' : 'wall-cracked';
}

export interface WallSpot {
  key: string;
  center: [number, number, number];
  horizontal: boolean;
  cracks?: number;
  maxCracks?: number | null;
}

export function PrintedWalls({ walls, board }: { walls: WallSpot[]; board: Board }) {
  const mats = wallMaterials();
  const body = useRef<THREE.InstancedMesh>(null);
  const glow = useRef<THREE.InstancedMesh>(null);
  const len = 1 + WALL_T;
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    const c = new THREE.Color();
    walls.forEach((w, i) => {
      const rot = w.horizontal ? q.identity() : turn;
      m.compose(new THREE.Vector3(w.center[0], WALL_H / 2, w.center[2]), rot, new THREE.Vector3(1, 1, 1));
      body.current?.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(w.center[0], 0.03, w.center[2]), rot, new THREE.Vector3(1, 1, 1));
      glow.current?.setMatrixAt(i, m);
      glow.current?.setColorAt(i, c.set(sectorGlowAt(board, w.center[0], w.center[2])));
    });
    for (const r of [body.current, glow.current]) {
      if (!r) continue;
      r.count = walls.length;
      r.instanceMatrix.needsUpdate = true;
      if (r.instanceColor) r.instanceColor.needsUpdate = true;
      r.computeBoundingSphere();
    }
  }, [walls, board]);
  const geom = useMemo(() => {
    const g = new THREE.BoxGeometry(len, WALL_H, WALL_T);
    // bevel-ish top: scale the texture so blocks keep their proportions on long faces
    g.scale(1, 1, 1);
    return g;
  }, [len]);
  // with models: walls grouped by damage model, each group instanced (one draw call per model part)
  const groups = useMemo(() => {
    const out = new Map<string, Instance[]>();
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    for (const w of walls) {
      const damaged = wallModelId(w.cracks, w.maxCracks);
      const id = modelUrl(damaged) ? damaged : 'wall';
      const [front, back] = wallSideGlows(board, w);
      const matrix = new THREE.Matrix4().compose(new THREE.Vector3(w.center[0], 0, w.center[2]), w.horizontal ? new THREE.Quaternion() : turn, new THREE.Vector3(1, 1, 1));
      out.set(id, [...(out.get(id) ?? []), { matrix, front, back }]);
    }
    return [...out];
  }, [walls, board]);
  if (modelUrl('wall'))
    return (
      <group>
        {groups.map(([id, items]) => (
          <ModelInstances key={id} id={id} items={items} fallback={null} />
        ))}
      </group>
    );
  const n = Math.max(1, walls.length);
  return (
    <group>
      <instancedMesh ref={body} args={[geom, mats.stone, n]} castShadow receiveShadow />
      {/* the sector's colour seeping out along the base, as on the printed boards */}
      <instancedMesh ref={glow} args={[undefined, undefined, n]}>
        <boxGeometry args={[len * 0.96, 0.04, WALL_T + 0.05]} />
        <meshBasicMaterial toneMapped={false} transparent opacity={0.55} />
      </instancedMesh>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Columns (instanced carved pillars)

function pillarGeometry() {
  // profile: plinth, torus moulding, tapered shaft, capital
  // (kept to a few rings: there are ~100 columns, each drawn again for shadows)
  const p: [number, number][] = [
    [0.15, 0],
    [0.15, 0.06],
    [0.1, 0.1],
    [0.09, WALL_H - 0.05],
    [0.14, WALL_H],
    [0.14, WALL_H + 0.05],
    [0, WALL_H + 0.05],
  ];
  return new THREE.LatheGeometry(
    p.map(([x, y]) => new THREE.Vector2(x, y)),
    8,
  );
}

export function Columns({ points }: { points: [number, number][] }) {
  const mats = wallMaterials();
  const ref = useRef<THREE.InstancedMesh>(null);
  const geom = useMemo(pillarGeometry, []);
  useLayoutEffect(() => {
    const r = ref.current;
    if (!r) return;
    const m = new THREE.Matrix4();
    points.forEach(([x, y], i) => r.setMatrixAt(i, m.makeRotationY((x * 7 + y * 3) % 6).setPosition(x, 0, y)));
    r.count = points.length;
    r.instanceMatrix.needsUpdate = true;
    r.computeBoundingSphere();
  }, [points]);
  // with the model: one instanced draw per part, each post turned by a fixed quarter turn for variety
  const items = useMemo<Instance[]>(
    () =>
      points.map(([x, y]) => ({
        matrix: new THREE.Matrix4().makeRotationY(((x * 7 + y * 3) % 4) * (Math.PI / 2)).setPosition(x, 0, y),
        front: '',
        back: '',
      })),
    [points],
  );
  if (modelUrl('column')) return <ModelInstances id="column" items={items} fallback={null} />;
  return <instancedMesh ref={ref} args={[geom, mats.stone, Math.max(1, points.length)]} castShadow receiveShadow />;
}

// ---------------------------------------------------------------------------
// Single pieces

/** Conjured wall of translucent, glowing crystal in the casting wizard's colour; fractures open and
 * crystals snap as it takes cracks. */
export function CreatedWall({ horizontal, color = '#f3c96b', cracks = 0 }: { horizontal: boolean; color?: string; cracks?: number }) {
  const len = 1 + WALL_T;
  return (
    <group rotation={[0, horizontal ? 0 : Math.PI / 2, 0]}>
      {/* the wall lights its surroundings in the caster's colour, less as it is damaged */}
      <pointLight color={color} intensity={3.5 * (1 - 0.2 * Math.min(cracks, 3))} distance={3} decay={1.2} position={[0, 0.25, 0]} />
      <Model
        id="created-wall"
        tint={color}
        glow={color}
        stage={cracks}
        fallback={
          <mesh position={[0, WALL_H / 2 + 0.02, 0]}>
            <boxGeometry args={[len, WALL_H + 0.04, WALL_T * 1.25]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.6} transparent opacity={0.55} depthWrite={false} />
          </mesh>
        }
      />
    </group>
  );
}

/** Banded wooden door; swings open on its hinge when held (toward `away`, the side away from the holder),
 * wards and chains when sealed. Local +Z is the door's front. */
export function Door({ horizontal, open, sealed, away = 'front' }: { horizontal: boolean; open: boolean; sealed: boolean; away?: 'front' | 'back' }) {
  const mats = wallMaterials();
  const hinge = useRef<THREE.Group>(null);
  // a negative turn about Y swings the leaf toward +Z (the front)
  const goal = open ? (away === 'back' ? Math.PI / 2.2 : -Math.PI / 2.2) : 0;
  useFrame((_, dt) => {
    const h = hinge.current;
    if (!h) return;
    h.rotation.y = reducedMotion ? goal : h.rotation.y + (goal - h.rotation.y) * Math.min(1, dt * 6);
  });
  const w = 0.9;
  const h = WALL_H - 0.04;
  return (
    <group rotation={[0, horizontal ? 0 : Math.PI / 2, 0]}>
      {modelUrl('door') && sealed && <pointLight color="#9b6bff" intensity={0.6} distance={1.2} position={[0, h / 2, 0]} />}
      <Model
        id="door"
        swing={goal}
        sealed={sealed}
        fallback={
          // hinged at the left end so it swings like a real door
          <group ref={hinge} position={[-w / 2, 0, 0]}>
            <group position={[w / 2, 0, 0]}>
              <mesh position={[0, h / 2 + 0.01, 0]} castShadow receiveShadow>
                <boxGeometry args={[w, h, WALL_T * 0.6]} />
                <meshStandardMaterial map={mats.wood} roughness={0.85} />
              </mesh>
              {/* iron bands, studs and a ring pull */}
              {[0.09, h - 0.07].map((y) => (
                <mesh key={y} position={[0, y, 0]} material={mats.iron}>
                  <boxGeometry args={[w * 0.98, 0.035, WALL_T * 0.68]} />
                </mesh>
              ))}
              {[-0.3, 0, 0.3].map((x) => (
                <mesh key={x} position={[x, h / 2, WALL_T * 0.32]} material={mats.iron}>
                  <boxGeometry args={[0.03, 0.03, 0.02]} />
                </mesh>
              ))}
              {/* ring pulls on both faces */}
              {[1, -1].map((f) => (
                <mesh key={f} position={[0.3, h / 2 - 0.04, f * WALL_T * 0.36]} material={mats.iron}>
                  <torusGeometry args={[0.035, 0.008, 4, 10]} />
                </mesh>
              ))}
              {sealed && (
                <group>
                  {/* crossed chains and a glowing ward */}
                  {/* on both faces */}
                  {[1, -1].flatMap((f) => [
                    ...[1, -1].map((s) => (
                      <mesh key={`${f}${s}`} position={[0, h / 2, f * WALL_T * 0.36]} rotation={[0, 0, s * 0.42]} material={mats.iron}>
                        <boxGeometry args={[w * 1.02, 0.025, 0.02]} />
                      </mesh>
                    )),
                    <mesh key={`${f}w`} position={[0, h / 2, f * WALL_T * 0.4]}>
                      <ringGeometry args={[0.08, 0.11, 6]} />
                      <meshBasicMaterial color="#b388ff" toneMapped={false} side={THREE.DoubleSide} />
                    </mesh>,
                  ])}
                  <pointLight color="#9b6bff" intensity={0.6} distance={1.2} position={[0, h / 2, 0]} />
                </group>
              )}
            </group>
          </group>
        }
      />
    </group>
  );
}

/** Stone arch with swirling energy, standing on the board edge the portal leads through. */
export function Portal({ color }: { color: string }) {
  const mats = wallMaterials();
  const swirl = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    if (swirl.current && !reducedMotion) swirl.current.rotation.z -= dt * 1.6;
  });
  return (
    <>
      {modelUrl('portal') && <pointLight color={color} intensity={1.2} distance={2} position={[0, 0.4, 0]} />}
      <Model
        id="portal"
        glow={color}
        fallback={
          <group>
            <mesh position={[0, 0.4, 0]} material={mats.stone} castShadow>
              <torusGeometry args={[0.34, 0.07, 10, 32]} />
            </mesh>
            <mesh ref={swirl} position={[0, 0.4, 0]}>
              <circleGeometry args={[0.3, 32]} />
              <meshBasicMaterial map={mats.swirl} color={color} transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false} blending={THREE.AdditiveBlending} />
            </mesh>
            <pointLight color={color} intensity={1.2} distance={2} position={[0, 0.4, 0]} />
          </group>
        }
      />
    </>
  );
}

/** What's left of a destroyed wall: low stumps, fallen blocks and chunks along the open edge. */
export function Rubble({ horizontal }: { horizontal: boolean }) {
  const mats = wallMaterials();
  return (
    <group rotation={[0, horizontal ? 0 : Math.PI / 2, 0]}>
      <Model
        id="rubble"
        fallback={
          <group>
            {[-0.38, -0.2, -0.04, 0.12, 0.3, 0.42].map((o, i) => (
              <mesh key={i} position={[o, 0.04 + (i % 3) * 0.015, ((i * 37) % 7) / 60 - 0.05]} rotation={[i, i * 2, i * 0.5]} material={mats.rubble} castShadow>
                <dodecahedronGeometry args={[0.05 + (i % 3) * 0.025]} />
              </mesh>
            ))}
          </group>
        }
      />
    </group>
  );
}
