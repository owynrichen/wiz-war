import { createHash } from 'node:crypto';
import { applyActionMut, CARD_DEFS, newGame, withoutDieEvents, type Action, type GameState, type MatchConfig } from '@wizwar/engine';

export const digestOf = (state: GameState) =>
  createHash('sha256')
    .update(JSON.stringify(withoutDieEvents(state)))
    .digest('hex');

/** Hash of the whole game state after replaying `actions` from `config`. */
export function stateDigest(config: MatchConfig, actions: { playerId: string; action: Action }[]) {
  const s = newGame(config);
  for (const a of actions) applyActionMut(s, a);
  return digestOf(s);
}

/** What the mid-game fixture must have in play (checked again by restoreCompat.test.ts). */
export function midGameFeatures(s: GameState) {
  const hand = s.players.flatMap((p) => p.hand.map((c) => CARD_DEFS[s.cards[c].defId]));
  return {
    hex: s.effects.some((e) => e.data?.hex),
    mist: s.effects.some((e) => e.data?.mist),
    boneyard: s.objects.some((o) => o.kind === 'boneyard'),
    skullServant: s.objects.some((o) => o.kind === 'skull-servant'),
    randomEnergy: hand.some((d) => d?.energyKind === 'random'),
    flashEnergy: hand.some((d) => d?.energyKind === 'flash'),
  };
}
