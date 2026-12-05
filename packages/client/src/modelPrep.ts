// Shared model preparation (wiz-war-8ew.31.1): the conventions that turn a loaded glTF into a game piece, used
// by the 3D view (Gltf.tsx) and the 2D view's top-down renders (topDown.ts), so both always look the same.
//   materials: "team" takes the player colour; "sector-glow"/"-a"/"-b" the sector glow (front/back), drawn as
//     light; "portal-energy" and "rune-glow" glow in the glow colour (runes with a lighter core), "rune-halo" is
//     a rune's soft glow, drawn as light; "wall-energy" is translucent crystal in
//     the player colour; "team-glow" glows in the player colour
//   nodes: kit parts ("<slot>-<variant>" for the wizard, "chest-<style>" and "sack" for the treasure,
//     "artifact-<name>" for the table artifacts) show only
//     when chosen; "crack-n" shows from n cracks and "whole-n" until
//     then; "hinge" swings (doors); "seal" shows when sealed
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { shareTexture } from './textureBudget';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ARTIFACT_PARTS } from './artifactKit';
import { TREASURE_PARTS } from './treasureKit';
import { LOOK_SLOTS, LOOK_VARIANTS, VARIANT_PARTS } from './wizardLook';

/** A trap token's underside: shown only when a real trap is flipped over (tools/blender/traps.py). */
export const TRAP_FACE = 'face-real';

/** The table's top and its stains (tools/blender/table_wood.py): each drawn on its own, the stains beside the props. */
export const TABLE_PARTS = ['table-top', 'stain-ring', 'stain-wax'] as const;

/** Optional parts of models, shown only when asked for: the wizard's look, the treasure's chest styles, the
 * trap token's revealed face, each table artifact, the table's parts. */
const KIT_PARTS = new Set<string>([...VARIANT_PARTS, ...TREASURE_PARTS, TRAP_FACE, ...ARTIFACT_PARTS, ...TABLE_PARTS]);

/** Without a look, a kit model shows the first variant of each slot (never all of them at once). */
export const FIRST_PARTS = LOOK_SLOTS.map((s) => `${s}-${LOOK_VARIANTS[s][0]}`);

export interface PieceLook {
  /** player colour, for "team" and "wall-energy" */
  tint?: string;
  /** glow colour, or [front, back] for two-sided pieces */
  glow?: string | [string, string];
  /** chosen kit parts (wizard look, treasure chest style); defaults to the wizard's FIRST_PARTS */
  parts?: string[];
  /** damage taken: cracks */
  stage?: number;
  /** see-through, 0..1 opacity (the owner's view of their own hidden trap) */
  ghost?: number;
}

/** A per-use copy of a loaded scene, with the materials that get tinted or drawn as light made its own. */
export function preparePiece(scene: THREE.Object3D): THREE.Object3D {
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
    if (mat?.name === 'team-glow') {
      mesh.material = mat.clone();
      mesh.material.userData.base = [mat.color.clone(), mat.emissive.clone()];
      mesh.castShadow = false;
    }
    if (mat?.transparent) mesh.castShadow = false;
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
    if (mat?.name === 'rune-halo') {
      // the soft glow round a rune's strokes: light added over what's behind it, in the glow colour
      const m = new THREE.MeshBasicMaterial({ name: mat.name, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      m.userData.base = [m.color.clone(), m.color.clone()];
      mesh.material = m;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return;
    }
    if (mat?.name === 'portal-energy' || mat?.name === 'rune-glow') {
      // glowing, seen from both sides, tinted with the glow colour. Portal energy is added as light (and its
      // spiral turns about the map's centre); runes are solid colour, since added light washes out to white
      // on pale stone
      const map = mat.map ? shareTexture(mat.map) : null;
      map?.center.set(0.5, 0.5);
      const light = mat.name === 'portal-energy';
      const m = new THREE.MeshBasicMaterial({
        name: mat.name,
        map,
        transparent: light,
        blending: light ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: !light,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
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
}

/** Apply colours, kit parts and damage stage to a prepared piece (cheap; call again whenever they change). */
export function applyLook(object: THREE.Object3D, { tint, glow, parts, stage = 0, ghost }: PieceLook): void {
  // [front, back]: "sector-glow" and "sector-glow-a" take the front colour, "sector-glow-b" the back
  const [front, back] = typeof glow === 'string' ? [glow, glow] : (glow ?? []);
  const show = new Set(parts ?? FIRST_PARTS);
  object.traverse((n) => {
    // interchangeable parts (wizard look, treasure style): only the chosen ones are shown
    if (KIT_PARTS.has(n.name)) n.visible = show.has(n.name);
    // damage stages (created wall): crack-n shows once the piece has taken n cracks...
    const crack = /^crack-(\d+)$/.exec(n.name);
    if (crack) n.visible = stage >= Number(crack[1]);
    // ...and whole-n (a part that breaks off at n cracks) shows only until then
    const whole = /^whole-(\d+)$/.exec(n.name);
    if (whole) n.visible = stage < Number(whole[1]);
    const mesh = n as THREE.Mesh;
    if (ghost !== undefined && mesh.isMesh) {
      // see-through: give the mesh its own material once, then set its opacity
      if (!mesh.userData.ghosted) {
        mesh.material = (mesh.material as THREE.Material).clone();
        mesh.userData.ghosted = true;
      }
      const m = mesh.material as THREE.Material;
      m.transparent = true;
      m.opacity = ghost;
      m.depthWrite = false;
      mesh.castShadow = false;
    }
    const mat = mesh.isMesh ? (mesh.material as THREE.MeshStandardMaterial) : undefined;
    if (mat?.name === 'team') mat.color.copy(tint ? new THREE.Color(tint) : mat.userData.base);
    if (mat?.name === 'team-glow') {
      // glows in the player colour, with a lighter core (a golem's eyes and runes, the mist's ribbon)
      const [c, e] = mat.userData.base as THREE.Color[];
      mat.color.copy(tint ? new THREE.Color(tint).lerp(new THREE.Color('#ffffff'), 0.4) : c);
      mat.emissive.copy(tint ? new THREE.Color(tint) : e);
    }
    if (mat?.name === 'wall-energy') {
      const [c, e] = mat.userData.base as THREE.Color[];
      mat.color.copy(tint ? new THREE.Color(tint) : c);
      mat.emissive.copy(tint ? new THREE.Color(tint) : e);
      return;
    }
    if (mat?.name === 'rune-glow') {
      // a hot core: the glow colour, lightened toward white, so the rune reads as lit from within
      mat.color.copy(front ? new THREE.Color(front).lerp(new THREE.Color('#ffffff'), 0.45) : (mat.userData.base as THREE.Color[])[0]);
      return;
    }
    if (mat?.name === 'portal-energy' || mat?.name === 'rune-halo') {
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
}

/** Brightness of a created wall's crystal for its damage (flicker, 0..1, multiplies it when badly cracked). */
export function energyLevel(stage: number, flicker = 1): { emissiveIntensity: number; opacity: number } {
  const d = Math.min(stage, 3);
  return { emissiveIntensity: (0.9 - 0.2 * d) * flicker, opacity: 0.6 - 0.07 * d };
}

// ---------------------------------------------------------------------------
// Reflections for metals: fully metallic surfaces show only what they reflect, so with nothing to reflect
// they render near-black. Metals get a soft studio environment (one per renderer); nothing else changes.

const envs = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();

/** A soft, neutral studio reflection for this renderer (made once). */
export function metalEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  let env = envs.get(renderer);
  if (!env) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    envs.set(renderer, env);
  }
  return env;
}

/** Give a piece's metallic materials (gold, iron) the studio reflection. */
export function applyMetalEnvironment(object: THREE.Object3D, env: THREE.Texture, intensity = 0.9): void {
  object.traverse((n) => {
    const mesh = n as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[]) {
      if (m?.isMeshStandardMaterial && m.metalness >= 0.5) {
        m.envMap = env;
        m.envMapIntensity = intensity;
      }
    }
  });
}
