// The match just before the player's cast in the sandbox (specs/016-workshop-improvements WS-1.1), kept small so
// the sandbox's own chunk doesn't carry the result panel's code.
import type { GameState } from '@wizwar/engine';

export interface Snapshot {
  seq: number;
  turn: number;
  defId: string;
  state: GameState;
}

/** The match as it was, kept apart from the live one (the engine mutates state in place). */
export function snapshot(s: GameState, defId: string): Snapshot {
  return { seq: s.seq, turn: s.turn.number, defId, state: structuredClone(s) };
}
