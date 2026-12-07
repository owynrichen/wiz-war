import { applyActionMut } from './engine.js';
import { newGameFromConfig } from './setup.js';
import type { Action, GameState, MatchConfig } from './types.js';

/** A finished match, sufficient to rebuild every state (the engine is deterministic). */
export interface ReplayRecord {
  format: 'wizwar-replay';
  version: 1;
  id: string;
  name: string;
  /** server/engine version that produced the replay */
  serverVersion: string;
  /** engine RULES_VERSION that produced it (absent in replays saved before it was recorded) */
  rulesVersion?: number;
  createdAt: number;
  config: MatchConfig;
  /** display info per seat (player id = s<index>) */
  seats: { playerId: string; name: string; kind: 'human' | 'ai'; style?: string }[];
  actions: { playerId: string; action: Action }[];
  winner: string | null;
}

/** Rebuild the game up to `upTo` actions (default: all). */
export function replayMatch(rec: ReplayRecord, upTo = rec.actions.length): { state: GameState; applied: number; error: string | null } {
  const state = newGameFromConfig(rec.config);
  let applied = 0;
  for (const a of rec.actions.slice(0, upTo)) {
    try {
      applyActionMut(state, a);
    } catch (e) {
      return { state, applied, error: `Action ${applied + 1} could not be replayed: ${(e as Error).message}` };
    }
    applied++;
  }
  return { state, applied, error: null };
}

export function isReplayRecord(v: unknown): v is ReplayRecord {
  const r = v as ReplayRecord;
  return !!r && r.format === 'wizwar-replay' && r.version === 1 && Array.isArray(r.actions) && !!r.config && Array.isArray(r.config.players);
}
