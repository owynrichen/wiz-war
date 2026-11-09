import { advance } from './engine.js';
import { createGame } from './state.js';
import type { GameState, MatchConfig } from './types.js';

/** Create a match and advance to the first player's Move and Cast phase. */
export function newGameFromConfig(config: MatchConfig): GameState {
  const s = createGame(config);
  advance(s);
  return s;
}
