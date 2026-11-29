// Which effects assets each painted projectile needs (wiz-war-txh.2). Kept free of three.js so the Library's
// data can list them without pulling in the 3D code.
import { artFor } from '@wizwar/engine';

export type ProjectileEffect = 'waterbolt' | 'fire-darts' | 'lightning-bolt' | 'zot' | 'mental-force' | 'acid-bath' | 'globe-of-pain';
export const PROJECTILES: ProjectileEffect[] = ['waterbolt', 'fire-darts', 'lightning-bolt', 'zot', 'mental-force', 'acid-bath', 'globe-of-pain'];

/** The effects assets each projectile needs; without all of them the old procedural effect plays. */
export const PROJECTILE_ART: Record<ProjectileEffect, string[]> = {
  waterbolt: ['fx-water-stream', 'fx-splash', 'fx-smoke-puff', 'fx-flask'],
  'fire-darts': ['fx-fire-dart', 'fx-fire-burst'],
  'lightning-bolt': ['fx-lightning', 'fx-shockwave'],
  zot: ['fx-lightning', 'fx-shockwave'],
  'mental-force': ['fx-shockwave'],
  'acid-bath': ['fx-water-stream', 'fx-flask', 'fx-splash', 'fx-smoke-puff'],
  // the thorned orb (fx-pain-orb) is drawn in code until it has art
  'globe-of-pain': ['fx-shard', 'fx-shatter', 'fx-shockwave', 'fx-lightning'],
};

export const hasProjectileArt = (e: ProjectileEffect) =>
  PROJECTILE_ART[e].every((id) => {
    const a = artFor('fx', id);
    return !!(a?.model ?? a?.image);
  });
