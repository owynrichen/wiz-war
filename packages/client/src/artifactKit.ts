// Magical table artifacts (wiz-war-8ew.43.1): one model, assets/models/artifacts.glb, holds every artifact
// as a mesh node named artifact-<name> (data/art/artifact-kit.json, tools/blender/table_artifacts.py), built
// at real size and sharing one atlas, so piles of them instance and batch.
import kit from '../../../data/art/artifact-kit.json';

/** The manifest id of the model that holds every artifact. */
export const ARTIFACT_MODEL = 'artifacts';

export const ARTIFACTS: readonly string[] = Object.keys(kit.artifacts);

/** Every artifact's node name (shown only when asked for, like a kit part). */
export const ARTIFACT_PARTS = new Set(ARTIFACTS.map((a) => `artifact-${a}`));

/** An artifact's largest extent, in board squares (real size: 1 square = 2 in). */
export function artifactSize(part: string): number {
  return (kit.artifacts as Record<string, { size: number }>)[part.replace(/^artifact-/, '')]?.size ?? 1;
}
