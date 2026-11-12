// Tabletop presentation for the 3D board (wiz-war-8ew.8): a wooden table, warm lamp lighting, thrown dice
// for die rolls, and life dials beside each player's play area. Stand-ins until the table/die/life-dial
// models exist (data/art/manifest.json); see docs/3d-style-guide.md.
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { GameView } from '@wizwar/engine';
import { Model } from './Model3D';

const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Procedural oak planks, drawn once into a canvas texture. */
function woodTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;
  const plank = 64;
  for (let i = 0; i < 512 / plank; i++) {
    const base = 70 + ((i * 37) % 25);
    g.fillStyle = `rgb(${base + 30}, ${base}, ${Math.round(base * 0.6)})`;
    g.fillRect(0, i * plank, 512, plank);
    // grain
    for (let k = 0; k < 40; k++) {
      const y = i * plank + ((k * 97 + i * 13) % plank);
      g.strokeStyle = `rgba(40, 22, 10, ${0.08 + ((k * 7) % 10) / 100})`;
      g.lineWidth = 1 + (k % 3);
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin((x + k * 50) / 70) * 3);
      g.stroke();
    }
    // plank seam and a knot
    g.fillStyle = 'rgba(20, 10, 5, 0.6)';
    g.fillRect(0, i * plank, 512, 2);
    g.fillStyle = 'rgba(50, 28, 12, 0.5)';
    g.beginPath();
    g.ellipse((i * 151) % 512, i * plank + plank / 2, 10, 5, 0, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function Table({ width, height }: { width: number; height: number }) {
  const tex = useMemo(() => {
    const t = woodTexture();
    t.repeat.set((width + 10) / 6, (height + 10) / 6);
    return t;
  }, [width, height]);
  return (
    <Model
      id="table"
      fallback={
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[width / 2, -0.1, height / 2]} receiveShadow>
          <planeGeometry args={[width + 10, height + 10]} />
          <meshStandardMaterial map={tex} roughness={0.75} />
        </mesh>
      }
    />
  );
}

/** Warm lamp over the table, with a cool fill so the stone keeps its colour. */
export function Lighting({ cx, cz, shadows }: { cx: number; cz: number; shadows: boolean }) {
  return (
    <>
      <hemisphereLight args={['#ffe7c4', '#2a1b10', 0.9]} />
      <ambientLight intensity={0.25} color="#b8c4ff" />
      <directionalLight
        position={[cx + 3, 13, cz + 5]}
        color="#ffe2b0"
        intensity={2.4}
        castShadow={shadows}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
      />
      <pointLight position={[cx, 6, cz]} color="#ffb867" intensity={8} distance={22} decay={1.6} />
    </>
  );
}

/**
 * A text label drawn into the scene (canvas texture sprite). Used for always-on labels instead of DOM
 * overlays, which drei's Html removes after the canvas is gone when WebGL fails over to 2D.
 */
function Label({ text, color = '#ffe082', position, scale = 0.32 }: { text: string; color?: string; position: [number, number, number]; scale?: number }) {
  const tex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(26, 20, 16, 0.9)';
    g.strokeStyle = '#f3c96b';
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(3, 3, 122, 58, 12);
    g.fill();
    g.stroke();
    g.fillStyle = color;
    g.font = 'bold 36px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 64, 34);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [text, color]);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <sprite position={position} scale={[scale * 2, scale, 1]} renderOrder={5}>
      <spriteMaterial map={tex} depthTest={false} transparent />
    </sprite>
  );
}

// ---------------------------------------------------------------------------
// Dice

interface Throw {
  id: number;
  value: number;
  from: THREE.Vector3;
}

/** A d4 thrown onto the table next to the roller, tumbling then settling with its result shown. */
function Die({ t, done }: { t: Throw; done: () => void }) {
  const ref = useRef<THREE.Group>(null);
  const start = useRef<number | null>(null);
  const spin = useMemo(() => new THREE.Vector3(7 + (t.id % 3), 5, 9 - (t.id % 4)), [t.id]);
  const [settled, setSettled] = useState(reducedMotion);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    start.current ??= clock.elapsedTime;
    const age = clock.elapsedTime - start.current;
    const roll = reducedMotion ? 1 : Math.min(1, age / 0.9);
    // arc from above the roller, bouncing to a stop half a square away
    g.position.set(t.from.x + roll * 0.6, 0.12 + Math.abs(Math.sin(roll * Math.PI * 2.5)) * (1 - roll) * 0.9, t.from.z + roll * 0.4);
    const slow = 1 - roll;
    g.rotation.set(spin.x * slow, spin.y * slow, spin.z * slow);
    if (roll >= 1 && !settled) setSettled(true);
    if (age > 2.6) done();
  });
  return (
    <group ref={ref}>
      <Model
        id="die"
        fallback={
          <mesh castShadow>
            <tetrahedronGeometry args={[0.16]} />
            <meshStandardMaterial color="#f2e6c9" roughness={0.45} />
          </mesh>
        }
      />
      {settled && <Label text={String(t.value)} position={[0, 0.4, 0]} />}
    </group>
  );
}

export function Dice({ view, posOf }: { view: GameView; posOf: (pid: string) => THREE.Vector3 | null }) {
  const [throws, setThrows] = useState<Throw[]>([]);
  const lastSeq = useRef(view.log.length ? view.log[view.log.length - 1].seq : -1);
  const n = useRef(0);
  useEffect(() => {
    const fresh = view.log.filter((e) => e.seq > lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = fresh[fresh.length - 1].seq;
    const add: Throw[] = [];
    for (const e of fresh) {
      if (e.type !== 'roll' || typeof e.data?.value !== 'number' || !e.playerId) continue;
      const from = posOf(e.playerId);
      if (from) add.push({ id: ++n.current, value: e.data.value, from: from.clone() });
    }
    if (add.length) setThrows((cur) => [...cur, ...add].slice(-6));
  }, [view, posOf]);
  return (
    <group>
      {throws.map((t) => (
        <Die key={t.id} t={t} done={() => setThrows((cur) => cur.filter((x) => x.id !== t.id))} />
      ))}
    </group>
  );
}

// ---------------------------------------------------------------------------
// Life dials

export function LifeDial({ life, color, name, position, rotation }: { life: number; color: string; name: string; position: [number, number, number]; rotation: number }) {
  const ref = useRef<THREE.Group>(null);
  const goal = (Math.max(0, Math.min(life, 20)) / 20) * Math.PI * 2;
  // the pointer wheel turns to the new value
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    g.rotation.y = reducedMotion ? goal : g.rotation.y + (goal - g.rotation.y) * Math.min(1, dt * 5);
  });
  return (
    <group position={position} rotation={[0, rotation, 0]}>
      <Model
        id="life-dial"
        tint={color}
        fallback={
          <group>
            <mesh position={[0, 0.03, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.36, 0.38, 0.06, 32]} />
              <meshStandardMaterial color="#e8d8b0" roughness={0.8} />
            </mesh>
            <mesh position={[0, 0.062, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.28, 0.34, 40]} />
              <meshStandardMaterial color={color} />
            </mesh>
            <group ref={ref} position={[0, 0.07, 0]}>
              <mesh position={[0, 0, -0.17]} castShadow>
                <boxGeometry args={[0.04, 0.02, 0.3]} />
                <meshStandardMaterial color="#3b2412" />
              </mesh>
            </group>
          </group>
        }
      />
      <Label text={`♥ ${Math.max(0, life)}`} color="#ff8a80" position={[0, 0.3, 0]} scale={0.26} />
      <group name={`${name}: ${life} life`} />
    </group>
  );
}
