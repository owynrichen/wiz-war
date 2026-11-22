// glTF loader and animation player (wiz-war-8ew.2): a separate chunk, loaded only once a real model exists.
import { useAnimations, useGLTF } from '@react-three/drei';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { LOOPING, resolveClip, type Clip } from './animation';
import { LOOK_SLOTS, LOOK_VARIANTS, VARIANT_PARTS } from './wizardLook';

// without a look, a kit model shows the first variant of each slot (never all of them at once)
const FIRST_PARTS = LOOK_SLOTS.map((s) => `${s}-${LOOK_VARIANTS[s][0]}`);

export default function Gltf({ url, clip, tint, glow, parts }: { url: string; clip: Clip; tint?: string; glow?: string | [string, string]; parts?: string[] }) {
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
      const mat = (n as THREE.Mesh).isMesh ? ((n as THREE.Mesh).material as THREE.MeshStandardMaterial) : undefined;
      if (mat?.name === 'team') mat.color.copy(tint ? new THREE.Color(tint) : mat.userData.base);
      if (mat?.name?.startsWith('sector-glow')) {
        const colour = mat.name === 'sector-glow-b' ? back : front;
        const [c, e] = mat.userData.base as [THREE.Color, THREE.Color];
        mat.color.copy(colour ? new THREE.Color(colour) : c);
        mat.emissive.copy(colour ? new THREE.Color(colour) : e);
      }
    });
  }, [object, tint, front, back, partsKey]);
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
