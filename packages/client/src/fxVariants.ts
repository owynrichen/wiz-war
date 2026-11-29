// Alternative versions of a few spell effects, offered side by side in the Library so one can be picked
// (wiz-war-txh.9.15). The choice is remembered on this device and the game plays it too; the first is the default.
import type { SpellEffect } from './spellFxData';

export const FX_VARIANTS: Partial<Record<SpellEffect, string[]>> = {
  'share-life': ['stream', 'hearts', 'braid'],
  absorb: ['whirlpool', 'bolt', 'funnel'],
};

const KEY = 'wizwar.fxVariant.';

/** The version of `effect` to play (undefined if it has only one). */
export function fxVariant(effect: SpellEffect): string | undefined {
  const all = FX_VARIANTS[effect];
  if (!all) return undefined;
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY + effect) : null;
    if (v && all.includes(v)) return v;
  } catch {
    // storage blocked: the default
  }
  return all[0];
}

export function setFxVariant(effect: SpellEffect, variant: string) {
  try {
    localStorage.setItem(KEY + effect, variant);
  } catch {
    // storage blocked: keep the default
  }
}
