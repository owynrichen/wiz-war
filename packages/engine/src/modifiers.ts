// The modifier table (specs/012-card-creator phase-4-plan.md, PR 4.2): what carrying an item adds to a wizard's
// stats, as data, so the rules ask one function (itemStat) instead of counting items by card key, and player-made
// items can add the same modifiers (phase 4.7).
import { CARD_DEFS } from './data.js';
import { globalStat, hasCustomGlobals } from './globals.js';
import { form, keyOfCard } from './rules.js';
import type { GameState, PlayerState } from './types.js';

export type Stat = 'speed' | 'handLimit' | 'damageTaken' | 'spellEnergy' | 'draw' | 'punchDice' | 'seeThroughWalls';

/** Per behaviour key: what each carried copy adds. */
export const ITEM_MODS: Record<string, Partial<Record<Stat, number>>> = {
  // +1 speed (rules.ts baseSpeed)
  speedstone: { speed: 1 },
  // +2 hand limit (rules.ts handLimit)
  brainstone: { handLimit: 2 },
  // 1 less damage taken (rules.ts damageWizard)
  bloodshard: { damageTaken: -1 },
  // +1 to each energy card spent (engine.ts energyValueOf)
  powerstone: { spellEnergy: 1 },
  // 1 more card in the Discard and Draw phase (engine.ts maxDraw)
  spellstone: { draw: 1 },
  // a die added to each punch (engine.ts punch)
  mightstone: { punchDice: 1 },
  // line of sight through one wall (targeting.ts seeOpts; PR 4.5)
  visionstone: { seeThroughWalls: 1 },
};

/** A player-made card's id ('u-…'): only they carry their own modifiers or global rules. */
const isCustom = (defId: string) => defId.charCodeAt(0) === 117 && defId.charCodeAt(1) === 45;

/** What the wizard's carried items add to a stat. */
export function itemStat(s: GameState, p: PlayerState, stat: Stat): number {
  let n = 0;
  for (const c of p.items) {
    // a player-made item carries its own modifiers (custom/schema.ts toCardData)
    // a sealed clone runs its base's key (ITEM_MODS); a block item carries its own modifiers
    const defId = s.cards[c].defId;
    const m = ITEM_MODS[keyOfCard(s, c)] ?? (isCustom(defId) ? CARD_DEFS[defId]?.itemMods : undefined);
    if (m) n += m[stat] ?? 0;
  }
  // a player-made global effect may change everyone's stat (globals.ts)
  if (hasCustomGlobals() && s.effects.some((e) => isCustom(e.defId) && e.data?.global)) n += globalStat(s, stat);
  return n;
}

/** A form's numbers (PR 4.3): its speed and punch replace the wizard's, its damage change adds. Its other rules
 * (Mist Body through doors, no casting in some forms, ...) stay in the rules code. */
export interface FormMods {
  /** speed in this form (instead of 3) */
  speed?: number;
  /** punch damage in this form (instead of 1) */
  punch?: number;
  /** the punch is a die roll instead */
  punchDie?: boolean;
  /** added to damage taken */
  damageTaken?: number;
}

export const FORM_MODS: Record<string, FormMods> = {
  'golem-form': { speed: 2, punch: 2, damageTaken: -2 },
  'gnome-form': { speed: 2 },
  'werewolf-form': { speed: 4, punchDie: true },
  'big-man-form': { punch: 3 },
};

const NONE: FormMods = {};
/** The numbers of the wizard's current form (none: an empty object). */
export function formMods(s: GameState, p: PlayerState): FormMods {
  const f = form(s, p);
  return (f && FORM_MODS[f]) || NONE;
}
