// Spike prototype (wiz-war-7cc.1): 3D board rendered with react-three-fiber.
// Same props contract as the 2D <Board>, so it can share the interaction layer.
import { OrbitControls } from '@react-three/drei';
import { Canvas, useLoader } from '@react-three/fiber';
import { Suspense, useMemo } from 'react';
import * as THREE from 'three';
import { artFor, type GameView } from '@wizwar/engine';
import { colorHex, targetId, type BoardTarget } from './Board';

interface Props {
  view: GameView;
  highlights: Set<string>;
  moveSquares: Set<string>;
  onTarget: (t: BoardTarget) => void;
  me: string | null;
}

const WALL_H = 0.35;
const WALL_T = 0.12;

function Sector({ sectorId, origin, rotation }: { sectorId: string; origin: { x: number; y: number }; rotation: number }) {
  const [color, side] = sectorId.split('-');
  const url = encodeURI(`/${artFor('board', sectorId)?.image ?? `assets/boards/${color} ${side === 'A' ? 'front' : 'back'}.png`}`);
  const tex = useLoader(THREE.TextureLoader, url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  // board space: x right, y down -> world: x right, z down (toward the viewer)
  return (
    <mesh position={[origin.x + 2.5, 0, origin.y + 2.5]} rotation={[-Math.PI / 2, 0, -(rotation * Math.PI) / 2]} receiveShadow>
      <planeGeometry args={[5, 5]} />
      <meshStandardMaterial map={tex} roughness={0.9} />
    </mesh>
  );
}

function Walls({ view }: { view: GameView }) {
  const items = useMemo(() => {
    const out: { key: string; pos: [number, number, number]; size: [number, number, number]; color: string }[] = [];
    for (const e of Object.values(view.board.edges)) {
      if (e.kind === 'open' && !e.overlay) continue;
      const [t, rest] = e.key.split(':');
      const [x, y] = rest.split(',').map(Number);
      const horizontal = t === 'h';
      const pos: [number, number, number] = horizontal ? [x + 0.5, WALL_H / 2, y] : [x, WALL_H / 2, y + 0.5];
      const size: [number, number, number] = horizontal ? [1 + WALL_T, WALL_H, WALL_T] : [WALL_T, WALL_H, 1 + WALL_T];
      const color = e.overlay === 'fire' ? '#ff6d00' : e.kind === 'door' ? (e.heldBy ? '#7cd67c' : '#4fc3f7') : e.createdBy ? '#9aa0a6' : '#1b1b1f';
      out.push({ key: e.key, pos, size, color });
    }
    return out;
  }, [view.board.edges]);
  return (
    <group>
      {items.map((w) => (
        <mesh key={w.key} position={w.pos} castShadow>
          <boxGeometry args={w.size} />
          <meshStandardMaterial color={w.color} roughness={0.7} />
        </mesh>
      ))}
    </group>
  );
}

function Wizards({ view, highlights, me, onTarget }: Pick<Props, 'view' | 'highlights' | 'me' | 'onTarget'>) {
  return (
    <group>
      {view.players
        .filter((p) => p.alive)
        .map((p, i) => {
          const hl = highlights.has(`wz:${p.id}`);
          return (
            <group key={p.id} position={[p.pos.x + 0.5 + (i % 2) * 0.08, 0, p.pos.y + 0.5]}>
              <mesh position={[0, 0.25, 0]} castShadow onClick={(e) => (e.stopPropagation(), onTarget({ kind: 'wizard', playerId: p.id }))}>
                <cylinderGeometry args={[0.18, 0.26, 0.5, 24]} />
                <meshStandardMaterial color={colorHex(p.color)} emissive={hl ? '#f3c96b' : '#000'} emissiveIntensity={hl ? 0.6 : 0} />
              </mesh>
              <mesh position={[0, 0.58, 0]} castShadow>
                <coneGeometry args={[0.2, 0.32, 24]} />
                <meshStandardMaterial color={p.id === me ? '#ffffff' : '#2b2b2b'} />
              </mesh>
            </group>
          );
        })}
    </group>
  );
}

function Squares({ view, highlights, moveSquares, onTarget }: Pick<Props, 'view' | 'highlights' | 'moveSquares' | 'onTarget'>) {
  return (
    <group>
      {Object.keys(view.board.squares).map((k) => {
        const [x, y] = k.split(',').map(Number);
        const hl = highlights.has(targetId({ kind: 'square', pos: { x, y } })!);
        const mv = moveSquares.has(k);
        return (
          <mesh
            key={k}
            position={[x + 0.5, 0.01, y + 0.5]}
            rotation={[-Math.PI / 2, 0, 0]}
            onClick={(e) => (e.stopPropagation(), onTarget({ kind: 'square', pos: { x, y } }))}
          >
            <planeGeometry args={[0.92, 0.92]} />
            <meshBasicMaterial color={hl ? '#f3c96b' : '#7fc4ff'} transparent opacity={hl ? 0.35 : mv ? 0.3 : 0} depthWrite={false} />
          </mesh>
        );
      })}
    </group>
  );
}

export default function Board3D(props: Props) {
  const { view } = props;
  const cx = view.board.width / 2;
  const cz = view.board.height / 2;
  return (
    <div className="board3d" role="img" aria-label="Game board (3D)">
      <Canvas shadows camera={{ position: [cx, 9, cz + 8], fov: 45 }} dpr={[1, 2]}>
        <color attach="background" args={['#0b0d12']} />
        <ambientLight intensity={0.7} />
        <directionalLight position={[cx + 4, 12, cz + 6]} intensity={1.6} castShadow shadow-mapSize={[2048, 2048]} />
        <Suspense fallback={null}>
          {view.board.sectors.map((s, i) => (
            <Sector key={i} sectorId={s.sectorId} origin={s.origin} rotation={s.rotation} />
          ))}
        </Suspense>
        <Walls view={view} />
        <Squares {...props} />
        <Wizards {...props} />
        <OrbitControls target={[cx, 0, cz]} maxPolarAngle={Math.PI / 2.3} minDistance={4} maxDistance={24} enableDamping />
      </Canvas>
    </div>
  );
}
