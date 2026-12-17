// glTF loader and animation player (wiz-war-8ew.2): a separate chunk, loaded only once a real model exists.
import { useAnimations, useGLTF } from '@react-three/drei';
import { extendGltf } from './gltfDecode';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { LOOPING, resolveClip, WALK_SPEED, type Clip } from './animation';
import { loadedModels } from './modelCache';
import { capTextures, shareTextures } from './textureBudget';
import { showWhenCompiled } from './compileFor';
import { applyLook, applyMetalEnvironment, energyLevel, FIRST_PARTS, metalEnvironment, preparePiece } from './modelPrep';
const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** swing: target angle (radians) for a node named "hinge" (doors); dial: the same for a node named "pointer"
 * (the life dial); sealed: grows in a node named "seal";
 * a node named "flame" (the table candle) flickers, stretching from its base (held still under reduced motion);
 * stage: damage taken - shows nodes "crack-1".."crack-n", hides "whole-n" from n on, dims "wall-energy";
 * ghost: see-through, with this opacity;
 * standIn: the stand-in that was showing while this loaded: it fades out as the model fades in (wiz-war-8ew.34). */
export default function Gltf({
  url,
  clip,
  tint,
  glow,
  parts,
  swing,
  sealed,
  stage,
  ghost,
  dial,
  standIn,
}: {
  url: string;
  clip: Clip;
  tint?: string;
  glow?: string | [string, string];
  parts?: string[];
  swing?: number;
  sealed?: boolean;
  stage?: number;
  ghost?: number;
  dial?: number;
  standIn?: ReactNode;
}) {
  // Meshopt decoding is bundled; Draco and KTX2 are not used because their decoders load from a CDN (CSP).
  const { scene, animations } = useGLTF(url, false, false, extendGltf);
  // [front, back]: "sector-glow" and "sector-glow-a" take the front colour, "sector-glow-b" the back
  const [front, back] = typeof glow === 'string' ? [glow, glow] : (glow ?? []);
  const partsKey = (parts ?? FIRST_PARTS).join('|');
  // Cloned once per model: useAnimations binds its actions to the first object it sees, so tint, glow and
  // part changes are applied to this same object below rather than to a fresh clone (wiz-war-8ew.24).
  const object = useMemo(() => (capTextures(scene), shareTextures(scene), preparePiece(scene)), [scene]);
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
    const flame = object.getObjectByName('flame');
    if (flame) flame.traverse((n) => (n.castShadow = false));
    const flameBase = flame?.scale.clone();
    return { hinge: object.getObjectByName('hinge'), pointer, seal, base, grow, spin, energy, flame, flameBase };
  }, [object]);
  useFrame(({ clock }, dt) => {
    const { hinge, pointer, seal, base, grow, spin, energy, flame, flameBase } = driven;
    if (flame && flameBase && !reducedMotion) {
      const s = clock.elapsedTime;
      const k = 1 + 0.12 * Math.sin(s * 9.3) + 0.06 * Math.sin(s * 23.1);
      flame.scale.set(flameBase.x * (2 - k) ** 0.5, flameBase.y * k, flameBase.z * (2 - k) ** 0.5);
      flame.rotation.z = 0.06 * Math.sin(s * 3.7);
    }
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
  const fade = useRef<{ t: number; model: Fader | null; standIn: Fader | null } | null>(null);
  const standInRef = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    loadedModels.add(url);
    if (!fading) return;
    fade.current = { t: 0, model: new Fader(object), standIn: null };
    fade.current.model!.set(0);
    return () => {
      // unmounted mid-fade: hand the real materials back
      fade.current?.model?.end();
      fade.current?.standIn?.end();
      fade.current = null;
    };
  }, [url, object, fading]);
  // its shaders (and the fade's see-through copies) are built off the frame before it shows (wiz-war-tk7o)
  const { camera, scene: board } = useThree();
  useLayoutEffect(() => showWhenCompiled(gl, object, camera, board), [object]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame((_, dt) => {
    const f = fade.current;
    // the stand-in holds until the model can draw
    if (!f || !object.visible) return;
    if (!f.standIn && standInRef.current) f.standIn = new Fader(standInRef.current);
    f.t = Math.min(1, f.t + dt / FADE_SECONDS);
    f.model?.set(f.t);
    f.standIn?.set(1 - f.t);
    if (f.t >= 1) {
      f.model?.end();
      f.standIn?.end();
      if (standInRef.current) standInRef.current.visible = false;
      fade.current = null;
    }
  });
  const { actions, ref } = useAnimations(animations, object);
  // the held prop (wizard kit), whose clip variants (<clip>@<prop>) win over the plain clip
  const prop = partsKey
    .split('|')
    .find((p) => p.startsWith('prop-'))
    ?.slice('prop-'.length);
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
/**
 * Fades one copy of a model (or a stand-in): while fading, each of its meshes draws with its own transparent
 * copy of its material, so copies that share materials (every wizard shares the robe, skin, gold...) never fade
 * or snap each other; end() hands the real materials back. Only the opacity is faded; colours set on the real
 * materials before the fade (team tint, glow) are copied over.
 */
class Fader {
  private meshes: { mesh: THREE.Mesh; real: THREE.Material | THREE.Material[]; fades: THREE.Material[]; opacity: number[] }[] = [];

  constructor(root: THREE.Object3D) {
    root.traverse((n) => {
      const mesh = n as THREE.Mesh;
      if (!mesh.isMesh) return;
      const real = mesh.material;
      const list = Array.isArray(real) ? real : [real];
      const fades = list.map((m) => {
        const c = m.clone();
        c.userData = m.userData; // keep its references (base colours), which clone() would flatten
        c.transparent = true;
        c.depthWrite = false;
        return c;
      });
      mesh.material = Array.isArray(real) ? fades : fades[0];
      this.meshes.push({ mesh, real, fades, opacity: list.map((m) => m.opacity) });
    });
  }

  set(k: number) {
    for (const { fades, opacity } of this.meshes) fades.forEach((m, i) => (m.opacity = opacity[i] * k));
  }

  end() {
    for (const { mesh, real, fades } of this.meshes) {
      mesh.material = real;
      fades.forEach((m) => m.dispose());
    }
    this.meshes = [];
  }
}

// one request per model file: the match's prefetch and the glTF loader share the bytes (and an in-flight request)
THREE.Cache.enabled = true;

/** Fetch a model file into three's cache, so the loader that parses it later makes no second request. */
export function fetchModelFile(url: string): Promise<unknown> {
  return new THREE.FileLoader().setResponseType('arraybuffer').loadAsync(url);
}

/** Start loading a model file in the background (same loader settings as above, so it shares the cache). */
export function preloadModel(url: string): void {
  useGLTF.preload(url, false, false, extendGltf);
}
