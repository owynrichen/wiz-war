// Direction cues (wiz-war-3e3.15): an action chosen by direction carries the squares it leads through, so the
// client can draw the choice on the board instead of naming a compass direction.
import { step } from './board.js';
import type { Action, DirCue, Dir, GameState, PlayerId, Pos } from './types.js';
import { implKey } from './registry.js';
import { player } from './state.js';

/** Card implementations that take a `params.dir` register how to trace it: the squares from the cast's origin. */
export type CuePath = (s: GameState, pid: PlayerId, origin: Pos, action: Extract<Action, { type: 'cast' | 'useItem' | 'respond' }>) => Pos[];
const CUE_PATHS = new Map<string, CuePath>();

export function registerCue(key: string, fn: CuePath) {
  CUE_PATHS.set(key, fn);
}

/** The squares a single step leads to (empty off the board). */
export function stepCue(s: GameState, from: Pos, dir: Dir): DirCue {
  const st = step(s.board, from, dir);
  return { dir, path: st ? [{ ...st.to }] : [] };
}

/** The direction cue for a legal action, if it is chosen by direction. */
export function actionCue(s: GameState, pid: PlayerId, a: Action): DirCue | undefined {
  const p = player(s, pid);
  if (a.type === 'move') return stepCue(s, p.pos, a.dir);
  if ((a.type !== 'cast' && a.type !== 'useItem' && a.type !== 'respond') || !a.cardId) return undefined;
  const dir = (a.params as { dir?: Dir } | undefined)?.dir;
  if (!dir) return undefined;
  const fn = CUE_PATHS.get(implKey(s.cards[a.cardId]?.defId ?? ''));
  if (!fn) return undefined;
  const origin = (a as { modifiers?: { pos?: Pos }[] }).modifiers?.find((x) => x.pos)?.pos ?? p.pos;
  return { dir, path: fn(s, pid, origin, a).map((q) => ({ ...q })) };
}
