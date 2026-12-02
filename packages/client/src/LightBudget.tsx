// Steady point-light count (wiz-war-8ew.47). three.js builds the number of point lights into every lit shader, so an
// effect's light coming or going recompiled every material on the board (a 0.2 to 2.5 s hitch on a real GPU). Dark
// stand-in lights fill the gap: when a light arrives a stand-in hides, when it leaves one shows, and the count the
// shaders see stays the same. The count only ever rises (to the busiest moment so far), so each rise costs one
// recompile rather than two per effect.
import { extend, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

/** Room left above the starting count for effect lights before a recompile is needed. */
export const LIGHT_HEADROOM = 4;

// every <pointLight> registers itself, so counting them doesn't walk the whole scene each frame
const live = new Set<THREE.PointLight>();
class TrackedPointLight extends THREE.PointLight {
  constructor(...args: ConstructorParameters<typeof THREE.PointLight>) {
    super(...args);
    this.addEventListener('added', () => live.add(this));
    this.addEventListener('removed', () => live.delete(this));
  }
}
extend({ PointLight: TrackedPointLight });

/** Shown in the scene (every ancestor visible, up to the scene itself), hidden, or cut off from any scene. */
function shownIn(o: THREE.Object3D, scene: THREE.Object3D): 'shown' | 'hidden' | 'detached' {
  let shown = true;
  let a: THREE.Object3D = o;
  for (; a.parent; a = a.parent) shown &&= a.visible;
  if (!(a as THREE.Scene).isScene) return 'detached';
  return a === scene && shown ? 'shown' : 'hidden';
}

export function LightBudget() {
  const scene = useThree((s) => s.scene);
  const pads = useMemo(() => new THREE.Group(), []);
  const state = useMemo(() => ({ target: -1 }), []);
  useEffect(() => {
    pads.name = 'light-pads';
    scene.add(pads);
    return () => void scene.remove(pads);
  }, [scene, pads]);
  useFrame(() => {
    let lit = 0;
    for (const l of live) {
      const s = shownIn(l, scene);
      if (s === 'shown') lit++;
      // an unmounted piece leaves its lights on a branch that's gone for good
      else if (s === 'detached') live.delete(l);
    }
    if (state.target < 0) state.target = lit + LIGHT_HEADROOM;
    state.target = Math.max(state.target, lit);
    const want = state.target - lit;
    while (pads.children.length < want) {
      const l = new THREE.PointLight(0x000000, 0, 0.001);
      l.position.set(0, -100, 0);
      pads.add(l);
    }
    pads.children.forEach((l, i) => (l.visible = i < want));
  }, -1);
  return null;
}
