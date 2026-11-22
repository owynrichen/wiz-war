// Treasure chest styles (wiz-war-8ew.5.1): the treasure model is a kit of chest styles, mesh nodes named
// chest-<style> (data/art/treasure-kit.json, tools/blender/treasure.py). Until players can choose a style in
// the appearance picker (wiz-war-8ew.5.2), each treasure's style is fixed by its owner's id.
import kit from '../../../data/art/treasure-kit.json';

export const TREASURE_STYLES: readonly string[] = kit.styles;

/** Every chest part's node name, and the carried-only parts ("sack"). */
export const TREASURE_PARTS = new Set([...kit.styles.map((s) => `chest-${s}`), ...Object.values(kit.carried as Record<string, string>)]);

/** A player's chest style: stable for the same player id. */
export function treasureStyle(ownerId: string): string {
  let h = 0;
  for (const c of ownerId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TREASURE_STYLES[h % TREASURE_STYLES.length];
}

/** The model parts to show for a treasure of this style, on the ground or carried on a wizard's back. */
export function treasureParts(style: string, carried = false): string[] {
  const alt = carried ? (kit.carried as Record<string, string>)[style] : undefined;
  return [alt ?? `chest-${style}`];
}
