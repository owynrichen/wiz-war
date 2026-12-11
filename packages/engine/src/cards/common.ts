import { edgeSquares, onBoard, samePos } from '../board.js';
import { hasStatus, statusEffects } from '../statuses.js';
import { adjustSpeed, evades, hitWizard, HitOptions } from '../engine.js';
import type { CastCtx, Variant } from '../registry.js';
import { createEffect, damageEdge, damageObject, effectKey, endEffect, keyOfCard, loseItemToDiscard } from '../rules.js';
import { cardDef, log, player } from '../state.js';
import { card, m, type Text } from '../msg.js';
import { objectTargets, targetLabel, wizardTargets } from '../targeting.js';
import { CREATURE_RULES } from '../hooks.js';
import type { Effect, Frame, GameState, PlayerId, Pos, Range, Target } from '../types.js';

export function v(s: GameState, target: Target, label?: Text, params?: Record<string, any>): Variant {
  return { target, params, label: label ?? targetLabel(s, target) };
}

/** "target object, wizard, or creature" */
export function owcTargets(ctx: CastCtx, range: Range, attack = true): Variant[] {
  const creatures = ctx.s.creatures?.length ? (CREATURE_RULES.targets?.(ctx, range, { attack }) ?? []) : [];
  return [...wizardTargets(ctx, range, { attack }), ...objectTargets(ctx, range), ...creatures].map((t) => v(ctx.s, t));
}

/** Creatures a "wizard or creature" spell may target (Bestial Forces; none in matches without creatures). */
export function creatureVariants(ctx: CastCtx, range: Range): Variant[] {
  return ctx.s.creatures?.length ? (CREATURE_RULES.targets?.(ctx, range, { attack: true }) ?? []).map((t) => v(ctx.s, t)) : [];
}

export function wizardVariants(ctx: CastCtx, range: Range, opts: { self?: boolean; others?: boolean; attack?: boolean } = {}): Variant[] {
  return wizardTargets(ctx, range, opts).map((t) => v(ctx.s, t, t.kind === 'wizard' && t.playerId === ctx.casterId ? m('target.self') : undefined));
}

export interface DmgOpts extends HitOptions {
  perPoint?: boolean;
}

/** Deal damage to a wizard, wall/door, or object target. Returns damage dealt to wizards. */
export function damageTarget(s: GameState, f: Frame, t: Target, amount: number, opts: DmgOpts = {}): number {
  // Strength: double any physical damage dealt by the wizard
  const viaCreature = f.kind === 'creature' || !!f.params?.via;
  if (opts.magical === false && (viaCreature ? !!CREATURE_RULES.strong?.(s, f) : hasStatus(s, f.casterId, 'strength'))) amount *= 2;
  if (t.kind === 'wizard') return hitWizard(s, f, t.playerId, amount, opts);
  if (t.kind === 'creature') {
    CREATURE_RULES.hit?.(s, f, t.creatureId, amount, opts);
    return 0;
  }
  const shatter = hasStatus(s, f.casterId, 'shatter');
  if (t.kind === 'edge') damageEdge(s, t.key, amount, f.casterId, opts.perPoint || shatter);
  if (t.kind === 'object') damageObject(s, t.objectId, amount, opts.element, f.casterId, opts.perPoint || shatter);
  return 0;
}

/** Attack effect check (used for non-damage attacks such as curses). Returns true if it lands. */
export function lands(s: GameState, f: Frame, pid: PlayerId, unevadable = false): boolean {
  const t = player(s, pid);
  if (!t.alive) return false;
  if (f.isAttack && !unevadable) {
    const hom = statusEffects(s, pid, 'ward')[0];
    if (hom && f.kind !== 'punch') {
      log(s, 'homunculus', m('common.homunculus', { name: t.name }), pid);
      return false;
    }
  }
  if (evades(s, f, pid, unevadable)) {
    log(s, 'evade', m('common.evades', { name: t.name }), pid);
    return false;
  }
  return true;
}

export function transform(s: GameState, f: Frame, pid: PlayerId, tokens?: number | null): Effect {
  const p = player(s, pid);
  if (p.transformation) endEffect(s, p.transformation, 'replaced');
  const e = createEffect(s, f, { target: { kind: 'wizard', playerId: pid }, tokens });
  p.transformation = e.id;
  log(s, 'transform', m('common.transforms', { name: p.name, card: card(cardDef(s, f.cardId).id) }), pid, { defId: cardDef(s, f.cardId).id });
  adjustSpeed(s, p);
  return e;
}

/** A Water spell affects a wizard: Fire spells on him end, Acid Bath washes off, Fire items destroyed. */
export function waterAffects(s: GameState, pid: PlayerId) {
  const p = player(s, pid);
  for (const e of [...s.effects]) {
    if (e.target.kind !== 'wizard' || e.target.playerId !== pid) continue;
    const def = cardDef(s, e.cardId);
    if (def.traits.includes('Fire') || effectKey(e) === 'acid-bath') endEffect(s, e.id, 'washed away');
  }
  for (const c of [...p.items]) {
    if (cardDef(s, c).traits.includes('Fire')) {
      log(s, 'item', m('common.extinguished', { card: card(cardDef(s, c).id) }), pid);
      loseItemToDiscard(s, p, c);
    }
  }
}

export function selfTarget(ctx: CastCtx): Target {
  return { kind: 'wizard', playerId: ctx.casterId };
}

/** Edges bordering the given square (doors/walls next to a wizard). */
export function edgesBordering(s: GameState, pos: Pos): string[] {
  return Object.keys(s.board.edges).filter((k) => {
    const [a, b] = edgeSquares(k);
    return samePos(a, pos) || samePos(b, pos);
  });
}

export function otherSide(s: GameState, key: string, pos: Pos): Pos | null {
  const [a, b] = edgeSquares(key);
  const o = samePos(a, pos) ? b : a;
  return onBoard(s.board, o) ? o : null;
}

export function itemKey(s: GameState, cardId: string) {
  return keyOfCard(s, cardId);
}

/** Frame damages/affects the given wizard (for Shield-type counters). */
export function threatens(s: GameState, f: Frame, pid: PlayerId): boolean {
  if (f.canceled) return false;
  if (f.target.kind === 'wizard' && f.target.playerId === pid) return true;
  if (Array.isArray(f.mods.targets) && f.mods.targets.includes(pid)) return true;
  return !!f.mods.area;
}

export function attackedBy(s: GameState, f: Frame, pid: PlayerId): boolean {
  return f.isAttack && f.casterId !== pid && threatens(s, f, pid);
}
