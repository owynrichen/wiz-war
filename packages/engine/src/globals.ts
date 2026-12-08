// The global rule table (specs/012-card-creator phase-4-plan.md, PR 4.6g): what a global effect (Fog, Gravity,
// Flood, and from 4.7g a player-made global) changes for the whole board, as data. The rules ask these functions
// instead of looking for a named card's effect.
import { isAdjacentSquare, manhattan } from './board.js';
import { effectKey } from './rules.js';
import type { Effect, GameState, Pos } from './types.js';

export type GlobalRule =
  | { rule: 'losMax'; squares: number }
  | { rule: 'noPickUp' }
  | { rule: 'blockTrait'; trait: string }
  /** a player-made global (4.7g): every wizard's stat changes while it lasts (modifiers.ts itemStat adds it) */
  | { rule: 'stat'; stat: 'speed' | 'handLimit' | 'damageTaken' | 'spellEnergy'; add: number };

/** The base global spells' rules, by behaviour key. */
export const GLOBAL_RULES: Record<string, GlobalRule[]> = {
  // sight no farther than 1 square (rules.ts canSee, canSeeEdge)
  fog: [{ rule: 'losMax', squares: 1 }],
  // nothing can be picked up (engine.ts canPickUpTreasure, doPickUp; legal.ts)
  gravity: [{ rule: 'noPickUp' }],
  // Fire spells and items can't be played (engine.ts itemUseVariants, legal.ts, targeting.ts castRestricted)
  flood: [{ rule: 'blockTrait', trait: 'Fire' }],
};

/** A global effect's rules (a player-made global carries its own in data.global). */
export function globalRulesOf(e: Effect): GlobalRule[] | undefined {
  return (e.data?.global?.rules as GlobalRule[] | undefined) ?? GLOBAL_RULES[effectKey(e)];
}

/** The tightest sight limit of the global effects in play, or null for none. */
export function losLimit(s: GameState): number | null {
  let n: number | null = null;
  for (const e of s.effects) {
    const rs = globalRulesOf(e);
    if (rs) for (const r of rs) if (r.rule === 'losMax' && (n === null || r.squares < n)) n = r.squares;
  }
  return n;
}

/** Whether `to` is within a sight limit of `from` (1: the next square, as Fog; more: that many squares away). */
export function withinSight(board: GameState['board'], from: Pos, to: Pos, limit: number): boolean {
  return limit <= 1 ? isAdjacentSquare(board, from, to) : manhattan(from, to) <= limit;
}

/** Whether any player-made card with a global effect has been installed in this process: until one has, the stat
 * queries skip looking for global stat rules (the hot path of base games stays as it was). */
export let customGlobals = false;
export const hasCustomGlobals = () => customGlobals;
export function noteCustomGlobals() {
  customGlobals = true;
}

/** What player-made global effects in play add to every wizard's stat (base globals change no stat). */
export function globalStat(s: GameState, stat: string): number {
  let n = 0;
  for (const e of s.effects) {
    const rs = e.data?.global?.rules as GlobalRule[] | undefined;
    if (rs) for (const r of rs) if (r.rule === 'stat' && r.stat === stat) n += r.add;
  }
  return n;
}

/** Whether a global effect in play stops anything being picked up. */
export function noPickUp(s: GameState): boolean {
  return s.effects.some((e) => globalRulesOf(e)?.some((r) => r.rule === 'noPickUp'));
}

/** Whether a global effect in play blocks cards with one of these traits. */
export function traitBlocked(s: GameState, traits: readonly string[]): boolean {
  if (!traits.length) return false;
  return s.effects.some((e) => globalRulesOf(e)?.some((r) => r.rule === 'blockTrait' && traits.includes(r.trait)));
}
