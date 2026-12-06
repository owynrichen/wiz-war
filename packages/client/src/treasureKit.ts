// Treasure chest styles (wiz-war-8ew.5.1): the treasure model is a kit of chest styles, mesh nodes named
// chest-<style> (data/art/treasure-kit.json, tools/blender/treasure.py). Players choose a style in
// the appearance picker; each player's style is part of their look (wiz-war-8ew.5.2).
import kit from '../../../data/art/treasure-kit.json';
import { defaultChest, TREASURE_STYLES } from '@wizwar/engine/src/look.js';

export { TREASURE_STYLES };

/** Every chest part's node name, and the carried-only parts ("sack"). */
export const TREASURE_PARTS = new Set([...kit.styles.map((s) => `chest-${s}`), ...Object.values(kit.carried as Record<string, string>)]);

/** A player's chest style: their chosen style (wiz-war-8ew.5.2), else the stable default for their id (older matches and replays). */
export function treasureStyle(ownerId: string, look?: { chest?: string }): string {
  return look?.chest && TREASURE_STYLES.includes(look.chest) ? look.chest : defaultChest(ownerId);
}

/** The model parts to show for a treasure of this style, on the ground or carried on a wizard's back. */
export function treasureParts(style: string, carried = false): string[] {
  const alt = carried ? (kit.carried as Record<string, string>)[style] : undefined;
  return [alt ?? `chest-${style}`];
}
