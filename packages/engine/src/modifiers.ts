// The modifier table (specs/012-card-creator phase-4-plan.md, PR 4.2): what carrying an item adds to a wizard's
// stats, as data, so the rules ask one function (itemStat) instead of counting items by card key, and player-made
// items can add the same modifiers (phase 4.7).
import { keyOfCard } from './rules.js';
import type { GameState, PlayerState } from './types.js';

export type Stat = 'speed' | 'handLimit' | 'damageTaken' | 'spellEnergy' | 'draw' | 'punchDice';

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
};

/** What the wizard's carried items add to a stat. */
export function itemStat(s: GameState, p: PlayerState, stat: Stat): number {
  let n = 0;
  for (const c of p.items) {
    const m = ITEM_MODS[keyOfCard(s, c)];
    if (m) n += m[stat] ?? 0;
  }
  return n;
}
