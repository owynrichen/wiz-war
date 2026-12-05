import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyLook, preparePiece } from '../src/modelPrep';

// wiz-war-5d5: pieces of different teams share their model's textures; only the team colour differs.
function model(): THREE.Object3D {
  const map = new THREE.Texture();
  const normalMap = new THREE.Texture();
  const team = new THREE.MeshStandardMaterial({ name: 'team', map, normalMap });
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), team));
  return root;
}

function teamMaterial(o: THREE.Object3D): THREE.MeshStandardMaterial {
  let m: THREE.MeshStandardMaterial | undefined;
  o.traverse((n) => {
    const mat = (n as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (mat?.name === 'team') m = mat;
  });
  return m!;
}

describe('team textures', () => {
  it('two pieces of different teams share the same texture objects', () => {
    const scene = model();
    const red = preparePiece(scene);
    const blue = preparePiece(scene);
    applyLook(red, { tint: '#d33b2c' });
    applyLook(blue, { tint: '#2f6fd6' });
    const a = teamMaterial(red);
    const b = teamMaterial(blue);
    const src = teamMaterial(scene);
    expect(a.map).toBe(src.map);
    expect(b.map).toBe(a.map);
    expect(b.normalMap).toBe(a.normalMap);
    expect(a.color.getHexString()).not.toBe(b.color.getHexString());
  });
});
