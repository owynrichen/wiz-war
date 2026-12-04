// Direction choices as cues on the board (wiz-war-3e3.15): a choice made by direction (a step, a float, a shove, a
// bolt's line, a knockback, a wind ride) is drawn as the path it leads along, picked by clicking it or by the arrow
// key pointing that way on screen. Pure functions only, so they can be unit-tested.
import type { Action, Dir, DirCue, GameView, LegalAction, Msg, Pos } from '@wizwar/engine';

export interface BoardCue {
  key: string;
  dir: Dir;
  /** where the arrow starts (the piece that moves or shoots) */
  from: Pos;
  /** the squares passed through; the last is where it ends */
  path: Pos[];
  /** engine label, for engineText */
  text: { label: string; msg?: Msg };
  action: Action;
}

export const COMPASS: Dir[] = ['N', 'E', 'S', 'W'];
export type ScreenKey = 'up' | 'right' | 'down' | 'left';
const SCREEN: ScreenKey[] = ['up', 'right', 'down', 'left'];
export const SCREEN_KEYS: Record<string, ScreenKey> = { ArrowUp: 'up', ArrowRight: 'right', ArrowDown: 'down', ArrowLeft: 'left', w: 'up', d: 'right', s: 'down', a: 'left' };

/**
 * Which way the board is seen: the yaw of the view in radians, 0 when the top of the screen is the board's top
 * (the 2D board, and the 3D camera looking toward -z), growing clockwise as seen from above. The 3D board writes it
 * every frame; the 2D board leaves it at 0.
 */
export const boardView = { yaw: 0 };

/** The yaw of a camera looking along (fx, fz) on the table (board x = world x, board y = world z). */
export const yawFromForward = (fx: number, fz: number) => Math.atan2(fx, -fz);

/** The board direction an arrow key points to on screen, for a view turned by `yaw`. */
export function screenToDir(key: ScreenKey, yaw: number): Dir {
  const quarter = Math.round(yaw / (Math.PI / 2));
  return COMPASS[(((SCREEN.indexOf(key) + quarter) % 4) + 4) % 4];
}

/** A pending choice of direction (every option carries a cue): answered on the board. */
export function dirChoiceOf(view: GameView, me: string | null) {
  const d = view.pending[0];
  if (!d || d.playerId !== me || d.kind !== 'choice' || !d.options.length || (d.pick ?? 1) !== 1) return null;
  return d.options.every((o) => o.cue && o.cue.path.length) ? d : null;
}

const posOf = (view: GameView, pid: string | null) => view.players.find((p) => p.id === pid)?.pos ?? null;

/** Where a cued action's arrow starts: the knocked-back wizard, else the caster (or an astral origin). */
function cueFrom(view: GameView, me: string | null, a: Action): Pos | null {
  const target = (a as { target?: { kind: string; playerId?: string } }).target;
  if (target?.kind === 'wizard' && target.playerId !== me && (a as { params?: { damage?: number } }).params?.damage !== undefined) return posOf(view, target.playerId!);
  return (a as { modifiers?: { pos?: Pos }[] }).modifiers?.find((x) => x.pos)?.pos ?? posOf(view, me);
}

/** Board cues for a direction choice, or for the cued actions on offer (a selected card's, or a menu's). */
export function cuesFor(view: GameView, me: string | null, actions: LegalAction[]): BoardCue[] {
  const choice = dirChoiceOf(view, me);
  if (choice) {
    const from = posOf(view, me);
    if (!from) return [];
    return choice.options.map((o) => ({ key: `opt:${o.id}`, dir: o.cue!.dir, from, path: o.cue!.path, text: o, action: { type: 'choose', optionIds: [o.id] } }));
  }
  const out: BoardCue[] = [];
  actions.forEach((a, i) => {
    if (a.kind === 'move' || !a.cue?.path.length) return;
    const from = cueFrom(view, me, a.action);
    if (from) out.push({ key: `act:${i}:${a.cue.dir}`, dir: a.cue.dir, from, path: a.cue.path, text: a, action: a.action });
  });
  return out;
}

/** The cue an arrow key moves to: the first one that way, or the next further along when one that way is chosen. */
export function nextCue(cues: BoardCue[], dir: Dir, current: string | null): BoardCue | null {
  const that = cues.filter((c) => c.dir === dir);
  if (!that.length) return null;
  const i = that.findIndex((c) => c.key === current);
  return that[(i + 1) % that.length];
}

/** Square keys ("x,y") a cue covers, its end last. */
export const cueSquares = (c: BoardCue) => c.path.map((p) => `${p.x},${p.y}`);
export const cueEnd = (c: BoardCue) => c.path[c.path.length - 1];

/** What a board draws for the direction cues, and how it reports pointing at and clicking them. */
export interface CueLayer {
  cues: BoardCue[];
  /** the cue shown strongest: under the pointer, else picked with the keys */
  active: string | null;
  label: (c: BoardCue) => string;
  hover: (key: string | null) => void;
  pick: (c: BoardCue) => void;
}

/** The cue for an action on offer (to preview it from a button), if it has one. */
export const cueForAction = (cues: BoardCue[], a: Action) => cues.find((c) => c.action === a) ?? null;

// e2e tests read the view's yaw to check the arrow keys follow the camera
if (typeof window !== 'undefined') (window as unknown as { __wizwarBoardView: typeof boardView }).__wizwarBoardView = boardView;
