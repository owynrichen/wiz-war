// glTF loader and animation player (wiz-war-8ew.2): a separate chunk, loaded only once a real model exists.
import { useAnimations, useGLTF } from '@react-three/drei';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { LOOPING, resolveClip, type Clip } from './animation';

export default function Gltf({ url, clip, tint, glow }: { url: string; clip: Clip; tint?: string; glow?: string }) {
  // Meshopt decoding is bundled; Draco and KTX2 are not used because their decoders load from a CDN (CSP).
  const { scene, animations } = useGLTF(url, false, true);
  const object = useMemo(() => {
    const o = cloneSkinned(scene);
    o.traverse((n) => {
      const mesh = n as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (tint && mat?.name === 'team') {
        mesh.material = mat.clone();
        (mesh.material as THREE.MeshStandardMaterial).color.set(tint);
      }
      if (glow && mat?.name === 'sector-glow') {
        const m = mat.clone();
        m.color.set(glow);
        m.emissive.set(glow);
        mesh.material = m;
      }
    });
    return o;
  }, [scene, tint, glow]);
  const { actions, ref } = useAnimations(animations, object);
  useEffect(() => {
    const name = resolveClip(Object.keys(actions), clip);
    const action = actions[name];
    if (!action) return;
    action.reset().fadeIn(0.2).play();
    if (!LOOPING.includes(name)) {
      // one-shots play once; death holds its last frame
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = name === 'death';
    }
    return () => void action.fadeOut(0.2);
  }, [actions, clip]);
  return <primitive ref={ref} object={object} />;
}
