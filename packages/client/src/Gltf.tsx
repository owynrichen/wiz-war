// glTF loader and animation player (wiz-war-8ew.2): a separate chunk, loaded only once a real model exists.
import { useAnimations, useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { LOOPING, resolveClip, type Clip } from './animation';
import { LOOK_SLOTS, LOOK_VARIANTS, VARIANT_PARTS } from './wizardLook';

// without a look, a kit model shows the first variant of each slot (never all of them at once)
const FIRST_PARTS = LOOK_SLOTS.map((s) => `${s}-${LOOK_VARIANTS[s][0]}`);
const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** swing: target angle (radians) for a node named "hinge" (doors); sealed: grows in a node named "seal";
 * stage: damage taken - shows nodes "crack-1".."crack-n", hides "whole-n" from n on, dims "wall-energy". */
export default function Gltf({ url, clip, tint, glow, parts, swing, sealed, stage }: { url: string; clip: Clip; tint?: string; glow?: string | [string, string]; parts?: string[]; swing?: number; sealed?: boolean; stage?: number }) {
  // Meshopt decoding is bundled; Draco and KTX2 are not used because their decoders load from a CDN (CSP).
  const { scene, animations } = useGLTF(url, false, true);
  // [front, back]: "sector-glow" and "sector-glow-a" take the front colour, "sector-glow-b" the back
  const [front, back] = typeof glow === 'string' ? [glow, glow] : (glow ?? []);
  const partsKey = (parts ?? FIRST_PARTS).join('|');
  // Cloned once per model: useAnimations binds its actions to the first object it sees, so tint, glow and
  // part changes are applied to this same object below rather than to a fresh clone (wiz-war-8ew.24).
  const object = useMemo(() => {
    const o = cloneSkinned(scene);
    o.traverse((n) => {
      const mesh = n as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat?.name === 'team') {
        mesh.material = mat.clone();
        mesh.material.userData.base = mat.color.clone();
      }
      if (mat?.name === 'wall-energy') {
        // translucent, glowing crystal (created wall): seen through, lit from within, both sides
        const m = mat.clone();
        m.transparent = true;
        m.opacity = 0.55;
        m.depthWrite = false;
        m.side = THREE.DoubleSide;
        m.userData.base = [mat.color.clone(), mat.emissive.clone()];
        mesh.material = m;
        mesh.castShadow = false;
        return;
      }
      if (mat?.name === 'portal-energy' || mat?.name === 'rune-glow') {
        // light seen from both sides, tinted with the glow colour; a portal's spiral turns about the map's centre
        const map = mat.map?.clone() ?? null;
        map?.center.set(0.5, 0.5);
        const m = new THREE.MeshBasicMaterial({ name: mat.name, map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
        m.userData.base = [m.color.clone(), m.color.clone()];
        mesh.material = m;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        return;
      }
      if (mat?.name?.startsWith('sector-glow')) {
        // light, not surface: added on top of what's behind it, so the uplight fades into the stone
        const m = mat.clone();
        m.blending = THREE.AdditiveBlending;
        m.depthWrite = false;
        m.userData.base = [mat.color.clone(), mat.emissive.clone()];
        mesh.material = m;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      }
    });
    return o;
  }, [scene]);
  useLayoutEffect(() => {
    const show = new Set(partsKey.split('|'));
    object.traverse((n) => {
      // interchangeable parts (wizard kit): only the chosen variant of each slot is shown
      if (VARIANT_PARTS.has(n.name)) n.visible = show.has(n.name);
      // damage stages (created wall): crack-n shows once the piece has taken n cracks
      const crack = /^crack-(\d+)$/.exec(n.name);
      if (crack) n.visible = (stage ?? 0) >= Number(crack[1]);
      // ...and whole-n (a part that breaks off at n cracks) shows only until then
      const whole = /^whole-(\d+)$/.exec(n.name);
      if (whole) n.visible = (stage ?? 0) < Number(whole[1]);
      const mat = (n as THREE.Mesh).isMesh ? ((n as THREE.Mesh).material as THREE.MeshStandardMaterial) : undefined;
      if (mat?.name === 'team') mat.color.copy(tint ? new THREE.Color(tint) : mat.userData.base);
      if (mat?.name === 'wall-energy') {
        const [c, e] = mat.userData.base as THREE.Color[];
        mat.color.copy(tint ? new THREE.Color(tint) : c);
        mat.emissive.copy(tint ? new THREE.Color(tint) : e);
        return;
      }
      if (mat?.name === 'portal-energy' || mat?.name === 'rune-glow') {
        mat.color.copy(front ? new THREE.Color(front) : (mat.userData.base as THREE.Color[])[0]);
        return;
      }
      if (mat?.name?.startsWith('sector-glow')) {
        const colour = mat.name === 'sector-glow-b' ? back : front;
        const [c, e] = mat.userData.base as [THREE.Color, THREE.Color];
        mat.color.copy(colour ? new THREE.Color(colour) : c);
        mat.emissive.copy(colour ? new THREE.Color(colour) : e);
      }
    });
  }, [object, tint, front, back, partsKey, stage]);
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
    return { hinge: object.getObjectByName('hinge'), seal, base, grow, spin, energy };
  }, [object]);
  useFrame(({ clock }, dt) => {
    const { hinge, seal, base, grow, spin, energy } = driven;
    if (!reducedMotion) for (const t of spin) t.rotation -= dt * 1.6;
    if (energy.length) {
      // a damaged created wall dims with each crack, and flickers once badly cracked
      const d = Math.min(stage ?? 0, 3);
      const flicker = d >= 3 && !reducedMotion ? 0.75 + 0.25 * Math.sin(clock.elapsedTime * 13) * Math.sin(clock.elapsedTime * 3.1) : 1;
      for (const m of energy) {
        m.emissiveIntensity = (0.9 - 0.2 * d) * flicker;
        m.opacity = 0.6 - 0.07 * d;
      }
    }
    const k = reducedMotion ? 1 : Math.min(1, dt * 6);
    if (hinge) hinge.rotation.y += ((swing ?? 0) - hinge.rotation.y) * k;
    if (seal) {
      grow.s += ((sealed ? 1 : 0) - grow.s) * k;
      seal.scale.copy(base).multiplyScalar(Math.max(grow.s, 1e-4));
      seal.visible = grow.s > 0.01;
    }
  });
  const { actions, ref } = useAnimations(animations, object);
  // the held prop (wizard kit), whose clip variants (<clip>@<prop>) win over the plain clip
  const prop = partsKey.split('|').find((p) => p.startsWith('prop-'))?.slice('prop-'.length);
  useEffect(() => {
    const name = resolveClip(Object.keys(actions), clip);
    const action = (prop && actions[`${name}@${prop}`]) || actions[name];
    if (!action) return;
    action.reset().fadeIn(0.2).play();
    if (!LOOPING.includes(name)) {
      // one-shots play once; death holds its last frame
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = name === 'death';
    }
    return () => void action.fadeOut(0.2);
  }, [actions, clip, prop]);
  return <primitive ref={ref} object={object} />;
}
