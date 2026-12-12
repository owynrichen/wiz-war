import { allSquares, boardSquares, edgeLos, edgeSquares, isAdjacentSquare, manhattan, onBoard, posKey, samePos } from './board.js';
import { traitBlocked } from './globals.js';
import { counterCursed } from './hexes.js';
import { CREATURE_RULES, SEES } from './hooks.js';
import { itemStat } from './modifiers.js';
import { CastCtx, implFor, implKey, Variant } from './registry.js';
import { form, effectsOn, canSee, canSeeEdge, squareBlocksLos } from './rules.js';
import { cardDef } from './state.js';
import { card, m, type Msg, type Text } from './msg.js';
import type { Effect, Frame, GameState, PlayerId, PlayerState, Pos, Range, Target } from './types.js';

// Targeting helpers shared by card implementations.

export function ctxFor(s: GameState, casterId: PlayerId, cardId: string, energy: number, origin?: Pos, aroundCorner = false, boosted = false): CastCtx {
  const p = s.players.find((x) => x.id === casterId)!;
  return { s, casterId, cardId, def: cardDef(s, cardId), energy, origin: origin ?? p.pos, aroundCorner, boosted };
}

export function caster(ctx: CastCtx): PlayerState {
  return ctx.s.players.find((p) => p.id === ctx.casterId)!;
}

function seeOpts(ctx: CastCtx) {
  return { throughOneWall: itemStat(ctx.s, caster(ctx), 'seeThroughWalls') > 0 };
}

/** LOS from the cast origin, optionally bending around one corner. */
export function sees(ctx: CastCtx, to: Pos): boolean {
  const { s, origin } = ctx;
  if (canSee(s, origin, to, seeOpts(ctx))) return true;
  if (s.config.expansions && SEES.some((h) => h(s, ctx.casterId, origin, to))) return true;
  if (!ctx.aroundCorner) return false;
  // around one corner: via an intermediate square visible in a straight line
  for (const c of boardSquares(s.board)) {
    if (samePos(c, origin) || samePos(c, to)) continue;
    if (c.x !== origin.x && c.y !== origin.y) continue;
    if (c.x !== to.x && c.y !== to.y) continue;
    if (canSee(s, origin, c) && canSee(s, c, to)) return true;
  }
  return false;
}

export function inRange(ctx: CastCtx, pos: Pos, range: Range): boolean {
  switch (range) {
    case 'caster':
      return samePos(pos, ctx.origin);
    case 'adjacent':
      return isAdjacentSquare(ctx.s.board, ctx.origin, pos) && canSee(ctx.s, ctx.origin, pos);
    case 'los':
      return sees(ctx, pos);
    case 'sector':
      // same-sector range (Malefic Curses): on the same sector board as the cast origin
      return ctx.s.board.squares[posKey(pos)]?.sector === ctx.s.board.squares[posKey(ctx.origin)]?.sector;
    default:
      return true;
  }
}

const VISIBLE = new WeakMap<CastCtx, Set<string>>();

/** Optional cache shared across cast contexts while the state is known not to change (see withVisibilityCache). */
let scopedCache: Map<string, Set<string>> | null = null;

/** Run `fn` with visibility results shared between cast contexts. Only use when `fn` does not mutate state. */
export function withVisibilityCache<T>(fn: () => T): T {
  if (scopedCache) return fn();
  scopedCache = new Map();
  try {
    return fn();
  } finally {
    scopedCache = null;
  }
}

/** Squares visible from the cast origin (memoized per cast context). */
function visible(ctx: CastCtx): Set<string> {
  let v = VISIBLE.get(ctx);
  const key = `${ctx.casterId}|${ctx.origin.x},${ctx.origin.y}|${ctx.aroundCorner}`;
  if (!v && scopedCache) v = scopedCache.get(key);
  if (v) VISIBLE.set(ctx, v);
  if (!v) {
    v = new Set();
    for (const q of boardSquares(ctx.s.board)) if (sees(ctx, q)) v.add(`${q.x},${q.y}`);
    VISIBLE.set(ctx, v);
    scopedCache?.set(key, v);
  }
  return v;
}

export function edgeInRange(ctx: CastCtx, key: string, range: Range): boolean {
  const { s } = ctx;
  if (range === 'anywhere') return true;
  const sides = edgeSquares(key).filter((q) => onBoard(s.board, q));
  const vis = visible(ctx);
  // an adjacent wall or door is one bordering your own square
  if (sides.some((q) => samePos(q, ctx.origin))) return true;
  if (range === 'adjacent' || range === 'caster') return false;
  if (!sides.some((q) => vis.has(`${q.x},${q.y}`))) return false;
  const opts = { squareBlocks: (q: Pos) => squareBlocksLos(s, q) };
  if (edgeLos(s.board, ctx.origin, key, opts)) return true;
  if (!ctx.aroundCorner) return false;
  for (const k of vis) {
    const [x, y] = k.split(',').map(Number);
    const c = { x, y };
    if (c.x !== ctx.origin.x && c.y !== ctx.origin.y) continue;
    if (canSee(s, ctx.origin, c) && edgeLos(s.board, c, key, opts)) return true;
  }
  return false;
}

/** Wizards that may be targeted by a spell. */
export function wizardTargets(ctx: CastCtx, range: Range, opts: { self?: boolean; others?: boolean; attack?: boolean } = {}): Target[] {
  const { s } = ctx;
  const others = opts.others ?? true;
  return s.players
    .filter((p) => p.alive)
    .filter((p) => (p.id === ctx.casterId ? !!opts.self : others))
    .filter((p) => !(opts.attack && form(s, p) === 'mist-body'))
    .filter((p) => p.id === ctx.casterId || inRange(ctx, p.pos, range))
    .map((p) => ({ kind: 'wizard', playerId: p.id }) as Target);
}

/** False for walls, doors and objects that can't be the target being validated (ctx.only), so their range checks are skipped. */
function wanted(ctx: CastCtx, t: Target): boolean {
  const o = ctx.only;
  if (!o) return true;
  if (o.target.kind !== t.kind) return false;
  if (t.kind === 'edge' && (o.target as { key: string }).key !== t.key) return false;
  return stableStringify(t) === o.key;
}

/** Objects a spell may target to damage (the Totem spirits join when Bestial Forces loads). */
export const DAMAGEABLE_OBJECTS = new Set(['stone-block', 'rosebush', 'thornbush']);

/** Walls, doors and damageable objects as targets. */
export function objectTargets(ctx: CastCtx, range: Range): Target[] {
  const { s } = ctx;
  const out: Target[] = [];
  for (const e of Object.values(s.board.edges)) {
    if (e.kind === 'open' || e.maxCracks === null) continue;
    if (!wanted(ctx, { kind: 'edge', key: e.key })) continue;
    if (edgeInRange(ctx, e.key, range)) out.push({ kind: 'edge', key: e.key });
  }
  for (const o of s.objects) {
    if (!DAMAGEABLE_OBJECTS.has(o.kind)) continue;
    if (!wanted(ctx, { kind: 'object', objectId: o.id })) continue;
    if (inRange(ctx, o.pos, range)) out.push({ kind: 'object', objectId: o.id });
  }
  return out;
}

export function squareTargets(ctx: CastCtx, range: Range, filter: (p: Pos) => boolean): Target[] {
  return allSquares(ctx.s.board)
    .filter((p) => filter(p) && inRange(ctx, p, range))
    .map((pos) => ({ kind: 'square', pos }) as Target);
}

/** Border lines between two on-board squares. */
export function borderTargets(ctx: CastCtx, range: Range, filter: (key: string) => boolean): Target[] {
  const { s } = ctx;
  const out: Target[] = [];
  for (const e of Object.values(s.board.edges)) {
    if (!wanted(ctx, { kind: 'edge', key: e.key })) continue;
    const [a, b] = edgeSquares(e.key);
    if (!onBoard(s.board, a) || !onBoard(s.board, b)) continue;
    if (!filter(e.key)) continue;
    if (edgeInRange(ctx, e.key, range)) out.push({ kind: 'edge', key: e.key });
  }
  return out;
}

export function targetPos(s: GameState, t: Target): Pos | null {
  switch (t.kind) {
    case 'wizard':
      return s.players.find((p) => p.id === t.playerId)!.pos;
    case 'square':
      return t.pos;
    case 'creature':
      return CREATURE_RULES.pos?.(s, t.creatureId) ?? null;
    case 'object':
      return s.objects.find((o) => o.id === t.objectId)?.pos ?? null;
    case 'edge': {
      const [a, b] = edgeSquares(t.key);
      return onBoard(s.board, a) ? a : b;
    }
    default:
      return null;
  }
}

export function targetLabel(s: GameState, t: Target): Text {
  switch (t.kind) {
    case 'wizard':
      return s.players.find((p) => p.id === t.playerId)!.name;
    case 'square':
      return m('target.square', { x: String(t.pos.x), y: String(t.pos.y) });
    case 'object': {
      const o = s.objects.find((x) => x.id === t.objectId);
      return o ? m('object', { kind: o.kind }) : m('target.object');
    }
    case 'edge': {
      const e = s.board.edges[t.key];
      return m('target.edge', { kind: e && e.kind !== 'open' ? e.kind : 'open' });
    }
    case 'spell': {
      const f = s.stack.find((x) => x.id === t.frameId);
      return f ? frameLabel(s, f) : m('target.spell');
    }
    case 'effect': {
      const e = s.effects.find((x) => x.id === t.effectId);
      return e ? m('target.effect', { card: card(cardDef(s, e.cardId).id), name: s.players.find((p) => p.id === e.casterId)?.name ?? 'undefined' }) : m('target.spell');
    }
    case 'self':
      return m('target.self');
    case 'creature':
      return CREATURE_RULES.label?.(s, t.creatureId) ?? '';
    case 'sector': {
      const sec = s.board.sectors[t.index];
      const owner = sec && s.players.find((p) => p.id === sec.ownerId);
      return owner ? m('target.sector', { colour: m('colour', { c: owner.color }) }) : m('target.aSector');
    }
    default:
      return '';
  }
}

export function frameLabel(s: GameState, f: Frame): Msg {
  const name = s.players.find((p) => p.id === f.casterId)?.name ?? '?';
  if (f.kind === 'punch') return m('frame.punch', { name });
  if (f.kind === 'pickup') return m('frame.pickup', { name });
  if (f.kind === 'creature') return m('frame.creature', { name, creature: CREATURE_RULES.label?.(s, f.params.creatureId) ?? '' });
  return m('frame.card', { name, card: card(cardDef(s, f.cardId).id) });
}

/** Does this frame target the given wizard? */
export function frameTargets(f: Frame, pid: PlayerId): boolean {
  if (f.target.kind === 'wizard' && f.target.playerId === pid) return true;
  return Array.isArray(f.mods.targets) && f.mods.targets.includes(pid);
}

export function frameIsLos(s: GameState, f: Frame): boolean {
  if (f.kind === 'punch') return true;
  if (!f.cardId) return false;
  const impl = implFor(f.defId);
  if (impl?.los) return impl.los(f);
  const r = cardDef(s, f.cardId).range;
  return r === 'los' || r === 'adjacent';
}

export function isFireCard(s: GameState, cardId: string): boolean {
  return cardDef(s, cardId).traits.includes('Fire');
}

/** Whether a player may cast a card (form & global restrictions). */
export function castRestricted(s: GameState, p: PlayerState, cardId: string, asCounter: boolean): Msg | null {
  const def = cardDef(s, cardId);
  const f = form(s, p);
  if (!asCounter && (f === 'golem-form' || f === 'werewolf-form' || f === 'slime-form') && def.type !== 'item' && !def.traits.includes('Mundane')) return m('restrict.form');
  if (traitBlocked(s, def.traits)) return m('restrict.flood');
  if (asCounter && counterCursed(s, p.id)) return m('restrict.counterCurse');
  return null;
}

export function variantKey(v: { target: Target; params?: Record<string, any> }): string {
  return stableStringify({ t: v.target, p: v.params ?? {} });
}

export function stableStringify(v: any): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  return `{${Object.keys(v)
    .filter((k) => v[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`)
    .join(',')}}`;
}

export function within(ctx: CastCtx, pos: Pos, n: number) {
  return manhattan(ctx.origin, pos) <= n;
}

export type { Variant, Effect };
export { implFor, implKey, effectsOn };
