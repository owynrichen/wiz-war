// Wizard LODs (wiz-war-8ew.52): a figure drawn small on screen (the whole board in view, a phone) draws a simplified
// copy of each of its meshes. The copy shares the original's vertex buffers (skinning, UVs, the team material) and
// only has its own, shorter index list, built once per mesh by meshoptimizer with the borders (UV seams) locked, so
// the silhouette and the painted texture stay put. Close up the figure draws its full meshes.
import { useFrame, useThree } from '@react-three/fiber';
import { useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

/** Below this height on screen (drawing-buffer pixels) a figure draws its simplified meshes. */
export const LOD_PX = 110;
/** The share of triangles the simplified meshes keep, and the most they may move (a share of the mesh's size). */
const KEEP = 0.5;
const ERROR = 0.01;
/** Figures are rechecked this often (ms). */
const CHECK_MS = 250;
/** A figure's height in metres, for its size on screen. */
const FIGURE_H = 0.9;

const lods = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry | null>();
let simplifierReady = false;
void MeshoptSimplifier.ready.then(() => (simplifierReady = true)).catch(() => {});

/** The simplified copy of `g` (null when it can't be simplified usefully), built on first use. */
export function lodGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry | null {
  if (lods.has(g)) return lods.get(g)!;
  if (!simplifierReady) return null;
  let out: THREE.BufferGeometry | null = null;
  const pos = g.attributes.position;
  if (g.index && pos && g.groups.length <= 1 && g.index.count >= 300) {
    const positions = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      positions[i * 3] = pos.getX(i);
      positions[i * 3 + 1] = pos.getY(i);
      positions[i * 3 + 2] = pos.getZ(i);
    }
    const indices = new Uint32Array(g.index.count);
    for (let i = 0; i < indices.length; i++) indices[i] = g.index.getX(i);
    const target = Math.floor((indices.length * KEEP) / 3) * 3;
    const [simple] = MeshoptSimplifier.simplify(indices, positions, 3, target, ERROR, ['LockBorder']);
    if (simple.length < indices.length * 0.85) {
      out = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(g.attributes)) out.setAttribute(k, a);
      out.morphAttributes = g.morphAttributes;
      out.morphTargetsRelative = g.morphTargetsRelative;
      out.setIndex(new THREE.BufferAttribute(pos.count > 65535 ? simple : new Uint16Array(simple), 1));
      out.boundingBox = g.boundingBox;
      out.boundingSphere = g.boundingSphere;
      out.name = `${g.name}-lod`;
    }
  }
  lods.set(g, out);
  return out;
}

const full = new WeakMap<THREE.Mesh, THREE.BufferGeometry>();

/** Swaps the meshes under `root` between their full and simplified geometry by the figure's size on screen. */
export function useWizardLod(root: RefObject<THREE.Object3D | null>) {
  const { camera, gl } = useThree();
  const last = useRef(0);
  const at = new THREE.Vector3();
  useFrame(() => {
    const now = performance.now();
    const o = root.current;
    if (!o || now - last.current < CHECK_MS) return;
    last.current = now;
    o.getWorldPosition(at);
    const cam = camera as THREE.PerspectiveCamera;
    const dist = Math.max(0.01, at.distanceTo(cam.position));
    const px = (FIGURE_H / (2 * dist * Math.tan(THREE.MathUtils.degToRad(cam.fov ?? 45) / 2))) * gl.domElement.height;
    const small = px < LOD_PX;
    o.traverse((m) => {
      const mesh = m as THREE.Mesh;
      if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
      const orig = full.get(mesh) ?? mesh.geometry;
      if (!full.has(mesh)) full.set(mesh, orig);
      const want = small ? (lodGeometry(orig) ?? orig) : orig;
      if (mesh.geometry !== want) mesh.geometry = want;
    });
  });
}
