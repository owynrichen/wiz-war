import { createHash } from 'node:crypto';
import { applyActionMut, newGame, type Action, type GameState, type MatchConfig } from '@wizwar/engine';

export const digestOf = (state: GameState) => createHash('sha256').update(JSON.stringify(state)).digest('hex');

/** Hash of the whole game state after replaying `actions` from `config`. */
export function stateDigest(config: MatchConfig, actions: { playerId: string; action: Action }[]) {
  const s = newGame(config);
  for (const a of actions) applyActionMut(s, a);
  return digestOf(s);
}
