// The building-block interpreter (specs/012-card-creator phase 2): turns a card's blocks (custom/blocks.ts) into the
// engine's CardImpl, using the same helpers as the hand-written cards so targeting, counters, evasion, Strength and
// Shatter, logs and cues behave alike. Deterministic: dice come from the state's RNG; nothing else is random.
import { posKey, samePos, step } from '../board.js';
import { adjustSpeed, drawCards } from '../engine.js';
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
  canSee,
  MOVE_BLOCKING_OBJECTS,
} from '../rules.js';
import { rollDie } from '../rng.js';
import { cardDef, log, newId, player } from '../state.js';
import { card, m } from '../msg.js';
import { borderTargets, frameLabel, objectTargets, squareTargets, targetPos, wizardTargets } from '../targeting.js';
import { EFFECT_STATUS, hasStatus } from '../statuses.js';
import type { Dir, Effect, Frame, GameState, Pos, Target } from '../types.js';
import { damageTarget, edgesBordering, lands, owcTargets, selfTarget, threatens, v, wizardVariants } from '../cards/common.js';
import { queueMove } from '../moves.js';
import { canHexAt, discardRandom } from '../hexes.js';
import { BLOCK_EFFECT_END, CREATURE_RULES, EXPANSION_STEP_RUNNERS, EXPANSION_STEP_SQUARES } from '../hooks.js';
import { rotateSector } from '../cards/neutral.js';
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

/** A door step's edges: doors not sealed, unlocked ones for lockDoor, locked ones for unlockDoor. */
const doorStep = (a: Ability) => a.steps.some((x) => x.do === 'unlockDoor' || x.do === 'lockDoor');
function doorFits(s: GameState, key: string, a: Ability): boolean {
  const e = s.board.edges[key];
  if (!e || e.kind !== 'door' || e.sealed || e.destroyed) return false;
  return a.steps.some((x) => x.do === 'unlockDoor') ? !e.unlocked : !!e.unlocked;
}

/** The direction from `from` towards `to` when they share a row or column, else null. */
function lineDir(from: Pos, to: Pos): Dir | null {
  if (from.x === to.x && from.y !== to.y) return to.y < from.y ? 'N' : 'S';
  if (from.y === to.y && from.x !== to.x) return to.x < from.x ? 'W' : 'E';
  return null;
}

/** Squares a teleport of up to n steps reaches from `from`: through walls and doors, not closed seams; never onto a
 * wizard, a blocking object or a big creature. */
export function teleportSquares(s: GameState, from: Pos, n: number): Pos[] {
  const seen = new Set([posKey(from)]);
  let frontier = [from];
  const out: Pos[] = [];
  for (let i = 0; i < n; i++) {
    const next: Pos[] = [];
    for (const p of frontier)
      for (const d of ['N', 'E', 'S', 'W'] as Dir[]) {
        const st = step(s.board, p, d);
        if (!st || seen.has(posKey(st.to))) continue;
        seen.add(posKey(st.to));
        next.push(st.to);
        if (!wizardsAt(s, st.to).length && !s.objects.some((o) => samePos(o.pos, st.to) && MOVE_BLOCKING_OBJECTS.has(o.kind)) && !CREATURE_RULES.bigAt?.(s, st.to)) out.push(st.to);
      }
    frontier = next;
  }
  return out;
}

/** The seams a board has (west-east, north-south, and each portal pair). */
export const boardSeams = (s: GameState): string[] => ['we', 'ns', ...(s.board.portals ?? []).map((p) => `portal:${p.color}`)];
const seamLabel = (seam: string) => (seam.startsWith('portal:') ? m('grimoire.seam.portal', { c: m('colour', { c: seam.slice(7) }) }) : m(`grimoire.seam.${seam}`));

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
        const me = player(s, f.casterId);
        // one body change at a time: a transformed wizard can't shrink (Shrink)
        if (st.status === 'shrunk' && (me.transformation || hasStatus(s, me.id, 'shrunk'))) break;
        createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId }, data: { status: STATUS_EFFECT[st.status] }, ...(st.tokens ? { tokens: st.tokens } : {}) });
        if (st.status === 'shrunk') {
          dropTreasure(s, me);
          adjustSpeed(s, me);
        }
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
      case 'createHex':
      case 'createMist':
      case 'summon':
      case 'swapSectors':
      case 'closeSeam':
      case 'openSeams':
      case 'reflect':
      case 'healInstead':
      case 'shadowWall':
      case 'waterWave':
      case 'tradeLairs':
      case 'ugly': {
        // the expansion's code (loaded on demand in the client): without it the match must not go on
        const run = EXPANSION_STEP_RUNNERS[st.do];
        if (!run) throw new Error(`expansion code not loaded: ${st.do}`);
        run(s, f, st);
        break;
      }
      case 'throwSelf': {
        // an item use: the item leaves its carrier and lands on the target's square (as Dagger)
        const me = player(s, f.casterId);
        const i = f.kind === 'use' ? me.items.indexOf(f.cardId) : -1;
        if (i < 0) break;
        const land = targetPos(s, f.target) ?? me.pos;
        me.items.splice(i, 1);
        s.objects.push({ id: newId(s, 'o'), kind: 'item', pos: { ...land }, cardId: f.cardId, cracks: 0 });
        log(s, 'throw', m('custom.thrown', { card: card(cardDef(s, f.cardId).id) }), me.id, { defId: s.cards[f.cardId]?.defId, target: f.target, land: { ...land } });
        break;
      }
      case 'toughen': {
        // read by rules.ts damageWizard (effect.data.reduce)
        createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId }, data: { reduce: st.amount }, tokens: st.tokens });
        log(s, 'buff', m('custom.toughened', { name: player(s, f.casterId).name, n: st.amount }), f.casterId);
        break;
      }
      case 'unlockDoor':
      case 'lockDoor': {
        const e = f.target.kind === 'edge' ? s.board.edges[f.target.key] : undefined;
        if (!e || e.kind !== 'door' || e.sealed) break;
        if (st.do === 'unlockDoor') e.unlocked = true;
        else delete e.unlocked;
        log(s, 'door', m(st.do === 'unlockDoor' ? 'custom.unlocked' : 'custom.locked', { name: player(s, f.casterId).name }), f.casterId, {
          key: e.key,
          action: st.do === 'unlockDoor' ? 'unlock' : 'lock',
        });
        break;
      }
      case 'teleportTarget': {
        const pid = landedWizard(r);
        const to = f.params?.to as Pos | undefined;
        if (!pid || !to || wizardsAt(s, to).length) break;
        const t = player(s, pid);
        const from = { ...t.pos };
        t.pos = { ...to };
        log(s, 'move', m('custom.teleported', { name: t.name }), t.id, { teleport: true, from, to: { ...to } });
        enterSquare(s, t, from);
        break;
      }
      case 'drag': {
        const pid = landedWizard(r);
        if (!pid || pid === f.casterId) break;
        const me = player(s, f.casterId);
        const t = player(s, pid);
        const d = lineDir(t.pos, me.pos);
        const n = evalExpr(r, st.distance, BLOCK_LIMITS.teleport);
        if (!d) break;
        let moved = 0;
        for (let i = 0; i < n && t.alive && !samePos(t.pos, me.pos) && moveOne(s, t, d, { forced: true, noDoors: true }); i++) moved++;
        if (moved) log(s, 'move', m('custom.dragged', { name: t.name, n: moved }), t.id);
        break;
      }
      case 'lifeForMove': {
        const me = player(s, f.casterId);
        // losing life, not damage: nothing reduces, evades or turns it back; never down to 0
        const n = Math.min(evalExpr(r, st.amount, BLOCK_LIMITS.lifeForMove), me.life - 1);
        if (n <= 0 || !me.alive) break;
        me.life -= n;
        if (s.players[s.turn.active]?.id === me.id && s.turn.phase === 'moveCast') s.turn.movement += n;
        log(s, 'powerRun', m('custom.lifeForMove', { name: me.name, n }), me.id);
        break;
      }
      case 'rotateSector': {
        if (f.target.kind !== 'sector') break;
        rotateSector(s, f.target.index, st.turns);
        log(s, 'rotate', m('neutral.rotated'), f.casterId, { sector: f.target.index, rot: st.turns });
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
    case 'wizard': {
      let list = wizardVariants(ctx, t.range, { self: t.self ?? false, others: t.others ?? true, attack });
      // Trade Lairs: an enemy with a home, either home in the caster's sight
      if (a.steps.some((x) => x.do === 'tradeLairs')) {
        const me = player(s, ctx.casterId);
        const mine = s.board.homes[me.id];
        list = list.filter((x) => {
          const h = x.target.kind === 'wizard' && x.target.playerId !== me.id ? s.board.homes[x.target.playerId] : undefined;
          return !!mine && !!h && (canSee(s, me.pos, mine) || canSee(s, me.pos, h));
        });
      }
      const tp = a.steps.find((x) => x.do === 'teleportTarget');
      const drags = a.steps.some((x) => x.do === 'drag');
      const me = player(s, ctx.casterId).pos;
      const posOf = (x: Variant) => (x.target.kind === 'wizard' ? player(s, x.target.playerId).pos : null);
      // Drag: a wizard in a straight line in sight
      const inLine = drags ? list.filter((x) => x.target.kind === 'wizard' && x.target.playerId !== ctx.casterId && lineDir(posOf(x)!, me) && canSee(s, me, posOf(x)!)) : list;
      if (!tp || tp.do !== 'teleportTarget') return inLine;
      // the landing is picked as the card is cast (params.to: the board's destination picker)
      const n = evalExpr({ s, f: { energy: ctx.energy, casterId: ctx.casterId, target: { kind: 'none' } } as unknown as Frame }, tp.distance, BLOCK_LIMITS.teleport);
      return inLine.flatMap((x) => teleportSquares(s, posOf(x)!, n).map((to) => ({ ...x, params: { ...(x.params ?? {}), to }, label: m('custom.teleportTo', { target: x.label, pos: posKey(to) }) })));
    }
    case 'wizardOrObject':
      return owcTargets(ctx, t.range, attack);
    case 'square': {
      const builds = a.steps.some((x) => x.do === 'createObject');
      const hexes = a.steps.some((x) => x.do === 'createHex' || x.do === 'createMist');
      if (a.steps.some((x) => x.do === 'summon')) return (EXPANSION_STEP_SQUARES.summon?.(s, ctx.origin) ?? []).map((pos) => v(s, { kind: 'square', pos }));
      return squareTargets(ctx, t.range, (p) => (hexes ? canHexAt(s, p) : builds ? canCreateAt(s, p) : !samePos(p, ctx.origin) && wizardsAt(s, p).length === 0)).map((x) => v(s, x));
    }
    case 'edge':
      return t.is === 'open'
        ? borderTargets(ctx, t.range, (k) => {
            const e = s.board.edges[k];
            return e.kind === 'open' && !e.overlay;
          }).map((x) => v(s, x))
        : doorStep(a) && t.range === 'adjacent'
          ? // a door on the caster's own square's sides (as Remove Lock)
            edgesBordering(s, ctx.origin)
              .filter((k) => doorFits(s, k, a))
              .map((key) => v(s, { kind: 'edge', key }))
          : objectTargets(ctx, t.range)
              .filter((x) => x.kind === 'edge' && (!doorStep(a) || doorFits(s, x.key, a)))
              .map((x) => v(s, x));
    case 'frame':
      return [];
    case 'sector': {
      const swap = a.steps.some((x) => x.do === 'swapSectors');
      const secs = s.board.sectors;
      const colour = (i: number) => m('colour', { c: player(s, secs[i].ownerId).color });
      return secs.flatMap((_, i) =>
        swap
          ? secs.flatMap((__, j) => (j > i ? [v(s, { kind: 'sector', index: i }, m('custom.swapSectors', { a: colour(i), b: colour(j) }), { with: j })] : []))
          : [v(s, { kind: 'sector', index: i }, m('custom.sector', { colour: colour(i) }))],
      );
    }
    case 'seam': {
      const closed = s.board.closedSeams ?? [];
      return boardSeams(s)
        .filter((x) => !closed.includes(x))
        .map((seam) => v(s, { kind: 'none' }, m('grimoire.abolish.variant', { seam: seamLabel(seam) }), { seam }));
    }
    case 'board':
      if (a.steps[0]?.do === 'openSeams') return s.board.closedSeams?.length ? [v(s, { kind: 'none' }, m('neutral.entireBoard'))] : [];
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
  // Reflection: an attack card aimed at the caster alone (not an area, not several targets)
  if (
    a.steps.some((x) => x.do === 'reflect') &&
    !(
      f.kind === 'card' &&
      f.isAttack &&
      !f.params?.via &&
      cardDef(ctx.s, f.cardId).type === 'attack' &&
      f.target.kind === 'wizard' &&
      f.target.playerId === ctx.casterId &&
      !f.mods.area &&
      !f.mods.targets
    )
  )
    return [];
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
  allSteps(a.steps).some(
    (x) =>
      x.do === 'damage' ||
      x.do === 'stun' ||
      x.do === 'push' ||
      x.do === 'teleportTarget' ||
      x.do === 'drag' ||
      x.do === 'dot' ||
      x.do === 'discard' ||
      x.do === 'moveTarget' ||
      x.do === 'drop' ||
      x.do === 'endPhase',
  );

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
    // what expansion steps leave (a summoned creature, a closed seam) goes when the card's effect ends
    onEnd: (s: GameState, id: string, e?: Effect) => {
      for (const h of BLOCK_EFFECT_END) h(s, id, e);
    },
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
