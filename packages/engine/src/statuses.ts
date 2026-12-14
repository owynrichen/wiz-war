// The status table (specs/012-card-creator phase-4-plan.md, PR 4.4): the rules ask whether a wizard is under a
// status (strength, extra attack, ward, ...) instead of under a named card's effect, so building-block cards can give
// the same statuses. A base effect answers for its status through EFFECT_STATUS; a block's effect names its status
// directly (effect.data.status, read by effectKey).
import { effectKey } from './rules.js';
import type { Effect, GameState, PlayerId } from './types.js';

export type Status = 'strength' | 'shatter' | 'invisible' | 'extraAttack' | 'featherweight' | 'ward' | 'painLink' | 'shrunk';

/** Behaviour key of an effect -> the status it gives the wizard it is on. */
export const EFFECT_STATUS: Record<string, Status> = {
  strength: 'strength',
  shatter: 'shatter',
  invisible: 'invisible',
  adrenaline: 'extraAttack',
  featherweight: 'featherweight',
  homunculus: 'ward',
  'pain-link': 'painLink',
  // Classic Grimoire
  shrink: 'shrunk',
};

const gives = (e: Effect, pid: PlayerId, st: Status) => e.target.kind === 'wizard' && e.target.playerId === pid && EFFECT_STATUS[effectKey(e)] === st;

/** The effects giving the wizard a status, oldest first. */
export function statusEffects(s: GameState, pid: PlayerId, st: Status): Effect[] {
  return s.effects.filter((e) => gives(e, pid, st));
}

/** Whether the wizard is under a status. */
export function hasStatus(s: GameState, pid: PlayerId, st: Status): boolean {
  return s.effects.some((e) => gives(e, pid, st));
}
