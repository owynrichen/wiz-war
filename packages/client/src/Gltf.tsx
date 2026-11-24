// glTF loader and animation player (wiz-war-8ew.2): a separate chunk, loaded only once a real model exists.
import { useAnimations, useGLTF } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { LOOPING, resolveClip, WALK_SPEED, type Clip } from './animation';
import { loadedModels } from './modelCache';
import { applyLook, applyMetalEnvironment, energyLevel, FIRST_PARTS, metalEnvironment, preparePiece } from './modelPrep';
const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** swing: target angle (radians) for a node named "hinge" (doors); dial: the same for a node named "pointer"
 * (the life dial); sealed: grows in a node named "seal";
 * stage: damage taken - shows nodes "crack-1".."crack-n", hides "whole-n" from n on, dims "wall-energy";
 * ghost: see-through, with this opacity;
 * standIn: the stand-in that was showing while this loaded: it fades out as the model fades in (wiz-war-8ew.34). */
export default function Gltf({ url, clip, tint, glow, parts, swing, sealed, stage, ghost, dial, standIn }: { url: string; clip: Clip; tint?: string; glow?: string | [string, string]; parts?: string[]; swing?: number; sealed?: boolean; stage?: number; ghost?: number; dial?: number; standIn?: ReactNode }) {
  // Meshopt decoding is bundled; Draco and KTX2 are not used because their decoders load from a CDN (CSP).
  const { scene, animations } = useGLTF(url, false, true);
  // [front, back]: "sector-glow" and "sector-glow-a" take the front colour, "sector-glow-b" the back
  const [front, back] = typeof glow === 'string' ? [glow, glow] : (glow ?? []);
  const partsKey = (parts ?? FIRST_PARTS).join('|');
  // Cloned once per model: useAnimations binds its actions to the first object it sees, so tint, glow and
  // part changes are applied to this same object below rather than to a fresh clone (wiz-war-8ew.24).
  const object = useMemo(() => preparePiece(scene), [scene]);
  // metals (gold, iron) reflect a soft studio environment, so they read as metal rather than black
  const gl = useThree((s) => s.gl);
  useLayoutEffect(() => applyMetalEnvironment(object, metalEnvironment(gl)), [object, gl]);
  useLayoutEffect(() => applyLook(object, { tint, glow: front ? [front, back ?? front] : undefined, parts: partsKey.split('|'), stage, ghost }), [object, tint, front, back, partsKey, stage, ghost]);
  // driven parts: a door's hinge eases toward its angle and its seal grows in and shrinks away; a portal's
  // energy spiral turns
  const driven = useMemo(() => {
    const seal = object.getObjectByName('seal');
    // the node's own scale (meshopt quantization keeps a scale there), and the grow-in amount (0..1), which
    // starts in the current state so a model that loads unsealed doesn't shrink its seal away
    const base = seal?.scale.clone() ?? new THREE.Vector3(1, 1, 1);
    const grow = { s: sealed ? 1 : 0 };
    if (seal) {
      seal.scale.copy(base).multiplyScalar(Math.max(grow.s, 1e-4));
      seal.visible = grow.s > 0.01;
    }
    const spin: THREE.Texture[] = [];
    const energy: THREE.MeshStandardMaterial[] = [];
    object.traverse((n) => {
      const m = (n as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.name === 'portal-energy' && m.map && !spin.includes(m.map)) spin.push(m.map);
      if (m?.name === 'wall-energy' && !energy.includes(m)) energy.push(m);
    });
    const pointer = object.getObjectByName('pointer');
    // starts at its value, so a dial that loads mid-game doesn't sweep round from zero
    if (pointer && dial !== undefined) pointer.rotation.y = dial;
    return { hinge: object.getObjectByName('hinge'), pointer, seal, base, grow, spin, energy };
  }, [object]);
  useFrame(({ clock }, dt) => {
    const { hinge, pointer, seal, base, grow, spin, energy } = driven;
    if (!reducedMotion) for (const t of spin) t.rotation -= dt * 1.6;
    if (energy.length) {
      // a damaged created wall dims with each crack, and flickers once badly cracked
      const d = Math.min(stage ?? 0, 3);
      const flicker = d >= 3 && !reducedMotion ? 0.75 + 0.25 * Math.sin(clock.elapsedTime * 13) * Math.sin(clock.elapsedTime * 3.1) : 1;
      for (const m of energy) Object.assign(m, energyLevel(d, flicker));
    }
    const k = reducedMotion ? 1 : Math.min(1, dt * 6);
    if (hinge) hinge.rotation.y += ((swing ?? 0) - hinge.rotation.y) * k;
    if (pointer && dial !== undefined) pointer.rotation.y += (dial - pointer.rotation.y) * Math.min(1, k * 0.8);
    if (seal) {
      grow.s += ((sealed ? 1 : 0) - grow.s) * k;
      seal.scale.copy(base).multiplyScalar(Math.max(grow.s, 1e-4));
      seal.visible = grow.s > 0.01;
    }
  });
  // crossfade from the stand-in: the model's materials fade up from clear while the stand-in fades away
  // held from mount: once this model counts as loaded, the parent stops passing the stand-in
  const [fadeFrom] = useState(() => (reducedMotion ? undefined : standIn));
  const fading = fadeFrom !== undefined;
  const fade = useRef({ t: 0, done: !fading });
  const standInRef = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    loadedModels.add(url);
    if (fading) setOpacity(object, 0);
  }, [url, object, fading]);
  useFrame((_, dt) => {
    const f = fade.current;
    if (f.done) return;
    f.t = Math.min(1, f.t + dt / FADE_SECONDS);
    setOpacity(object, f.t);
    if (standInRef.current) setOpacity(standInRef.current, 1 - f.t);
    if (f.t >= 1) {
      f.done = true;
      if (standInRef.current) standInRef.current.visible = false;
    }
  });
  const { actions, ref } = useAnimations(animations, object);
  // the held prop (wizard kit), whose clip variants (<clip>@<prop>) win over the plain clip
  const prop = partsKey.split('|').find((p) => p.startsWith('prop-'))?.slice('prop-'.length);
  useEffect(() => {
    const name = resolveClip(Object.keys(actions), clip);
    const action = (prop && actions[`${name}@${prop}`]) || actions[name];
    if (!action) return;
    // walk cycles last exactly one square at walk speed, so the feet don't skate
    action.timeScale = name.startsWith('walk') ? action.getClip().duration * WALK_SPEED : 1;
    action.reset().fadeIn(0.2).play();
    if (!LOOPING.includes(name)) {
      // one-shots play once; death holds its last frame
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = name === 'death';
    }
    return () => void action.fadeOut(0.2);
  }, [actions, clip, prop]);
  return (
    <>
      <primitive ref={ref} object={object} />
      {fading && <group ref={standInRef}>{fadeFrom}</group>}
    </>
  );
}

const FADE_SECONDS = 0.4;
/** Each material's own opacity and transparency, saved before a fade first touches it. */
const original = new WeakMap<THREE.Material, { opacity: number; transparent: boolean; depthWrite: boolean }>();

/** Fade every material under `root` to `k` of its own opacity (1 restores it exactly). Materials can be shared
 * between copies of a model, but copies that load together fade together, and later copies don't fade. */
function setOpacity(root: THREE.Object3D, k: number) {
  root.traverse((n) => {
    const mesh = n as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!original.has(m)) original.set(m, { opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite });
      const o = original.get(m)!;
      if (k >= 1) {
        Object.assign(m, o);
        original.delete(m);
        // three.js compiles opaque materials to ignore opacity: switching transparency needs a recompile
        m.needsUpdate = true;
      } else {
        if (!m.transparent) m.needsUpdate = true;
        m.transparent = true;
        m.depthWrite = false;
        m.opacity = o.opacity * k;
      }
    }
  });
}

/** Start loading a model file in the background (same loader settings as above, so it shares the cache). */
export function preloadModel(url: string): void {
  useGLTF.preload(url, false, true);
}
