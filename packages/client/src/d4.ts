// The d4's geometry: where its corners are and how it rests showing a result (the table die in Tabletop3D.tsx and
// the big die in DiceRoll3D.tsx).
import * as THREE from 'three';

export const D4_CORNERS = [
  [0, 1, 0],
  [0.91068, -0.33333, 0.24402],
  [-0.24402, -0.33333, -0.91068],
  [-0.66667, -0.33333, 0.66667],
].map(([x, y, z]) => new THREE.Vector3(x, y, z));
/** Height of the d4's centre when resting on a face. */
export const DIE_REST = 0.06;

/** The die's resting turn for a roll: a half turn about the axis between corner 1 and the rolled corner swaps
 * them (a symmetry of the tetrahedron), so the rolled number's corner points up and a face stays flat down. */
export function dieLanding(value: number): THREE.Quaternion {
  const k = Math.min(4, Math.max(1, Math.round(value))) - 1;
  if (k === 0) return new THREE.Quaternion();
  const axis = D4_CORNERS[0].clone().add(D4_CORNERS[k]).normalize();
  return new THREE.Quaternion().setFromAxisAngle(axis, Math.PI);
}
