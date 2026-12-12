// The big die in 3D (wiz-war-v0yq): the table's ivory d4 (assets/models/die.glb), large, thrown over the table on
// a team-coloured glow, tumbling and settling with the rolled number's corner up (d4.ts). Its own small transparent
// canvas so it stays centred and big whatever the board camera is doing. Lazy, with DiceRoll.tsx.
import { Canvas, useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { DIE_REST, dieLanding } from './d4';

const SCALE = 6;
const LAMP = '#ffe7c4';
const TABLE = '#6b4a2b';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Model } from './Model3D';

function TumblingDie({ value, landed, tumbleMs, index }: { value: number; landed: boolean; tumbleMs: number; index: number }) {
  const ref = useRef<THREE.Group>(null);
  const start = useRef<number | null>(null);
  const spin = useMemo(() => new THREE.Vector3(9 + index, 6 + value, 11 - index), [index, value]);
  const landing = useMemo(() => dieLanding(value), [value]);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    start.current ??= clock.elapsedTime;
    const roll = landed || !tumbleMs ? 1 : Math.min(1, ((clock.elapsedTime - start.current) * 1000) / tumbleMs);
    const slow = (1 - roll) ** 2;
    // thrown in from above and behind, bouncing twice and coming to rest
    g.position.set(0, DIE_REST * SCALE + Math.abs(Math.sin(roll * Math.PI * 2)) * (1 - roll) * 0.7, -(1 - roll) * 0.8);
    g.quaternion.setFromEuler(new THREE.Euler(spin.x * slow, spin.y * slow, spin.z * slow)).multiply(landing);
  });
  return (
    <group ref={ref}>
      <group scale={SCALE}>
        <Model
          id="die"
          fallback={
            <mesh castShadow>
              <tetrahedronGeometry args={[0.16]} />
              <meshStandardMaterial color="#f2e6c9" roughness={0.45} />
            </mesh>
          }
        />
      </group>
    </group>
  );
}

export default function DiceRoll3D({ value, landed, tumbleMs, index, colour }: { value: number; landed: boolean; tumbleMs: number; index: number; colour: string }) {
  return (
    <div className="die-3d" data-testid="die-3d">
      <Canvas
        // the die is only looked at: its canvas must not take taps meant for the board under it (r3f's wrapper sets
        // pointer-events: auto; wiz-war-pjh.1.25, a tap on a creature just summoned landed on the die)
        style={{ pointerEvents: 'none' }}
        camera={{ position: [0, 1.5, 3.4], fov: 35 }}
        dpr={[1, 1.5]}
        gl={{ alpha: true, antialias: true }}
        onCreated={({ camera, gl, scene }) => {
          camera.lookAt(0, -0.05, 0);
          // a soft room to reflect: the die's glossy material reads ivory, not black
          const pmrem = new THREE.PMREMGenerator(gl);
          scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
          pmrem.dispose();
        }}
      >
        {/* the table's warm lamp, plus a key light from the viewer so the face towards you reads */}
        <hemisphereLight args={[LAMP, TABLE, 1.4]} />
        <directionalLight position={[2, 4, 3]} intensity={2.2} color={LAMP} />
        <directionalLight position={[0, 1.2, 3]} intensity={1.8} />
        {/* the roller's colour: a glow on the table under the die */}
        <pointLight position={[0, -0.25, 0.9]} intensity={1.2} distance={2.5} color={colour} />
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.5, 0]}>
          <circleGeometry args={[0.75, 40]} />
          <meshBasicMaterial color={colour} transparent opacity={0.35} />
        </mesh>
        <group position={[0, -0.5, 0]}>
          <TumblingDie value={value} landed={landed} tumbleMs={tumbleMs} index={index} />
        </group>
      </Canvas>
    </div>
  );
}
