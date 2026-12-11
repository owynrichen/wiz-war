// The building-block interpreter (specs/012-card-creator phase 2): turns a card's blocks (custom/blocks.ts) into the
// engine's CardImpl, using the same helpers as the hand-written cards so targeting, counters, evasion, Strength and
// Shatter, logs and cues behave alike. Deterministic: dice come from the state's RNG; nothing else is random.
import { posKey, samePos } from '../board.js';
import { drawCards } from '../engine.js';
import { setBlockImpl, type CardImpl, type CastCtx, type Variant } from '../registry.js';
import {
  canCreateAt,
  countItemsWithTrait,
  createEdge,
  createEffect,
  damageWizard,
  destroyEdge,
  edgeAdjacentWizards,
  enterSquare,
  healWizard,
  isHome,
  moveOne,
  requireHandLimit,
  wizardsAt,
  dropItem,
  dropTreasure,
  endEffect,
  loseItemToDiscard,
} from '../rules.js';
import { rollDie } from '../rng.js';
import { cardDef, log, newId, player } from '../state.js';
import { card, m } from '../msg.js';
import { borderTargets, frameLabel, objectTargets, squareTargets, wizardTargets } from '../targeting.js';
import { EFFECT_STATUS } from '../statuses.js';
import type { Dir, Frame, GameState, Target } from '../types.js';
import { damageTarget, lands, owcTargets, selfTarget, threatens, v, wizardVariants } from '../cards/common.js';
import { queueMove } from '../moves.js';
import { canHexAt, discardRandom } from '../hexes.js';
import { EXPANSION_STEP_RUNNERS } from '../hooks.js';
import { allSteps, BLOCK_LIMITS, type Ability, type BlocksBehavior, type Cond, type Expr, type Step, type TargetSpec } from './blocks.js';

/** Executed steps per resolve at most (an `if` counts too): a card can never loop or run away. */
export const STEP_BUDGET = 64;

interface Run {
  s: GameState;
  f: Frame;
  /** damage dealt to wizards by this card so far */
  dealt: number;
  /** whether an attack has already landed on (or been evaded by) its wizard target */
  landed: boolean | null;
  budget: number;
}

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, Math.trunc(n)));

export function evalExpr(r: Pick<Run, 's' | 'f'>, e: Expr, max: number): number {
  if (typeof e === 'number') return clamp(e, max);
  if ('energy' in e) return clamp(r.f.energy * (e.mul ?? 1) + (e.add ?? 0), max);
  if ('roll' in e) {
    let n = 0;
    for (let i = 0; i < e.roll; i++) n += rollDie(r.s, { roller: r.f.casterId, purpose: 'custom-roll' });
    log(r.s, 'roll', m('custom.roll', { name: player(r.s, r.f.casterId).name, n }), r.f.casterId, { value: n });
    n += e.add ?? 0;
    return clamp(e.half ? Math.floor(n / 2) : n, max);
  }
  const t = r.f.target.kind === 'wizard' ? player(r.s, r.f.target.playerId) : null;
  const me = player(r.s, r.f.casterId);
  const n =
    e.count === 'targetItemsWithTrait'
      ? t
        ? countItemsWithTrait(r.s, t, e.trait ?? '')
        : 0
      : e.count === 'casterItems'
        ? me.items.length
        : e.count === 'targetStun'
          ? (t?.stun ?? 0)
          : e.count === 'cardsInTargetHand'
            ? (t?.hand.length ?? 0)
            : me.hand.length;
  return clamp(Math.min(n + (e.add ?? 0), e.max ?? max), max);
}

function holds(r: Run, c: Cond): boolean {
  const t = r.f.target.kind === 'wizard' ? player(r.s, r.f.target.playerId) : null;
  if ('targetHasTrait' in c) return !!t && countItemsWithTrait(r.s, t, c.targetHasTrait) > 0;
  if ('targetLifeAtMost' in c) return !!t && t.life <= c.targetLifeAtMost;
  if ('casterInHome' in c) return isHome(r.s, player(r.s, r.f.casterId).pos);
  if ('rollAtLeast' in c) {
    const n = rollDie(r.s, { roller: r.f.casterId, purpose: 'custom-roll-at-least' });
    log(r.s, 'roll', m('custom.roll', { name: player(r.s, r.f.casterId).name, n }), r.f.casterId, { value: n });
    return n >= c.rollAtLeast;
  }
  return r.f.energy >= c.energySpentAtLeast;
}

/** The wizard target, once the attack has landed (non-damage effects on a wizard check evasion once). */
function landedWizard(r: Run): string | null {
  if (r.f.target.kind !== 'wizard') return null;
  const pid = r.f.target.playerId;
  if (r.landed === null) r.landed = !r.f.isAttack || pid === r.f.casterId || r.dealt > 0 || lands(r.s, r.f, pid);
  return r.landed && player(r.s, pid).alive ? pid : null;
}

function away(r: Run, pid: string): Dir {
  const from = player(r.s, r.f.casterId).pos;
  const to = player(r.s, pid).pos;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
}

function runSteps(r: Run, steps: Step[]) {
  for (const st of steps) {
    if (--r.budget < 0) {
      log(r.s, 'custom', m('custom.budget'));
      return;
    }
    const { s, f } = r;
    switch (st.do) {
      case 'damage': {
        const n = evalExpr(r, st.amount, BLOCK_LIMITS.damage);
        const dealt = damageTarget(s, f, f.target, n, { ...(st.element ? { element: st.element } : {}), ...(st.physical ? { magical: false } : {}) });
        r.dealt += dealt;
        // effects after the damage apply to a wizard only if it hit
        if (f.target.kind === 'wizard' && f.target.playerId !== f.casterId) r.landed = dealt > 0;
        break;
      }
      case 'stun': {
        if (st.onlyIfDamaged && r.dealt <= 0) break;
        const pid = st.onlyIfDamaged ? (f.target.kind === 'wizard' && player(s, f.target.playerId).alive ? f.target.playerId : null) : landedWizard(r);
        const n = evalExpr(r, st.amount, BLOCK_LIMITS.small);
        if (!pid || n <= 0) break;
        const t = player(s, pid);
        t.stun += n;
        log(s, 'stun', n === 1 ? m('attacks.stunned', { name: t.name }) : m('custom.stunnedN', { name: t.name, n }), t.id);
        break;
      }
      case 'heal': {
        const pid = st.who === 'caster' ? f.casterId : landedWizard(r);
        const n = evalExpr(r, st.amount, BLOCK_LIMITS.small);
        if (!pid || n <= 0) break;
        healWizard(s, pid, n);
        log(s, 'heal', m('custom.healed', { name: player(s, pid).name, n }), pid);
        break;
      }
      case 'draw': {
        const pid = st.who === 'caster' ? f.casterId : landedWizard(r);
        const n = evalExpr(r, st.amount, BLOCK_LIMITS.small);
        if (!pid || n <= 0) break;
        const p = player(s, pid);
        drawCards(s, p, n);
        requireHandLimit(s, p);
        break;
      }
      case 'teleport': {
        if (f.target.kind !== 'square') break;
        const me = player(s, f.casterId);
        if (!me.alive || wizardsAt(s, f.target.pos).length) break;
        const from = me.pos;
        me.pos = { ...f.target.pos };
        log(s, 'move', m('neutral.teleports', { name: me.name }), me.id, { teleport: true, from: { ...from }, to: { ...me.pos } });
        enterSquare(s, me, from);
        break;
      }
      case 'push': {
        const pid = landedWizard(r);
        if (!pid || pid === f.casterId) break;
        const w = player(s, pid);
        const d = away(r, pid);
        const n = evalExpr(r, st.distance, BLOCK_LIMITS.push);
        let moved = 0;
        for (let i = 0; i < n && w.alive && moveOne(s, w, d, { forced: true }); i++) moved++;
        if (moved) log(s, 'move', m('custom.pushed', { name: w.name, n: moved }), w.id);
        break;
      }
      case 'createEdge': {
        if (f.target.kind !== 'edge') break;
        const e = s.board.edges[f.target.key];
        if (!e || e.kind !== 'open' || e.overlay) break;
        const eff = createEffect(s, f, { tokens: null });
        createEdge(s, f.target.key, st.edge, eff.id, st.edge === 'wall' ? { material: 'stone', maxCracks: st.cracks } : { homeOf: f.casterId, maxCracks: st.cracks });
        log(s, 'create', m(st.edge === 'wall' ? 'neutral.stoneWall' : 'neutral.doorAppears'), f.casterId);
        break;
      }
      case 'destroyEdge': {
        if (f.target.kind !== 'edge') break;
        const key = f.target.key;
        const e = s.board.edges[key];
        if (!e || e.kind === 'open') break;
        const near = edgeAdjacentWizards(s, key);
        destroyEdge(s, key);
        for (const w of near) {
          if (st.splash <= 0) break;
          log(s, 'damage', m('neutral.rubble', { name: w.name }), w.id);
          damageWizard(s, w.id, st.splash, { magical: false, sourceId: f.casterId, isAttack: false });
        }
        break;
      }
      case 'createObject': {
        if (f.target.kind !== 'square' || !canCreateAt(s, f.target.pos)) break;
        const eff = createEffect(s, f, { tokens: null });
        s.objects.push({ id: newId(s, 'o'), kind: st.object, pos: { ...f.target.pos }, effectId: eff.id, ownerId: f.casterId, cracks: 0 });
        log(s, 'create', m('neutral.creationAppears', { kind: st.object }), f.casterId);
        break;
      }
      case 'cancelFrame': {
        if (f.target.kind !== 'spell') break;
        const id = f.target.frameId;
        const t = s.stack.find((x) => x.id === id);
        if (t && !t.defId.endsWith('anti-anti')) t.canceled = true;
        break;
      }
      case 'status': {
        // the effect names the base effect whose rules it takes (statuses.ts EFFECT_STATUS), for as many turns as given
        createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId }, data: { status: STATUS_EFFECT[st.status] }, ...(st.tokens ? { tokens: st.tokens } : {}) });
        log(s, 'buff', m('custom.status', { name: player(s, f.casterId).name, status: STATUS_EFFECT[st.status] }), f.casterId);
        break;
      }
      case 'global': {
        // the whole board while it lasts (tokens from the energy spent: the card is temporary); its rules are read live
        // from the effect (globals.ts), so ending it (tokens, the caster, Dispel) ends them
        createEffect(s, f, { target: { kind: 'none' }, data: { global: { rules: st.rules } } });
        log(s, 'global', m('custom.globalStarts', { card: card(f.defId) }), f.casterId);
        for (const o of st.onCast ?? []) {
          if (o.do === 'dropAll')
            for (const p of s.players) {
              if (!p.alive) continue;
              if (p.treasure) dropTreasure(s, p);
              for (const c of [...p.items]) dropItem(s, p, c);
            }
          else {
            for (const e of [...s.effects]) if (s.effects.includes(e) && e.data?.global === undefined && cardDef(s, e.cardId).traits.includes(o.trait)) endEffect(s, e.id, 'washed away');
            for (const fr of s.stack) if (fr.cardId && fr.id !== f.id && cardDef(s, fr.cardId).traits.includes(o.trait)) fr.canceled = true;
            for (const p of s.players) for (const c of [...p.items]) if (cardDef(s, c).traits.includes(o.trait)) loseItemToDiscard(s, p, c);
          }
        }
        break;
      }
      case 'dot': {
        const pid = landedWizard(r);
        const n = evalExpr(r, st.amount, BLOCK_LIMITS.dot);
        if (!pid || n <= 0) break;
        // dealt at the start of each of the caster's turns while it lasts (engine.ts startTurn), like Acid Bath
        createEffect(s, f, { target: { kind: 'wizard', playerId: pid }, data: { dot: n }, tokens: st.tokens });
        log(s, 'curse', m('custom.dotStarts', { name: player(s, pid).name, n, turns: st.tokens }), pid);
        break;
      }
      case 'if':
        runSteps(r, holds(r, st.cond) ? st.then : (st.else ?? []));
        break;
      case 'discard': {
        const pid = landedWizard(r);
        const n = evalExpr(r, st.amount, BLOCK_LIMITS.small);
        if (pid && n > 0) discardRandom(s, player(s, pid), n);
        break;
      }
      case 'moveTarget': {
        const pid = landedWizard(r);
        const n = evalExpr(r, st.distance, BLOCK_LIMITS.push);
        if (pid && pid !== f.casterId && n > 0) queueMove(s, f.casterId, pid, n);
        break;
      }
      case 'drop': {
        const pid = landedWizard(r);
        if (!pid) break;
        const p = player(s, pid);
        if (p.treasure) dropTreasure(s, p);
        else if (p.items.length) dropItem(s, p, p.items[0]);
        break;
      }
      case 'endPhase': {
        const pid = landedWizard(r);
        if (pid && s.players[s.turn.active].id === pid && s.turn.phase === 'moveCast') s.turn.flags.endMoveCast = true;
        break;
      }
      case 'createHex': {
        // the expansion's code (loaded on demand in the client): without it the match must not go on
        const run = EXPANSION_STEP_RUNNERS[st.do];
        if (!run) throw new Error('expansion code not loaded: createHex');
        run(s, f, st);
        break;
      }
      case 'rollTable': {
        const n = rollDie(s, { roller: f.casterId, purpose: 'custom-roll-table' });
        log(s, 'roll', m('custom.roll', { name: player(s, f.casterId).name, n }), f.casterId, { value: n });
        runSteps(r, st.rows[n - 1] ?? []);
        break;
      }
    }
  }
}

function castVariants(ctx: CastCtx, a: Ability, attack: boolean): Variant[] {
  const t = a.target;
  const s = ctx.s;
  switch (t.kind) {
    case 'self':
      return [v(s, selfTarget(ctx), m('neutral.yourself'))];
    case 'wizard':
      return wizardVariants(ctx, t.range, { self: t.self ?? false, others: t.others ?? true, attack });
    case 'wizardOrObject':
      return owcTargets(ctx, t.range, attack);
    case 'square': {
      const builds = a.steps.some((x) => x.do === 'createObject');
      const hexes = a.steps.some((x) => x.do === 'createHex');
      return squareTargets(ctx, t.range, (p) => (hexes ? canHexAt(s, p) : builds ? canCreateAt(s, p) : !samePos(p, ctx.origin) && wizardsAt(s, p).length === 0)).map((x) => v(s, x));
    }
    case 'edge':
      return t.is === 'open'
        ? borderTargets(ctx, t.range, (k) => {
            const e = s.board.edges[k];
            return e.kind === 'open' && !e.overlay;
          }).map((x) => v(s, x))
        : objectTargets(ctx, t.range)
            .filter((x) => x.kind === 'edge')
            .map((x) => v(s, x));
    case 'frame':
      return [];
    case 'board':
      // one global effect of a card at a time (as Flood, Fog and Gravity)
      return s.effects.some((e) => e.defId === ctx.def?.id && e.data?.global) ? [] : [v(s, { kind: 'none' }, m('neutral.entireBoard'))];
    case 'area':
      // one variant: the whole shape (who is in it is fixed as it is cast: onCast)
      return areaTargets(ctx, t, attack).length ? [v(s, { kind: 'none' }, m('custom.area', { shape: t.shape }))] : [];
  }
}

/** The wizards in an area shape, from the caster's point of view. */
export function areaTargets(ctx: CastCtx, t: Extract<TargetSpec, { kind: 'area' }>, attack: boolean): string[] {
  const s = ctx.s;
  const self = t.others === false;
  const ids = (ts: Target[]) => ts.flatMap((x) => (x.kind === 'wizard' ? [x.playerId] : []));
  if (t.shape === 'losWizards') return ids(wizardTargets(ctx, 'los', { self, others: true, attack }));
  if (t.shape === 'adjacentWizards') return ids(wizardTargets(ctx, 'adjacent', { self, others: true, attack }));
  // the caster's sector: every living wizard standing in it
  const sector = s.board.squares[posKey(ctx.origin)]?.sector;
  return s.players.filter((p) => p.alive && (self || p.id !== ctx.casterId) && s.board.squares[posKey(p.pos)]?.sector === sector).map((p) => p.id);
}

function counterTargets(ctx: CastCtx, a: Ability, f: Frame): Variant[] {
  const t = a.target;
  // as the hand-written counters: a live spell by someone else, never Anti-Anti
  if (t.kind !== 'frame' || f.canceled || f.casterId === ctx.casterId || !f.isSpell || f.defId.endsWith('anti-anti')) return [];
  const ok = t.of === 'any' || (t.of === 'attack' ? f.isAttack : t.of === 'neutral' ? cardDef(ctx.s, f.cardId).type === 'neutral' : threatens(ctx.s, f, ctx.casterId) && !f.mods.area);
  return ok ? [{ target: { kind: 'spell', frameId: f.id } as Target, label: m('counters.counter', { frame: frameLabel(ctx.s, f) }) }] : [];
}

/** Base effect key a status takes its rules from (statuses.ts EFFECT_STATUS, reversed). */
const STATUS_EFFECT: Record<string, string> = Object.fromEntries(Object.entries(EFFECT_STATUS).map(([k, v]) => [v, k]));

/** Run an ability's steps on its frame: once, or once per wizard of an area (each with its own landing). */
function runAbility(s: GameState, f: Frame, a: Ability) {
  if (a.target.kind !== 'area') return runSteps({ s, f, dealt: 0, landed: null, budget: STEP_BUDGET }, a.steps);
  let budget = STEP_BUDGET;
  for (const pid of (f.mods.targets ?? []) as string[]) {
    if (!player(s, pid).alive) continue;
    const one = { ...f, target: { kind: 'wizard', playerId: pid } as Target };
    const r = { s, f: one, dealt: 0, landed: null, budget };
    runSteps(r, a.steps);
    budget = r.budget;
    if (one.kept) f.kept = true;
  }
}

/** An area's wizards, fixed as it is cast (counters and Shield see them in f.mods.targets). */
function fixArea(s: GameState, f: Frame, a: Ability | undefined) {
  if (a?.target.kind !== 'area') return;
  const ctx = { s, casterId: f.casterId, cardId: f.cardId, def: cardDef(s, f.cardId), energy: f.energy, origin: f.origin, aroundCorner: !!f.mods.aroundCorner, boosted: false } as CastCtx;
  f.mods.targets = areaTargets(ctx, a.target, f.isAttack);
}

/** Whether an ability is an attack on others (it damages, stuns, pushes or curses a target that isn't the caster). */
const attacks = (a: Ability) =>
  a.target.kind !== 'self' &&
  a.target.kind !== 'frame' &&
  allSteps(a.steps).some((x) => x.do === 'damage' || x.do === 'stun' || x.do === 'push' || x.do === 'dot' || x.do === 'discard' || x.do === 'moveTarget' || x.do === 'drop' || x.do === 'endPhase');

/** A building-block card's behaviour. */
export function blocksImpl(b: BlocksBehavior): CardImpl {
  const resolve = (s: GameState, f: Frame) => {
    const a = f.target.kind === 'spell' ? b.counter : b.cast;
    if (a) runAbility(s, f, a);
  };
  const uses = b.item?.uses ?? [];
  const area = [b.cast, ...uses].some((a) => a?.target.kind === 'area');
  return {
    variants: b.cast ? (ctx) => castVariants(ctx, b.cast!, ctx.def ? ctx.def.type === 'attack' : true) : undefined,
    counterVariants: b.counter ? (ctx, f) => counterTargets(ctx, b.counter!, f) : undefined,
    ...(area ? { area: true, onCast: (s: GameState, f: Frame) => fixArea(s, f, f.kind === 'use' ? uses[f.params.use ?? 0] : b.cast) } : {}),
    resolve,
    // an item's uses while carried (frames from them have kind 'use' and params.use)
    ...(uses.length
      ? {
          itemUses: (ctx: CastCtx) =>
            uses.flatMap((a, use) => castVariants(ctx, a, attacks(a)).map((x) => ({ ...x, params: { ...(x.params ?? {}), use }, label: m('custom.use', { n: use + 1, target: x.label }) }))),
          useIsAttack: (f: Frame) => attacks(uses[f.params.use ?? 0] ?? uses[0]),
          resolveUse: (s: GameState, f: Frame) => {
            const a = uses[f.params.use ?? 0];
            // item uses get no cast-time hook: an area use takes its wizards as it resolves
            if (a?.target.kind === 'area' && !f.mods.targets) fixArea(s, f, a);
            if (a) runAbility(s, f, a);
          },
        }
      : {}),
  };
}

setBlockImpl(blocksImpl);
