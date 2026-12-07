// Steady point-light count (wiz-war-8ew.47). three.js builds the number of point lights into every lit shader, so an
// effect's light coming or going recompiled every material on the board (a 0.2 to 2.5 s hitch on a real GPU). Dark
// stand-in lights fill the gap: when a light arrives a stand-in hides, when it leaves one shows, and the count the
// shaders see stays the same. The count is fixed on the first frame (wiz-war-5d9): it used to rise to the busiest
// moment so far, and each rise recompiled the whole board (170+ programs, 2 to 15 s on a real GPU, and a shader's
// compile time grows steeply with its light count). Past the budget, the lights furthest from the camera go dark.
import { extend, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

/** Room above the starting count for effect lights; past it the furthest lights go dark. */
export const LIGHT_HEADROOM = 4;
/** Every light the shaders see, of any kind (e2e/perf3d.mjs budgets the same number): the headroom never takes the
 * count past it, however many lights the board happened to start with (a match with more glowing treasures or an
 * effect lit at start-up used to fix a count over the budget). */
export const LIGHT_CAP = 14;

// every <pointLight> registers itself, so counting them doesn't walk the whole scene each frame
const live = new Set<THREE.PointLight>();
class TrackedPointLight extends THREE.PointLight {
  constructor(...args: ConstructorParameters<typeof THREE.PointLight>) {
    super(...args);
    this.addEventListener('added', () => live.add(this));
    this.addEventListener('removed', () => live.delete(this));
  }
}

const at = new THREE.Vector3();
const cutOff = new Map<THREE.PointLight, number>();

/** Shown in the scene (every ancestor visible, up to the scene itself), hidden, or cut off from any scene. */
function shownIn(o: THREE.Object3D, scene: THREE.Object3D): 'shown' | 'hidden' | 'detached' {
  let shown = true;
  let a: THREE.Object3D = o;
  for (; a.parent; a = a.parent) shown &&= a.visible;
  if (!(a as THREE.Scene).isScene) return 'detached';
  return a === scene && shown ? 'shown' : 'hidden';
}

let step: (() => void) | null = null;
let held = false;

/** Holds the budget (it does nothing) until settleLightBudget: the start-up prep runs a few frames before every
 * light is lit, and the count fixed then would be too low. */
export function holdLightBudget() {
  held = true;
}

/** Runs the budget now (the start-up prep, before the first visible frame): the count the shaders are built for is
 * fixed here. */
export function settleLightBudget() {
  held = false;
  step?.();
}

export function LightBudget() {
  // <Canvas> registers every three.js class as it mounts, replacing this one (so lights went untracked and every
  // effect light recompiled the board until wiz-war-5d9): register it again before the canvas's lights are made
  useMemo(() => extend({ PointLight: TrackedPointLight }), []);
  const scene = useThree((s) => s.scene);
  const pads = useMemo(() => new THREE.Group(), []);
  const camera = useThree((s) => s.camera);
  const state = useMemo(() => ({ target: -1, muted: new Set<THREE.PointLight>() }), []);
  useEffect(() => {
    pads.name = 'light-pads';
    scene.add(pads);
    return () => void scene.remove(pads);
  }, [scene, pads]);
  const run = () => {
    if (held) return;
    const now = performance.now();
    for (const l of state.muted) l.visible = true;
    state.muted.clear();
    const shown: THREE.PointLight[] = [];
    for (const l of live) {
      const s = shownIn(l, scene);
      if (s === 'shown') shown.push(l);
      // an unmounted piece leaves its lights on a branch that's gone for good, but a mounting one builds its branch
      // before attaching it, so only a light cut off for a few seconds is dropped
      if (s !== 'detached') cutOff.delete(l);
      else if (!cutOff.has(l)) cutOff.set(l, now);
      else if (now - cutOff.get(l)! > 5000) {
        live.delete(l);
        cutOff.delete(l);
      }
    }
    if (state.target < 0) {
      let other = 0;
      scene.traverseVisible((o) => void ((o as THREE.Light).isLight && !(o as THREE.PointLight).isPointLight && other++));
      state.target = Math.max(0, Math.min(shown.length + LIGHT_HEADROOM, LIGHT_CAP - other));
    }
    if (shown.length > state.target) {
      const d = (l: THREE.PointLight) => l.getWorldPosition(at).distanceToSquared(camera.position);
      shown.sort((a, b) => d(b) - d(a));
      for (const l of shown.splice(0, shown.length - state.target)) {
        l.visible = false;
        state.muted.add(l);
      }
    }
    const lit = shown.length;
    const want = state.target - lit;
    while (pads.children.length < want) {
      const l = new THREE.PointLight(0x000000, 0, 0.001);
      l.position.set(0, -100, 0);
      pads.add(l);
    }
    pads.children.forEach((l, i) => (l.visible = i < want));
  };
  useEffect(() => {
    step = run;
    return () => void (step === run && (step = null));
  });
  useFrame(run, -1);
  return null;
}
