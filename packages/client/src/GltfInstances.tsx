// Instanced glTF pieces (wiz-war-8ew.16): one draw call per mesh part for every copy of a model, for pieces
// that fill the board (printed walls). A separate chunk, like Gltf.tsx. Glow materials ("sector-glow",
// "sector-glow-a", "sector-glow-b") become unlit additive light, tinted per instance with each copy's
// front or back colour.
import { useGLTF } from '@react-three/drei';
import { extendGltf } from './gltfDecode';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { capTextures, shareTextures } from './textureBudget';
import { showWhenCompiled } from './compileFor';

export interface Instance {
  matrix: THREE.Matrix4;
  /** glow colour for the front (+Z) face, and the back */
  front: string;
  back: string;
}

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  matrix: THREE.Matrix4;
  glow?: 'front' | 'back';
}

export default function GltfInstances({ url, items, node }: { url: string; items: Instance[]; node?: string }) {
  const { scene } = useGLTF(url, false, false, extendGltf);
  const parts = useMemo(() => {
    capTextures(scene);
    shareTextures(scene);
    scene.updateMatrixWorld(true);
    const out: Part[] = [];
    scene.traverse((n) => {
      const mesh = n as THREE.Mesh;
      if (!mesh.isMesh) return;
      // only the meshes under one named node of a kit (an artifact of artifacts.glb), when asked
      if (node) {
        let a: THREE.Object3D | null = mesh;
        while (a && a.name !== node) a = a.parent;
        if (!a) return;
      }
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const base = { geometry: mesh.geometry, matrix: mesh.matrixWorld.clone() };
      if (mat.name?.startsWith('sector-glow'))
        out.push({
          ...base,
          material: new THREE.MeshBasicMaterial({ map: mat.map ?? mat.emissiveMap, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
          glow: mat.name === 'sector-glow-b' ? 'back' : 'front',
        });
      else out.push({ ...base, material: mat });
    });
    return out;
  }, [scene, node]);
  return (
    <>
      {parts.map((p, i) => (
        // recreated when the count changes: an InstancedMesh can't grow
        <InstancedPart key={`${i}:${items.length}`} part={p} items={items} />
      ))}
    </>
  );
}

function InstancedPart({ part, items }: { part: Part; items: Instance[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  // built off the frame before it shows (the artifact piles arrive after the start-up prep on slow devices, wiz-war-tk7o)
  const { gl, camera, scene } = useThree();
  useLayoutEffect(() => (ref.current ? showWhenCompiled(gl, ref.current, camera, scene) : undefined), [part]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const r = ref.current;
    if (!r) return;
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    items.forEach((it, i) => {
      r.setMatrixAt(i, m.multiplyMatrices(it.matrix, part.matrix));
      if (part.glow) r.setColorAt(i, c.set(it[part.glow]));
    });
    r.instanceMatrix.needsUpdate = true;
    if (r.instanceColor) r.instanceColor.needsUpdate = true;
    r.computeBoundingSphere();
  }, [items, part]);
  return <instancedMesh ref={ref} args={[part.geometry, part.material, items.length]} castShadow={!part.glow} receiveShadow={!part.glow} />;
}
