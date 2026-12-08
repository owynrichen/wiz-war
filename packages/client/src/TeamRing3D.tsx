// Team patterns in the 3D scene (wiz-war-ce5, teamPatterns.ts): a flat ring under homes, wizards and treasures in the
// team colour with its pattern painted over it, so it reads from above (and in the 2D board's top-down renders).
// Every ring uses the same material kind (basic, with a map, transparent) whether patterns are on or off: off uses a
// plain white map tinted the team colour, so switching patterns never builds a new shader.
import { useMemo } from 'react';
import * as THREE from 'three';
import { inkFor, patternFor, TILE, TILE_PATH, usePatternsOn } from './teamPatterns';

const textures = new Map<string, THREE.Texture>();
const PX = 64;

let plain: THREE.Texture | null = null;
function plainTexture(): THREE.Texture {
  if (!plain) {
    plain = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    plain.needsUpdate = true;
  }
  return plain;
}

/** The colour's pattern tile as a repeating texture (cached per colour and repeat), or null where it can't draw. */
export function teamPatternTexture(colour: string, hex: string, repeat: number): THREE.Texture | null {
  const kind = patternFor(colour);
  if (!kind || typeof document === 'undefined' || typeof Path2D === 'undefined') return null;
  const key = `${colour}|${hex}|${repeat}`;
  let tex = textures.get(key);
  if (tex) return tex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, PX, PX);
  ctx.scale(PX / TILE, PX / TILE);
  ctx.fillStyle = inkFor(hex);
  ctx.fill(new Path2D(TILE_PATH[kind]));
  tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 4;
  textures.set(key, tex);
  return tex;
}

/** A flat team ring on the floor: the team colour, with its pattern when Team patterns are on. */
export function TeamRing({ colour, hex, inner, outer, y = 0.015, opacity = 0.85 }: { colour: string; hex: string; inner: number; outer: number; y?: number; opacity?: number }) {
  const on = usePatternsOn();
  // about one pattern tile per 0.09 of a square, so the shapes stay readable from the table view and on a phone
  const repeat = Math.max(2, Math.round((outer * 2) / 0.09));
  const map = useMemo(() => (on ? teamPatternTexture(colour, hex, repeat) : null), [on, colour, hex, repeat]);
  return (
    <mesh position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[inner, outer, 48]} />
      {/* with a pattern the texture carries the colour; without, a white map takes the team colour */}
      <meshBasicMaterial map={map ?? plainTexture()} color={map ? '#ffffff' : hex} transparent opacity={opacity} />
    </mesh>
  );
}
