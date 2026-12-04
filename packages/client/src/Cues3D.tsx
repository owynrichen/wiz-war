// Direction choices on the 3D board (wiz-war-3e3.15): a ghosted path along the table from the piece to where it
// ends, an arrowhead, and the end square to click (the shared click-versus-drag rule). Also keeps the view's yaw for
// the arrow keys, so they pick the way they point on screen.
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect } from 'react';
import * as THREE from 'three';
import { boardView, cueEnd, yawFromForward, type BoardCue, type CueLayer } from './dirCues';
import { gesture } from './pointerGesture';

const GOLD = '#f3c96b';
const forward = new THREE.Vector3();

/** Writes the camera's yaw on the table into boardView every frame. */
export function YawTracker() {
  // the 2D board is always seen top up
  useEffect(() => () => void (boardView.yaw = 0), []);
  useFrame(({ camera }) => {
    camera.getWorldDirection(forward);
    if (Math.hypot(forward.x, forward.z) > 1e-4) boardView.yaw = yawFromForward(forward.x, forward.z);
  });
  return null;
}

const centre = (p: { x: number; y: number }, h = 0.05) => new THREE.Vector3(p.x + 0.5, h, p.y + 0.5);

function Cue({ cue, on, dim, layer }: { cue: BoardCue; on: boolean; dim: boolean; layer: CueLayer }) {
  const pts = [cue.from, ...cue.path].map((p) => centre(p));
  const end = cueEnd(cue);
  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  const heading = Math.atan2(last.x - prev.x, last.z - prev.z);
  const opacity = on ? 0.9 : dim ? 0.25 : 0.55;
  const handlers = {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (gesture.dragged) return;
      layer.pick(cue);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      layer.hover(cue.key);
      document.body.style.cursor = 'pointer';
    },
    onPointerOut: () => {
      layer.hover(null);
      document.body.style.cursor = '';
    },
  };
  return (
    <group name={`cue:${cue.key}`} userData={{ cue: cue.key, dir: cue.dir }}>
      {pts.slice(1).map((b, i) => {
        const a = pts[i];
        // a segment from square to square (a portal or a wrap jumps: drawn short, from the square it leaves)
        const far = a.distanceTo(b) > 1.01;
        const to = far ? a.clone().add(b.clone().sub(a).setLength(0.45)) : b;
        const mid = a.clone().add(to).multiplyScalar(0.5);
        const len = a.distanceTo(to);
        return (
          <mesh key={i} position={mid} rotation={[0, Math.atan2(to.x - a.x, to.z - a.z), 0]} renderOrder={3}>
            <boxGeometry args={[on ? 0.14 : 0.1, 0.01, len]} />
            <meshBasicMaterial color={GOLD} transparent opacity={opacity} depthWrite={false} />
          </mesh>
        );
      })}
      {cue.path.slice(0, -1).map((p) => (
        <mesh key={`${p.x},${p.y}`} position={centre(p, 0.02)} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
          <planeGeometry args={[0.8, 0.8]} />
          <meshBasicMaterial color={GOLD} transparent opacity={opacity * 0.25} depthWrite={false} />
        </mesh>
      ))}
      <mesh position={[last.x, 0.08, last.z]} rotation={[Math.PI / 2, 0, -heading]} renderOrder={4}>
        <coneGeometry args={[0.16, 0.3, 3]} />
        <meshBasicMaterial color={on ? '#ffffff' : GOLD} transparent opacity={Math.min(1, opacity + 0.2)} depthWrite={false} />
      </mesh>
      {/* the end square: the thing to click (raised a little so it takes the pointer over the board's squares) */}
      <mesh position={centre(end, 0.03)} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3} {...handlers}>
        <planeGeometry args={[0.94, 0.94]} />
        <meshBasicMaterial color={on ? '#ffffff' : GOLD} transparent opacity={opacity * 0.5} depthWrite={false} />
      </mesh>
    </group>
  );
}

export function Cues3D({ layer }: { layer: CueLayer }) {
  return (
    <group>
      {layer.cues.map((c) => (
        <Cue key={c.key} cue={c} on={c.key === layer.active} dim={!!layer.active && c.key !== layer.active} layer={layer} />
      ))}
    </group>
  );
}
