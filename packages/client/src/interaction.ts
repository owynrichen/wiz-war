// Renderer-agnostic interaction logic shared by the 2D and 3D game views (wiz-war-7cc.2).
// Pure functions only: no React, no DOM, so they can be unit-tested against real engine states.
import { step, type Action, type BoardState, type Dir, type GameView, type LegalAction, type Pos, type Target } from '@wizwar/engine';

/** Board-clickable things. */
export type BoardTarget =
  | { kind: 'square'; pos: Pos }
  | { kind: 'wizard'; playerId: string }
  | { kind: 'edge'; key: string }
  | { kind: 'object'; objectId: string }
  | { kind: 'treasure'; treasureId: string }
  | { kind: 'creature'; creatureId: string };

/** Stable id for a target, shared by highlights and click matching (null when not on the board). */
export function targetId(t: Target | BoardTarget): string | null {
  switch (t.kind) {
    case 'square':
      return `sq:${t.pos.x},${t.pos.y}`;
    case 'wizard':
      return `wz:${t.playerId}`;
    case 'edge':
      return `ed:${t.key}`;
    case 'object':
      return `ob:${t.objectId}`;
    case 'treasure':
      return `tr:${t.treasureId}`;
    case 'creature':
      return `cr:${t.creatureId}`;
    default:
      return null;
  }
}

/** What a click on the board does an action to: its target, or the creature it activates (Bestial Forces). */
const actionTarget = (a: LegalAction): Target | undefined => (a.action.type === 'activateCreature' ? { kind: 'creature', creatureId: a.action.creatureId } : (a.action as { target?: Target }).target);

/** Board kinds of creature actions: activating, attacking, carrying, and ending an activation. */
const CREATURE_KINDS = new Set(['creature', 'creatureAttack', 'creatureTreasure', 'endActivation']);
const energyIds = (a: LegalAction): string[] => (a.action as { energyCardIds?: string[] }).energyCardIds ?? [];
export const isAstral = (a: LegalAction) => !!(a.action as { modifiers?: { pos?: Pos }[] }).modifiers?.some((m) => m.pos);

/** A pending choice whose options are all squares is answered by clicking the board. */
export function squareChoiceOf(view: GameView, me: string | null) {
  const d = view.pending[0];
  if (!d || d.playerId !== me || d.kind !== 'choice' || !d.options.length) return null;
  return d.options.every((o) => /^\d+,\d+$/.test(o.id)) ? d : null;
}

/** Actions the board should offer: the selected card's casts/uses, or punches and pick-ups. */
export function candidateActions(actions: LegalAction[], selected: string | null, deciding: boolean): LegalAction[] {
  if (deciding) return [];
  if (selected) return actions.filter((a) => a.cardId === selected && (a.kind === 'cast' || a.kind === 'use' || a.kind === 'item' || a.kind === 'creatureCast'));
  return actions.filter((a) => a.kind === 'punch' || a.kind === 'pickup' || CREATURE_KINDS.has(a.kind));
}

/** Astral Projection: show either direct casts or astral casts (direct when both exist, unless asked). */
export function splitByOrigin(cands: LegalAction[], astralMode: boolean) {
  const hasAstral = cands.some(isAstral);
  const hasDirect = cands.some((a) => !isAstral(a));
  const useAstral = hasAstral && (astralMode || !hasDirect);
  return { hasAstral, hasDirect, useAstral, actions: cands.filter((a) => isAstral(a) === useAstral) };
}

/** Distinct energy-boost options among actions, keyed by the joined energy card ids ('' = no boost). */
export function energyOptions(actions: LegalAction[], nameOf: (cardId: string) => string, none = 'No boost'): Map<string, string> {
  const keys = new Map<string, string>();
  for (const a of actions) {
    const ids = energyIds(a);
    const k = ids.join(',');
    if (!keys.has(k)) keys.set(k, ids.length ? ids.map(nameOf).join(' + ') : none);
  }
  return keys;
}

export function filterByEnergy(actions: LegalAction[], key: string): LegalAction[] {
  const want = key ? key.split(',') : [];
  return actions.filter((a) => !('energyCardIds' in a.action) || energyIds(a).join(',') === want.join(','));
}

/** Target ids to highlight for the given actions (or the open squares of a square choice). */
export function highlightsFor(actions: LegalAction[], squareChoice: { options: { id: string }[] } | null, picked: string[]): Set<string> {
  const h = new Set<string>();
  if (squareChoice) {
    for (const o of squareChoice.options) if (!picked.includes(o.id)) h.add(`sq:${o.id}`);
    return h;
  }
  for (const a of actions) {
    const t = actionTarget(a);
    const id = t && targetId(t);
    if (id) h.add(id);
    if (a.action.type === 'pickUp') {
      if (a.action.treasureId) h.add(`tr:${a.action.treasureId}`);
      if (a.action.objectId) h.add(`ob:${a.action.objectId}`);
    }
  }
  return h;
}

/** Destination square ("x,y") -> the move there: the wizard's steps, or the acting creature's (from `creatureAt`). */
export function moveSquaresFor(actions: LegalAction[], board: BoardState, from: Pos | null, creatureAt: Pos | null = null): Map<string, Action> {
  const m = new Map<string, Action>();
  for (const a of actions) {
    if (a.action.type === 'move' && from) {
      const s = step(board, from, a.action.dir);
      if (s) m.set(`${s.to.x},${s.to.y}`, a.action);
    } else if (a.action.type === 'creatureMove' && creatureAt) {
      const to = a.action.to ?? (a.action.dir ? step(board, creatureAt, a.action.dir)?.to : undefined);
      if (to) m.set(`${to.x},${to.y}`, a.action);
    }
  }
  return m;
}

/** Actions that a click on `t` would perform. A click on a square also matches wizards standing there. */
export function matchesForTarget(actions: LegalAction[], t: BoardTarget, view: GameView): LegalAction[] {
  const id = targetId(t);
  let matches = actions.filter((a) => {
    const tt = actionTarget(a);
    if (tt && targetId(tt) === id) return true;
    if (a.action.type === 'pickUp') return (t.kind === 'treasure' && a.action.treasureId === t.treasureId) || (t.kind === 'object' && a.action.objectId === t.objectId);
    return false;
  });
  if (!matches.length && t.kind === 'square') {
    const wz = [
      ...view.players.filter((p) => p.alive && p.pos.x === t.pos.x && p.pos.y === t.pos.y).map((p) => `wz:${p.id}`),
      ...(view.creatures ?? []).filter((c) => c.pos.x === t.pos.x && c.pos.y === t.pos.y).map((c) => `cr:${c.id}`),
    ];
    matches = actions.filter((a) => {
      const tt = actionTarget(a);
      return !!tt && wz.includes(targetId(tt) ?? '');
    });
  }
  return matches;
}

/** The square a piece stands on (a click on it that does nothing for the piece itself falls through to there). */
export function pieceSquare(t: BoardTarget, view: GameView): Pos | null {
  if (t.kind === 'treasure') return view.treasures.find((x) => x.id === t.treasureId)?.pos ?? null;
  if (t.kind === 'object') return view.objects.find((x) => x.id === t.objectId)?.pos ?? null;
  if (t.kind === 'wizard') return view.players.find((x) => x.id === t.playerId && x.alive)?.pos ?? null;
  if (t.kind === 'creature') return view.creatures?.find((x) => x.id === t.creatureId)?.pos ?? null;
  return null;
}

/** One landing square of a card that moves a piece (wiz-war-qkjt): the action, and the squares it passes, its end last. */
export interface Destination {
  key: string;
  pos: Pos;
  path: Pos[];
  action: LegalAction;
}

/**
 * The landing squares of actions that move a piece somewhere the caster picks (Mental Force's `params.path` of steps,
 * Teleport Foe's `params.to` square). Generic: any card whose variants carry `path` (Dir[] from the target's square)
 * or `to` (a Pos) gets board picking. Null unless every action has a destination (then the usual menu applies).
 */
export function destinationsFor(actions: LegalAction[], view: GameView): Destination[] | null {
  if (actions.length < 2) return null;
  const out = new Map<string, Destination>();
  for (const a of actions) {
    const params = (a.action as { params?: { path?: unknown; to?: unknown } }).params;
    const target = (a.action as { target?: Target }).target;
    const from = target ? pieceSquare(target as BoardTarget, view) : null;
    let path: Pos[] = [];
    if (Array.isArray(params?.path) && from) {
      let at = from;
      for (const d of params.path as Dir[]) {
        const st = step(view.board, at, d);
        if (!st) break;
        at = st.to;
        path.push(at);
      }
    } else if (params?.to && typeof params.to === 'object') path = [params.to as Pos];
    if (!path.length) return null;
    const pos = path[path.length - 1];
    const key = `${pos.x},${pos.y}`;
    if (!out.has(key)) out.set(key, { key, pos, path, action: a });
  }
  return out.size > 1 ? [...out.values()] : null;
}

/** Actions with no board target (listed as buttons instead). */
export function untargeted(actions: LegalAction[]): LegalAction[] {
  return actions.filter((a) => {
    const t = actionTarget(a);
    return !t || !targetId(t);
  });
}

/** One counter card/item in a respond prompt, with its distinct targets/variants (wiz-war-3e3.12). */
export interface CounterGroup {
  cardId: string;
  actions: LegalAction[];
  variants: { key: string; actions: LegalAction[] }[];
}

/** Groups the flat 'counter' respond actions by card, then by target/variant (energy left to energyOptions). */
export function groupCounters(actions: LegalAction[]): CounterGroup[] {
  const groups = new Map<string, CounterGroup>();
  for (const a of actions) {
    if (a.kind !== 'counter' || a.action.type !== 'respond' || !a.action.cardId) continue;
    const id = a.action.cardId;
    let g = groups.get(id);
    if (!g) groups.set(id, (g = { cardId: id, actions: [], variants: [] }));
    g.actions.push(a);
    const key = JSON.stringify([a.action.target ?? null, a.action.params ?? null]);
    let v = g.variants.find((x) => x.key === key);
    if (!v) g.variants.push((v = { key, actions: [] }));
    v.actions.push(a);
  }
  return [...groups.values()];
}

/** Why an action needs confirming first (Gameplay settings, wiz-war-3e3.2): ending Move and Cast while moves or plays
 * are left, or casting a spell. Null: run it straight away. */
export function confirmReason(a: Action, actions: LegalAction[], opts: { confirmEnd: boolean; confirmCast: boolean }): 'end' | 'cast' | null {
  if (a.type === 'endMoveCast' && opts.confirmEnd && actions.some((x) => x.kind === 'move' || x.kind === 'cast' || x.kind === 'item' || x.kind === 'use')) return 'end';
  if (a.type === 'cast' && opts.confirmCast) return 'cast';
  return null;
}
