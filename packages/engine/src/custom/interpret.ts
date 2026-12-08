// The building-block interpreter (specs/012-card-creator phase 2): turns a card's blocks (custom/blocks.ts) into the
// engine's CardImpl, using the same helpers as the hand-written cards so targeting, counters, evasion, Strength and
// Shatter, logs and cues behave alike. Deterministic: dice come from the state's RNG; nothing else is random.
import { samePos } from '../board.js';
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
} from '../rules.js';
import { rollDie } from '../rng.js';
import { cardDef, log, newId, player } from '../state.js';
import { m } from '../msg.js';
import { borderTargets, frameLabel, objectTargets, squareTargets } from '../targeting.js';
import type { Dir, Frame, GameState, Target } from '../types.js';
import { damageTarget, lands, owcTargets, selfTarget, threatens, v, wizardVariants } from '../cards/common.js';
import { BLOCK_LIMITS, type Ability, type BlocksBehavior, type Cond, type Expr, type Step } from './blocks.js';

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
          : me.hand.length;
  return clamp(Math.min(n + (e.add ?? 0), e.max ?? max), max);
}

function holds(r: Run, c: Cond): boolean {
  const t = r.f.target.kind === 'wizard' ? player(r.s, r.f.target.playerId) : null;
  if ('targetHasTrait' in c) return !!t && countItemsWithTrait(r.s, t, c.targetHasTrait) > 0;
  if ('targetLifeAtMost' in c) return !!t && t.life <= c.targetLifeAtMost;
  if ('casterInHome' in c) return isHome(r.s, player(r.s, r.f.casterId).pos);
  if ('rollAtLeast' in c) {
    const n = rollDie(r.s);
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
        createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId }, data: { status: st.status } });
        log(s, 'buff', m('custom.status', { name: player(s, f.casterId).name, status: st.status }), f.casterId);
        break;
      }
      case 'if':
        runSteps(r, holds(r, st.cond) ? st.then : (st.else ?? []));
        break;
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
      return squareTargets(ctx, t.range, (p) => (builds ? canCreateAt(s, p) : !samePos(p, ctx.origin) && wizardsAt(s, p).length === 0)).map((x) => v(s, x));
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
    case 'area': // the interpreter plays area targets from 4.7
      return [];
  }
}

function counterTargets(ctx: CastCtx, a: Ability, f: Frame): Variant[] {
  const t = a.target;
  // as the hand-written counters: a live spell by someone else, never Anti-Anti
  if (t.kind !== 'frame' || f.canceled || f.casterId === ctx.casterId || !f.isSpell || f.defId.endsWith('anti-anti')) return [];
  const ok = t.of === 'any' || (t.of === 'attack' ? f.isAttack : t.of === 'neutral' ? cardDef(ctx.s, f.cardId).type === 'neutral' : threatens(ctx.s, f, ctx.casterId) && !f.mods.area);
  return ok ? [{ target: { kind: 'spell', frameId: f.id } as Target, label: m('counters.counter', { frame: frameLabel(ctx.s, f) }) }] : [];
}

/** A building-block card's behaviour. */
export function blocksImpl(b: BlocksBehavior): CardImpl {
  const resolve = (s: GameState, f: Frame) => {
    const a = f.target.kind === 'spell' ? b.counter : b.cast;
    if (!a) return;
    runSteps({ s, f, dealt: 0, landed: null, budget: STEP_BUDGET }, a.steps);
  };
  return {
    variants: b.cast ? (ctx) => castVariants(ctx, b.cast!, ctx.def ? ctx.def.type === 'attack' : true) : undefined,
    counterVariants: b.counter ? (ctx, f) => counterTargets(ctx, b.counter!, f) : undefined,
    resolve,
  };
}

setBlockImpl(blocksImpl);
