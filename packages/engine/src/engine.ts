import { both, card, m, type Msg, type Text } from './msg.js';
import { noPickUp, traitBlocked } from './globals.js';
import { hasStatus, statusEffects } from './statuses.js';
import { formMods, itemStat } from './modifiers.js';
import { boardSquares, samePos, isAdjacentSquare } from './board.js';
import { implFor, implKey, Variant } from './registry.js';
import { rollDie, shuffle } from './rng.js';
import { beguiledFrom } from './hexes.js';
import {
  AFTER_FRAME,
  AFTER_HIT,
  AFTER_MOVE,
  BEFORE_HIT,
  CARRY_BLOCKED,
  PUNCH_DAMAGE,
  CAST_ORIGINS,
  CREATURE_RULES,
  ENERGY_OF,
  FRAME_PUSHED,
  KEEP_TOKENS,
  PUNCH,
  ROOTED,
  TOKEN_REMOVED,
  TURN_START,
} from './hooks.js';
import {
  baseSpeed,
  canSee,
  countItemsWithTrait,
  dropItem,
  dropTreasure,
  effectsOn,
  endEffect,
  enterSquare,
  form,
  gainItem,
  handCount,
  handLimit,
  hasItem,
  healWizard,
  keyOfCard,
  killWizard,
  moveOne,
  objectsAt,
  randomDir,
  requireHandLimit,
  treasuresAt,
  victoryPoints,
  damageWizard,
  DamageInfo,
  checkStep,
  maintainedBy,
  alivePlayers,
  squareEmpty,
  canHoldDoor,
  closeAbandonedDoors,
  checkDeadlyTreasures,
} from './rules.js';
import { activePlayer, cardDef, cardName, log, newId, player } from './state.js';
import { castRestricted, ctxFor, frameIsLos, frameLabel, frameTargets, stableStringify, targetLabel, targetPos, variantKey } from './targeting.js';
import type { Action, ActionEnvelope, Dir, Edge, Frame, GameState, Modifier, PlayerId, PlayerState, Pos, Target } from './types.js';

/** A move the rules don't allow: `message` in English, `msg` for showing in the player's language. */
export class RuleError extends Error {
  msg?: Msg;
  constructor(text: Text) {
    const b = both(text);
    super(b.text);
    this.msg = b.msg;
  }
}

function fail(text: Text): never {
  throw new RuleError(text);
}

// ---------------------------------------------------------------------------
// Energy
// ---------------------------------------------------------------------------

/** Whether a card may boost speed: flash energy never does (MC-R2), and Curse of Ice forbids speed boosts. */
export function canBoostSpeedWith(s: GameState, p: PlayerState, cardId: string): boolean {
  if (!s.config.expansions) return true;
  if (cardDef(s, cardId).energyKind === 'flash') return false;
  return !effectsOn(s, p.id, 'curse-of-ice').length;
}

/** A random-energy card (MC-R3): its printed bonus (0 for a spell with the die icon), or null if not random. */
function randomBonus(s: GameState, cardId: string): number | null {
  if (!s.config.expansions) return null;
  const d = cardDef(s, cardId);
  if (d.energyKind === 'random') return d.energyValue ?? 0;
  if (d.randomEnergy) return 0;
  return null;
}

/** The energy a card gives. A random-energy card shows its bonus plus 2 (a die's floor expectation) until it is
 * committed, when committedEnergy rolls for it. */
export function energyValueOf(s: GameState, p: PlayerState, cardId: string): number | null {
  const r = randomBonus(s, cardId);
  const kind = s.config.expansions ? cardDef(s, cardId).energyKind : undefined;
  const v = r !== null ? r + 2 : kind && ENERGY_OF[kind] ? ENERGY_OF[kind](s) : cardDef(s, cardId).energyValue;
  if (v === null) return null;
  return v + itemStat(s, p, 'spellEnergy');
}

/** Energy of cards actually spent: random-energy cards roll one die now (logged for everyone), Powerstone after it. */
export function committedEnergy(s: GameState, p: PlayerState, energyCardIds: string[]): number {
  if (!s.config.expansions || !energyCardIds.some((c) => randomBonus(s, c) !== null)) return spellEnergy(s, p, energyCardIds);
  let sum = 0;
  for (const c of energyCardIds) {
    const r = randomBonus(s, c);
    if (r === null) {
      sum += energyValueOf(s, p, c) ?? 0;
      continue;
    }
    const roll = rollDie(s, { roller: p.id, purpose: 'random-energy' });
    log(s, 'roll', m('chaos.energyRoll', { name: p.name, card: card(cardDef(s, c).id), n: roll, total: roll + r }), p.id, { value: roll });
    sum += roll + r + itemStat(s, p, 'spellEnergy');
  }
  return sum;
}

export function spellEnergy(s: GameState, p: PlayerState, energyCardIds: string[]): number {
  if (!energyCardIds.length) return 1;
  return energyCardIds.reduce((sum, c) => sum + (energyValueOf(s, p, c) ?? 0), 0);
}

function validateEnergyCards(s: GameState, p: PlayerState, ids: string[], exclude: string[], allowTwo: boolean) {
  if (ids.length > (allowTwo ? 2 : 1)) fail(m('error.tooManyEnergy'));
  const seen = new Set<string>();
  for (const c of ids) {
    if (seen.has(c)) fail(m('error.duplicateEnergy'));
    seen.add(c);
    if (!p.hand.includes(c)) fail(m('error.energyNotInHand'));
    if (exclude.includes(c)) fail(m('error.cardUsedTwice'));
    if (energyValueOf(s, p, c) === null) fail(m('error.noEnergyValue'));
  }
}

// ---------------------------------------------------------------------------
// Casting options
// ---------------------------------------------------------------------------

export const MODIFIER_KEYS = new Set(['around-the-corner', 'astral-projection', 'add']);
const SELF_MOVE = new Set(['teleport', 'windrider', 'pass-through-wall', 'swap', 'mad-dash']);

export function canAttackNow(s: GameState, p: PlayerState): boolean {
  if (s.turnsTaken[p.id] <= 1) return false;
  const allowed = hasStatus(s, p.id, 'extraAttack') ? 2 : 1;
  if (s.turn.attacks >= allowed) return false;
  if (form(s, p) === 'mist-body' || form(s, p) === 'slime-form') return false;
  if (s.turn.stunned && s.turn.moved) {
    // stunned wizards may move or attack (Adrenaline: attack once and move)
    if (!(hasStatus(s, p.id, 'extraAttack') && s.turn.attacks === 0)) return false;
  }
  return true;
}

export interface CastOptionsInput {
  cardId: string;
  energyCardIds?: string[];
  modifiers?: Modifier[];
  /** only list variants aimed at this target (validating a chosen action) */
  only?: Target;
  /** cast through this creature (Bestial Forces): from its square, as its attack */
  via?: string;
}

/** Only wall/door/object targets are narrowed: those lists are the costly ones (line of sight to every edge), and no card derives other variants from them. */
function onlyKey(t: Target | undefined) {
  return t && (t.kind === 'edge' || t.kind === 'object') ? { target: t, key: stableStringify(t) } : undefined;
}

/** Empty squares within 3 (orthogonal distance, ignoring walls) that Astral Projection can cast from. */
export function astralSquares(s: GameState, p: PlayerState): Pos[] {
  const out: Pos[] = [];
  for (const { x, y } of boardSquares(s.board)) {
    const d = Math.abs(x - p.pos.x) + Math.abs(y - p.pos.y);
    if (d >= 1 && d <= 3 && squareEmpty(s, { x, y })) out.push({ x, y });
  }
  return out;
}

function modifierInfo(s: GameState, p: PlayerState, mods: Modifier[]) {
  let origin = p.pos;
  let around = false;
  let add = false;
  for (const mod of mods) {
    if (!p.hand.includes(mod.cardId)) fail(m('error.modifierNotInHand'));
    const k = keyOfCard(s, mod.cardId);
    if (!MODIFIER_KEYS.has(k)) fail(m('error.notModifier'));
    if (k === 'around-the-corner') around = true;
    if (k === 'add') add = true;
    if (k === 'astral-projection') {
      if (!mod.pos) fail(m('error.astralNeedsSquare'));
      if (!astralSquares(s, p).some((q) => q.x === mod.pos!.x && q.y === mod.pos!.y)) fail(m('error.astralNeedsEmpty'));
      origin = mod.pos;
    }
  }
  return { origin, around, add };
}

/** Variants for casting a card from hand on the active player's turn. */
export function castVariants(s: GameState, pid: PlayerId, input: CastOptionsInput): Variant[] {
  const p = player(s, pid);
  const def = cardDef(s, input.cardId);
  if (!p.hand.includes(input.cardId)) return [];
  if (def.type !== 'attack' && def.type !== 'neutral') return [];
  if (MODIFIER_KEYS.has(implKey(def.id))) return [];
  if (castRestricted(s, p, input.cardId, false)) return [];
  const impl = implFor(def.id);
  if (!impl?.variants) return [];
  const mods = input.modifiers ?? [];
  let info;
  try {
    info = modifierInfo(s, p, mods);
    validateEnergyCards(
      s,
      p,
      input.energyCardIds ?? [],
      [input.cardId, ...mods.map((m) => m.cardId)],
      mods.some((m) => keyOfCard(s, m.cardId) === 'add'),
    );
  } catch {
    return [];
  }
  const energy = spellEnergy(s, p, input.energyCardIds ?? []);
  // through a creature: from its square, using the creature's attack, not the wizard's
  const viaPos = input.via ? (CREATURE_RULES.castVia?.(s, pid, input.via, input.cardId) ?? null) : null;
  if (input.via && (!viaPos || mods.length)) return [];
  if (!input.via && s.turn.activation) return [];
  const beguiled = s.config.expansions && !mods.length && !viaPos ? beguiledFrom(s, pid) : null;
  const ctx = ctxFor(s, pid, input.cardId, energy, viaPos ?? beguiled ?? info.origin, info.around, (input.energyCardIds ?? []).length > 0);
  ctx.only = onlyKey(input.only);
  // a stunned wizard who attacked may not leave his square, even by spells
  if (s.turn.stunned && s.turn.attacked && SELF_MOVE.has(implKey(def.id))) return [];
  const variants = impl.variants(ctx);
  // Skull Servant (Necromancy): line-of-sight spells may also be cast from its square
  if (s.config.expansions && !beguiled && !viaPos && !mods.length && def.ranges.includes('los'))
    for (const from of CAST_ORIGINS.flatMap((h) => h(s, pid))) {
      const c2 = ctxFor(s, pid, input.cardId, energy, from, info.around, (input.energyCardIds ?? []).length > 0);
      c2.only = ctx.only;
      for (const v2 of impl.variants(c2)) variants.push({ ...v2, params: { ...(v2.params ?? {}), castFrom: { ...from } } });
    }
  // attack restrictions
  return variants.filter((v) => {
    const f = { kind: 'card', cardId: input.cardId, defId: def.id, target: v.target, params: v.params ?? {} } as Frame;
    const isAttack = impl.isAttack ? impl.isAttack(f) : def.type === 'attack';
    // Beguile: 1 neutral or 1 additional attack spell from the target's square
    if (beguiled) return isAttack || def.type === 'neutral';
    if (viaPos) return true;
    return !isAttack || canAttackNow(s, p);
  });
}

/** Variants for using a carried item. */
export function itemUseVariants(s: GameState, pid: PlayerId, itemId: string, energyCardIds: string[] = [], only?: Target): Variant[] {
  const p = player(s, pid);
  const fromEffect = s.effects.some((e) => e.cardId === itemId && e.casterId === pid);
  if (!p.items.includes(itemId) && !fromEffect) return [];
  const impl = implFor(s.cards[itemId].defId);
  if (!impl?.itemUses) return [];
  if (traitBlocked(s, cardDef(s, itemId).traits)) return [];
  try {
    validateEnergyCards(s, p, energyCardIds, [itemId], false);
  } catch {
    return [];
  }
  const energy = spellEnergy(s, p, energyCardIds);
  const ctx = ctxFor(s, pid, itemId, energy, undefined, false, energyCardIds.length > 0);
  ctx.only = onlyKey(only);
  return impl.itemUses(ctx).filter((v) => {
    const f = { kind: 'use', cardId: itemId, defId: s.cards[itemId].defId, target: v.target, params: v.params ?? {} } as Frame;
    const isAttack = impl.useIsAttack ? impl.useIsAttack(f) : false;
    return !isAttack || canAttackNow(s, p);
  });
}

export interface CounterOption {
  cardId: string;
  fromItem: boolean;
  variants: Variant[];
}

export function counterOptions(s: GameState, pid: PlayerId, frame: Frame, energyCardIds: string[] = []): CounterOption[] {
  const p = player(s, pid);
  if (!p.alive || (frame.casterId === pid && frame.kind !== 'card')) return [];
  const out: CounterOption[] = [];
  const energy = spellEnergy(s, p, energyCardIds);
  for (const c of p.hand) {
    if (energyCardIds.includes(c)) continue;
    const impl = implFor(s.cards[c].defId);
    if (!impl?.counterVariants) continue;
    if (castRestricted(s, p, c, true)) continue;
    const v = impl.counterVariants(ctxFor(s, pid, c, energy), frame);
    if (v.length) out.push({ cardId: c, fromItem: false, variants: v });
  }
  for (const c of p.items) {
    const impl = implFor(s.cards[c].defId);
    if (!impl?.itemCounterUses) continue;
    const v = impl.itemCounterUses(ctxFor(s, pid, c, energy), frame);
    if (v.length) out.push({ cardId: c, fromItem: true, variants: v });
  }
  return out;
}

function hasCounters(s: GameState, pid: PlayerId, frame: Frame): boolean {
  return counterOptions(s, pid, frame).length > 0;
}

// ---------------------------------------------------------------------------
// Stack
// ---------------------------------------------------------------------------

export function respondentsFor(s: GameState, f: Frame): PlayerId[] {
  const n = s.players.length;
  const out: PlayerId[] = [];
  for (let i = 0; i < n; i++) {
    const p = s.players[(s.turn.active + i) % n];
    if (!p.alive) continue;
    if (p.id === f.casterId) continue;
    out.push(p.id);
  }
  return out;
}

export function newFrame(s: GameState, init: Partial<Frame> & Pick<Frame, 'kind' | 'casterId' | 'target'>): Frame {
  return {
    id: newId(s, 'f'),
    cardId: '',
    defId: '',
    params: {},
    energy: 1,
    energyCardIds: [],
    modifierCardIds: [],
    origin: player(s, init.casterId).pos,
    status: 'open',
    queue: [],
    isSpell: false,
    isAttack: false,
    canceled: false,
    reduce: {},
    durationReduction: 0,
    mods: {},
    ...init,
  };
}

export function pushFrame(s: GameState, f: Frame) {
  const impl = f.defId ? implFor(f.defId) : undefined;
  f.queue = impl?.mundane ? [] : respondentsFor(s, f);
  s.stack.push(f);
  if (s.config.expansions) for (const h of FRAME_PUSHED) h(s, f);
}

function resolveFrame(s: GameState, f: Frame) {
  s.stack = s.stack.filter((x) => x.id !== f.id);
  const caster = player(s, f.casterId);
  if (f.canceled) {
    log(s, 'cancel', m('log.cancel', { spell: frameLabel(s, f) }), f.casterId);
    if (
      s.options?.reattackAfterCounter &&
      f.isAttack &&
      f.kind !== 'creature' &&
      !f.params.via &&
      caster.alive &&
      activePlayer(s).id === caster.id &&
      s.turn.phase === 'moveCast' &&
      s.turn.attacks > 0
    ) {
      s.turn.attacks -= 1;
      log(s, 'reattack', m('log.reattack', { name: caster.name }), caster.id);
    }
  } else if (!caster.alive && f.kind !== 'pickup') {
    log(s, 'fizzle', m('log.fizzle', { spell: frameLabel(s, f) }), f.casterId);
  } else {
    // Wall of Earth raised in the attack's path stands while the attack resolves (immune to damage)
    const earth: { key: string; prev: Edge }[] = [];
    for (const key of (f.mods.earth ?? []) as string[]) {
      const e = s.board.edges[key];
      if (!e || e.kind !== 'open') continue;
      earth.push({ key, prev: { ...e } });
      Object.assign(e, { kind: 'wall', maxCracks: null, material: 'earth' });
    }
    try {
      if (f.kind === 'card') {
        implFor(f.defId)!.resolve(s, f);
      } else if (f.kind === 'use') {
        implFor(f.defId)!.resolveUse!(s, f);
      } else if (f.kind === 'punch') {
        resolvePunch(s, f);
      } else if (f.kind === 'creature') {
        CREATURE_RULES.resolve?.(s, f);
      }
    } finally {
      for (const { key, prev } of earth) s.board.edges[key] = prev;
      if (earth.length) log(s, 'block', m('log.wallOfEarthCollapses'));
    }
    if (s.config.expansions) for (const h of AFTER_FRAME) h(s, f);
  }
  // card disposal
  if (f.kind === 'card' && !f.kept) {
    if (f.mods.absorbedBy) {
      const a = player(s, f.mods.absorbedBy);
      a.hand.push(f.cardId);
      requireHandLimit(s, a);
    } else s.discard.push(f.cardId);
  }
  if (f.kind === 'use' && f.mods.discardItem) {
    // item consumed (already removed by impl when needed)
  }
  s.discard.push(...f.energyCardIds, ...f.modifierCardIds);
  for (const p of s.players) requireHandLimit(s, p);
}

/** Drive the game forward until input is needed. */
export function advance(s: GameState) {
  for (let guard = 0; guard < 1000; guard++) {
    checkWin(s);
    if (s.winner) {
      s.turn.phase = 'over';
      s.pending = [];
      return;
    }
    // drop pending decisions for dead players; a Phoenix Flames prompt dropped with its dead holder still leaves the wizard
    // it was asked about dying (it used to leave them alive at 0 life, wiz-war-nhll.1)
    const dropped = s.pending.filter((d) => !player(s, d.playerId).alive);
    if (dropped.length) {
      s.pending = s.pending.filter((d) => player(s, d.playerId).alive);
      for (const d of dropped) if (d.kind === 'choice' && d.handler === 'phoenix' && d.data?.wizard && player(s, d.data.wizard).alive) CHOICE_HANDLERS.phoenix(s, d, ['pass']);
    }
    closeAbandonedDoors(s);
    checkDeadlyTreasures(s);
    if (s.pending.length) return;
    if (s.stack.length) {
      const top = s.stack[s.stack.length - 1];
      if (top.status === 'open') {
        let next: PlayerId | undefined;
        while ((next = top.queue.shift())) {
          if (hasCounters(s, next, top)) break;
        }
        if (next) {
          s.pending.push({ kind: 'respond', playerId: next, frameId: top.id });
          return;
        }
        top.status = 'resolve';
      }
      resolveFrame(s, top);
      continue;
    }
    const act = activePlayer(s);
    if (s.turn.phase === 'moveCast') {
      if (!act.alive) {
        endTurn(s);
        continue;
      }
      if (s.turn.flags.endTurn) {
        endTurn(s);
        continue;
      }
      if (s.turn.flags.endMoveCast) {
        s.turn.phase = 'discardDraw';
        // a creature's activation ends with its wizard's move-and-cast phase (a pickup through it, say, can end the
        // phase): left open, every draw and discard is refused and the turn can never finish (wiz-war-czh.32)
        if (s.turn.activation) delete s.turn.activation;
        log(s, 'phase', m('log.toDiscardDraw', { name: act.name }), act.id);
      }
      return;
    }
    if (s.turn.phase === 'discardDraw') {
      if (!act.alive || s.turn.drew || s.turn.flags.endTurn) {
        endTurn(s);
        continue;
      }
      return;
    }
    if (s.turn.phase === 'timePasses') {
      startTurn(s);
      continue;
    }
    return;
  }
  throw new Error('advance loop did not settle');
}

// ---------------------------------------------------------------------------
// Turn structure
// ---------------------------------------------------------------------------

/** Who was alive when the action now being applied started (for R-17a); not game state, so it never reaches a digest. */
const aliveBeforeAction = new WeakMap<GameState, Set<PlayerId>>();

export function checkWin(s: GameState) {
  if (s.winner) return;
  const alive = alivePlayers(s);
  if (alive.length === 1) {
    s.winner = alive[0].id;
    log(s, 'win', m('log.lastStanding', { name: alive[0].name }), alive[0].id);
    return;
  }
  if (alive.length === 0) {
    // R-17a (specs/018): a wizard who dies in the action cannot win, so when everyone left dies together the active
    // player loses and the first of the others still in the game before the action, in turn order, wins.
    const before = aliveBeforeAction.get(s);
    const n = s.players.length;
    const others = Array.from({ length: n - 1 }, (_, i) => s.players[(s.turn.active + 1 + i) % n]);
    const p = others.find((o) => !before || before.has(o.id)) ?? s.players[s.turn.active];
    s.winner = p.id;
    log(s, 'win', m('log.doubleKill', { name: p.name }), p.id);
    return;
  }
  const order = [...s.players.slice(s.turn.active), ...s.players.slice(0, s.turn.active)];
  for (const p of order) {
    if (p.alive && victoryPoints(s, p) >= s.victoryPoints) {
      s.winner = p.id;
      log(s, 'win', m('log.victoryPoints', { name: p.name, n: s.victoryPoints }), p.id);
      return;
    }
  }
}

function resetTurn(s: GameState) {
  s.turn.movement = 0;
  s.turn.attacked = false;
  s.turn.attacks = 0;
  s.turn.boostUsed = false;
  s.turn.stunChoice = null;
  s.turn.stunned = false;
  s.turn.moved = false;
  s.turn.drew = false;
  s.turn.flags = {};
  s.turn.heldDoor = null;
  if (s.turn.activation) delete s.turn.activation;
}

export function startTurn(s: GameState) {
  const p = activePlayer(s);
  resetTurn(s);
  s.turn.number += 1;
  s.turnsTaken[p.id] = (s.turnsTaken[p.id] ?? 0) + 1;
  log(s, 'turn', m('log.turnBegins', { name: p.name }), p.id);
  // doors held open last turn swing shut at the start of the holder's next turn
  for (const e of Object.values(s.board.edges)) if (e.heldBy === p.id) delete e.heldBy;
  // 1. Time passes
  const lifestones = p.items.filter((c) => keyOfCard(s, c) === 'lifestone').length;
  if (lifestones) healWizard(s, p.id, lifestones);
  for (const e of [...s.effects]) {
    if (e.casterId !== p.id || !s.effects.includes(e)) continue;
    // a building-block card's damage over time (custom/interpret.ts 'dot'); base effects never carry data.dot
    if (e.data?.dot && e.target.kind === 'wizard') {
      const t = player(s, e.target.playerId);
      if (t.alive) {
        log(s, 'damage', m('custom.dotBurns', { name: t.name, n: e.data.dot }), t.id);
        damageWizard(s, t.id, e.data.dot, { magical: true, sourceId: p.id, isAttack: false });
      }
    }
    if (s.config.expansions && implKey(e.defId) === 'curse-of-fire' && e.target.kind === 'wizard') {
      const t = player(s, e.target.playerId);
      if (t.alive) {
        log(s, 'damage', m('hex.curseBurns', { name: t.name }), t.id);
        damageWizard(s, t.id, 1, { magical: true, element: 'fire', sourceId: p.id, isAttack: false });
      }
    }
    if (implKey(e.defId) === 'acid-bath' && e.target.kind === 'creature') CREATURE_RULES.damage?.(s, e.target.creatureId, 2, { magical: true, sourceId: p.id });
    if (implKey(e.defId) === 'acid-bath' && e.target.kind === 'wizard') {
      const t = player(s, e.target.playerId);
      if (t.alive) {
        log(s, 'damage', m('log.acidBurns', { name: t.name }), t.id);
        damageWizard(s, t.id, 2, { magical: true, sourceId: p.id, isAttack: false });
      }
    }
  }
  if (!p.alive) {
    s.turn.phase = 'moveCast';
    return;
  }
  for (const e of [...s.effects]) {
    if (e.casterId !== p.id || e.tokens === null || !s.effects.includes(e)) continue;
    if (s.config.expansions && KEEP_TOKENS.some((h) => h(s, p))) continue;
    e.tokens -= 1;
    if (s.config.expansions) for (const h of TOKEN_REMOVED) h(s, e);
    if (e.tokens <= 0) endEffect(s, e.id, 'expired');
  }
  if (p.stun > 0) {
    p.stun -= 1;
    s.turn.stunned = true;
    log(s, 'stun', m('log.stunned', { name: p.name }), p.id);
  }
  if (s.creatures?.length) CREATURE_RULES.startTurn?.(s, p);
  // tacks adjacent at start of turn may be collected
  s.turn.flags.tacksEligible = s.objects.filter((o) => o.kind === 'tacks' && isAdjacentSquare(s.board, p.pos, o.pos)).map((o) => o.id);
  // 2. Move and cast
  s.turn.phase = 'moveCast';
  s.turn.baseSpeed = baseSpeed(s, p);
  s.turn.movement = s.turn.baseSpeed;
  if (s.config.expansions) for (const h of TURN_START) h(s, p);
}

export function endTurn(s: GameState) {
  const n = s.players.length;
  const cur = activePlayer(s);
  if (cur.alive) {
    // Discard any overflow (safety)
    requireHandLimit(s, cur);
    if (s.pending.length) return;
  }
  s.turn.flags.unlocked = [];
  for (let i = 1; i <= n; i++) {
    const idx = (s.turn.active + i) % n;
    if (s.players[idx].alive) {
      s.turn.active = idx;
      break;
    }
  }
  s.turn.phase = 'timePasses';
}

/** Apply a movement-speed change (e.g. transformation) to the current turn. */
export function adjustSpeed(s: GameState, p: PlayerState) {
  if (activePlayer(s).id !== p.id || s.turn.phase !== 'moveCast') return;
  const nb = baseSpeed(s, p);
  s.turn.movement += nb - s.turn.baseSpeed;
  s.turn.baseSpeed = nb;
}

// ---------------------------------------------------------------------------
// Attacks & damage helpers for cards
// ---------------------------------------------------------------------------

/** Determine whether the wizard evades this frame (rolled once per frame/target). */
export function evades(s: GameState, f: Frame, pid: PlayerId, unevadable = false): boolean {
  f.mods.evade ??= {};
  if (pid in f.mods.evade) return f.mods.evade[pid];
  let ev = false;
  const t = player(s, pid);
  if ((f.mods.evaded ?? []).includes(pid)) ev = true;
  else if (!unevadable && f.isAttack) {
    if (form(s, t) === 'gnome-form') {
      const r = rollDie(s, { roller: t.id, purpose: 'evade-gnome' });
      ev = r <= 2;
      log(s, 'roll', m('log.evadeRoll', { name: t.name, form: 'gnome', r, ev: ev ? 'yes' : 'no' }), pid, { value: r });
    }
    if (!ev && hasStatus(s, pid, 'invisible')) {
      const r = rollDie(s, { roller: t.id, purpose: 'evade-invisible' });
      ev = r >= 2;
      log(s, 'roll', m('log.evadeRoll', { name: t.name, form: 'invisible', r, ev: ev ? 'yes' : 'no' }), pid, { value: r });
    }
    // Classic Grimoire Shrink: evade on 3-4
    if (!ev && hasStatus(s, pid, 'shrunk')) {
      const r = rollDie(s, { roller: t.id, purpose: 'evade-shrunk' });
      ev = r >= 3;
      log(s, 'roll', m('log.evadeRoll', { name: t.name, form: 'shrunk', r, ev: ev ? 'yes' : 'no' }), pid, { value: r });
    }
  }
  f.mods.evade[pid] = ev;
  return ev;
}

export interface HitOptions extends Partial<DamageInfo> {
  unevadable?: boolean;
}

/** Deal attack damage from a frame to a wizard, honoring evasion, Homunculus, and Shield reductions. */
export function hitWizard(s: GameState, f: Frame, pid: PlayerId, amount: number, opts: HitOptions = {}): number {
  const t = player(s, pid);
  if (!t.alive) return 0;
  // a Fire spell warms up a wizard under Curse of Ice (Malefic Curses)
  if (s.config.expansions && f.cardId && (opts.element === 'fire' || cardDef(s, f.cardId).traits.includes('Fire')))
    for (const e of effectsOn(s, pid, 'curse-of-ice')) endEffect(s, e.id, 'washed away');
  const unevadable = !!opts.unevadable;
  if ((opts.isAttack ?? f.isAttack) && form(s, t) === 'mist-body') {
    log(s, 'mist', m('log.mist', { name: t.name }), pid);
    return 0;
  }
  // Homunculus intercepts LOS attacks that target its owner
  const hom = f.isAttack && frameIsLos(s, f) && frameTargets(f, pid) ? statusEffects(s, pid, 'ward')[0] : undefined;
  if (hom) {
    hom.data.life = (hom.data.life ?? hom.energy) - amount;
    log(s, 'homunculus', m('log.homunculus', { name: t.name }), pid);
    if (hom.data.life <= 0) endEffect(s, hom.id, 'destroyed');
    if (!unevadable) return 0;
  }
  if (evades(s, f, pid, unevadable)) {
    log(s, 'evade', m('log.evades', { name: t.name, spell: frameLabel(s, f) }), pid);
    return 0;
  }
  if (s.config.expansions) for (const h of BEFORE_HIT) amount = h(s, f, pid, amount, { magical: opts.magical ?? true });
  const red = opts.exact ? 0 : (f.reduce[pid] ?? 0);
  const dmg = amount - red;
  if (red) f.reduce[pid] = Math.max(0, red - amount);
  if (dmg <= 0) {
    log(s, 'damage', m('log.shieldAbsorbs', { name: t.name }), pid);
    return 0;
  }
  const casterPos = f.kind === 'creature' || f.params?.via ? f.origin : player(s, f.casterId).pos;
  const dealt = damageWizard(s, pid, dmg, {
    magical: opts.magical ?? true,
    element: opts.element,
    // Classic Grimoire Reflection: whoever turned the attack back counts as its source
    sourceId: f.mods.reflectedBy ?? f.casterId,
    isAttack: opts.isAttack ?? f.isAttack,
    sourcePos: opts.sourcePos ?? casterPos,
    exact: opts.exact,
    ...(f.kind === 'creature' || f.params?.via ? { sourceCreature: (f.params.creatureId ?? f.params.via) as string } : {}),
  });
  if (s.config.expansions && dealt > 0) {
    f.mods.dealt = { ...(f.mods.dealt ?? {}), [pid]: ((f.mods.dealt ?? {})[pid] ?? 0) + dealt };
    for (const h of AFTER_HIT) h(s, f, pid, dealt);
  }
  return dealt;
}

// ---------------------------------------------------------------------------
// Punching
// ---------------------------------------------------------------------------

export function punchTargets(s: GameState, p: PlayerState, stretch = false): PlayerState[] {
  return s.players.filter((o) => o.alive && o.id !== p.id && form(s, o) !== 'mist-body' && (stretch ? canSee(s, p.pos, o.pos) : isAdjacentSquare(s.board, p.pos, o.pos) && canSee(s, p.pos, o.pos)));
}

export function resolvePunch(s: GameState, f: Frame) {
  const p = player(s, f.casterId);
  if (f.target.kind === 'creature') {
    // punching a creature (BF-R14): a fist's damage, then the creature's own rules
    const fm = formMods(s, p);
    let dmg = fm.punch ?? 1;
    if (fm.punchDie) {
      dmg = rollDie(s, { roller: p.id, purpose: 'punch-werewolf' });
      log(s, 'roll', m('log.werewolfRolls', { name: p.name, n: dmg }), p.id, { value: dmg });
    }
    if (s.config.expansions) for (const h of PUNCH_DAMAGE) dmg = Math.max(dmg, h(s, p));
    // a player-made item's punch damage (as Dagger: the higher of it and the fist)
    dmg = Math.max(dmg, itemStat(s, p, 'punchDamage'));
    for (let k = itemStat(s, p, 'punchDice'); k > 0; k--) {
      const r = rollDie(s, { roller: p.id, purpose: 'punch-mightstone' });
      log(s, 'roll', m('log.mightstoneAdds', { n: r }), p.id, { value: r });
      dmg += r;
    }
    if (hasStatus(s, p.id, 'strength')) dmg *= 2;
    log(s, 'punch', m('log.punches', { name: p.name, other: CREATURE_RULES.label?.(s, f.target.creatureId) ?? '' }), p.id);
    CREATURE_RULES.hit?.(s, f, f.target.creatureId, dmg, { magical: false });
    return;
  }
  const targets: PlayerId[] = f.mods.targets ?? (f.target.kind === 'wizard' ? [f.target.playerId] : []);
  for (const tid of targets) {
    const t = player(s, tid);
    if (!t.alive) continue;
    const fm = formMods(s, p);
    let dmg = fm.punch ?? 1;
    if (fm.punchDie) {
      dmg = rollDie(s, { roller: p.id, purpose: 'punch-werewolf' });
      log(s, 'roll', m('log.werewolfRolls', { name: p.name, n: dmg }), p.id, { value: dmg });
    }
    if (s.config.expansions) for (const h of PUNCH_DAMAGE) dmg = Math.max(dmg, h(s, p));
    // a player-made item's punch damage (as Dagger: the higher of it and the fist)
    dmg = Math.max(dmg, itemStat(s, p, 'punchDamage'));
    for (let k = itemStat(s, p, 'punchDice'); k > 0; k--) {
      const r = rollDie(s, { roller: p.id, purpose: 'punch-mightstone' });
      log(s, 'roll', m('log.mightstoneAdds', { n: r }), p.id, { value: r });
      dmg += r;
    }
    if (hasStatus(s, p.id, 'strength')) dmg *= 2;
    log(s, 'punch', m('log.punches', { name: p.name, other: t.name }), p.id);
    if (evades(s, f, tid)) {
      log(s, 'evade', m('log.evadesPunch', { name: t.name }), tid);
      continue;
    }
    if (s.config.expansions && PUNCH.some((h) => h(s, f, p, t))) continue;
    hitWizard(s, f, tid, dmg, { magical: false });
    const cloaks = p.items.filter((c) => keyOfCard(s, c) === 'fire-cloak').length;
    if (cloaks && t.alive) hitWizard(s, f, tid, 2 * cloaks, { magical: true, element: 'fire' });
  }
  // Extra Arms: the creatures in reach as well (Bestial Forces)
  for (const cid of (f.mods.creatureTargets ?? []) as string[]) {
    const fm = formMods(s, p);
    const dmg = (fm.punch ?? 1) * (hasStatus(s, p.id, 'strength') ? 2 : 1);
    CREATURE_RULES.hit?.(s, f, cid, dmg, { magical: false });
  }
}

// ---------------------------------------------------------------------------
// Action handling
// ---------------------------------------------------------------------------

function requireActiveMoveCast(s: GameState, pid: PlayerId) {
  if (s.pending.length) fail(m('error.waitingDecision'));
  if (s.stack.length) fail(m('error.resolvingSpells'));
  if (activePlayer(s).id !== pid) fail(m('error.notYourTurn'));
  if (s.turn.phase !== 'moveCast') fail(m('error.notMoveCast'));
}

function matchVariant(variants: Variant[], target: Target, params?: Record<string, any>): Variant {
  const key = variantKey({ target, params });
  const v = variants.find((x) => variantKey(x) === key);
  if (!v) fail(m('error.illegalTarget'));
  return v;
}

function removeFromHand(p: PlayerState, ids: string[]) {
  for (const c of ids) {
    const i = p.hand.indexOf(c);
    if (i < 0) fail(m('error.cardNotInHand'));
    p.hand.splice(i, 1);
  }
}

function markAttack(s: GameState, p: PlayerState) {
  s.turn.attacked = true;
  s.turn.attacks += 1;
  if (s.turn.stunned && !s.turn.stunChoice) s.turn.stunChoice = 'attack';
}

function doMove(s: GameState, p: PlayerState, dir: Dir) {
  if (s.turn.movement < 1) fail(m('error.noMovement'));
  if (s.turn.stunned && s.turn.attacked && !(hasStatus(s, p.id, 'extraAttack') && s.turn.attacks < 2)) fail(m('error.stunnedNoMove'));
  if (s.turn.flags.noMove) fail(m('error.noMoreMoves'));
  if (s.config.expansions && ROOTED.some((h) => h(s, p))) fail(m('error.noMoreMoves'));
  let d = dir;
  if (objectsAt(s, p.pos).some((o) => o.kind === 'dust-cloud') && form(s, p) !== 'mist-body') {
    d = randomDir(s);
    log(s, 'dust', m('log.dustStumble', { name: p.name, dir: d }), p.id);
    if (!checkStep(s, p, d).ok) {
      delete s.turn.flags.beguile;
      s.turn.movement -= 1;
      s.turn.moved = true;
      log(s, 'dust', m('log.dustBump', { name: p.name }), p.id);
      return;
    }
  } else if (!checkStep(s, p, d).ok) fail(m('error.cannotMove', { dir, reason: (checkStep(s, p, d).reason ?? '').replace(/ /g, '-') }));
  delete s.turn.flags.beguile;
  s.turn.movement -= 1;
  s.turn.moved = true;
  if (s.turn.stunned && !s.turn.stunChoice) s.turn.stunChoice = 'move';
  moveOne(s, p, d);
  if (s.config.expansions && p.alive) for (const h of AFTER_MOVE) h(s, p);
}

/** One relic or one treasure (Bestial Forces, BF-R17). */
export function carryBlocked(s: GameState, p: PlayerState, what: 'treasure' | 'relic'): boolean {
  return !!s.config.expansions && CARRY_BLOCKED.some((h) => h(s, p, what));
}

function canPickUpTreasure(s: GameState, p: PlayerState): boolean {
  if (p.treasure) return false;
  if (carryBlocked(s, p, 'treasure')) return false;
  if (noPickUp(s)) return false;
  if (s.turn.flags.noTreasure) return false;
  return true;
}

export function treasureGlued(s: GameState, tid: string): boolean {
  return s.effects.some((e) => implKey(e.defId) === 'glue' && e.target.kind === 'treasure' && e.target.treasureId === tid);
}
export function objectGlued(s: GameState, oid: string): boolean {
  return s.effects.some((e) => implKey(e.defId) === 'glue' && e.target.kind === 'object' && e.target.objectId === oid);
}

/** Pick up a treasure; returns true if the pickup ends the phase. */
export function takeTreasure(s: GameState, p: PlayerState, tid: string) {
  const t = s.treasures.find((x) => x.id === tid)!;
  t.carriedBy = p.id;
  t.pos = null;
  p.treasure = tid;
  log(s, 'pickup', m('log.pickUpTreasure', { name: p.name, own: t.ownerId === p.id ? 'yes' : 'no', owner: player(s, t.ownerId).name }), p.id);
}

/** Extra Arms: everything that could be picked up here for a single movement point. */
export function extraArmsLoot(s: GameState, p: PlayerState) {
  const items = objectsAt(s, p.pos).filter((o) => o.kind === 'item' && !objectGlued(s, o.id));
  const treasure = canPickUpTreasure(s, p) ? treasuresAt(s, p.pos).find((t) => !treasureGlued(s, t.id)) : undefined;
  return { items, treasure };
}

function doPickUp(s: GameState, p: PlayerState, a: Extract<Action, { type: 'pickUp' }>) {
  if (noPickUp(s)) fail(m('error.gravity'));
  if (a.all) {
    if (!effectsOn(s, p.id, 'extra-arms').length) fail(m('error.onlyExtraArms'));
    if (s.turn.movement < 1) fail(m('error.noMovement'));
    const { items, treasure } = extraArmsLoot(s, p);
    if (!items.length && !treasure) fail(m('error.nothingToPickUp'));
    s.turn.movement -= 1;
    for (const o of items) {
      s.objects = s.objects.filter((x) => x.id !== o.id);
      gainItem(s, p, o.cardId!, false);
    }
    log(s, 'pickup', m('log.extraArms', { name: p.name, n: items.length, treasure: treasure ? 'yes' : 'no' }), p.id);
    if (s.options?.heavyItems && items.length) s.turn.flags.endMoveCast = true;
    if (treasure) {
      takeTreasure(s, p, treasure.id);
      pushFrame(s, newFrame(s, { kind: 'pickup', casterId: p.id, target: { kind: 'treasure', treasureId: treasure.id } }));
    }
    requireHandLimit(s, p);
    return;
  }
  if (a.treasureId) {
    const t = treasuresAt(s, p.pos).find((x) => x.id === a.treasureId);
    if (!t) fail(m('error.noSuchTreasure'));
    if (!canPickUpTreasure(s, p)) fail(m('error.cannotPickUpTreasure'));
    if (treasureGlued(s, t.id)) fail(m('error.treasureGlued'));
    const fm = form(s, p);
    const extraArms = effectsOn(s, p.id, 'extra-arms').length > 0;
    const costs = fm === 'golem-form' || extraArms;
    if (costs) {
      if (s.turn.movement < 1) fail(m('error.noMovement'));
      s.turn.movement -= 1;
    }
    takeTreasure(s, p, t.id);
    if (!costs) s.turn.flags.endMoveCast = true;
    // counter window for Ward / Fool's Gold
    const f = newFrame(s, { kind: 'pickup', casterId: p.id, target: { kind: 'treasure', treasureId: t.id } });
    pushFrame(s, f);
    return;
  }
  if (!a.objectId) fail(m('error.nothingToPickUp'));
  const o = s.objects.find((x) => x.id === a.objectId);
  if (!o) fail(m('error.noSuchObject'));
  if (o.kind === 'tacks') {
    const elig: string[] = s.turn.flags.tacksEligible ?? [];
    if (!elig.includes(o.id) || s.turn.moved || s.turn.attacked || s.turn.flags.acted) fail(m('error.tacksWholePhase'));
    s.objects = s.objects.filter((x) => x.id !== o.id);
    gainItem(s, p, o.cardId!, false);
    log(s, 'pickup', m('log.gatherTacks', { name: p.name }), p.id);
    s.turn.flags.endMoveCast = true;
    requireHandLimit(s, p);
    return;
  }
  if (o.kind !== 'item' || !samePos(o.pos, p.pos)) fail(m('error.cannotPickThatUp'));
  if (objectGlued(s, o.id)) fail(m('error.objectGlued'));
  if (cardDef(s, o.cardId!).traits.includes('Relic') && carryBlocked(s, p, 'relic')) fail(m('error.cannotPickThatUp'));
  if (s.turn.movement < 1) fail(m('error.noMovement'));
  s.turn.movement -= 1;
  s.objects = s.objects.filter((x) => x.id !== o.id);
  log(s, 'pickup', m('log.pickUp', { name: p.name, card: card(s.cards[o.cardId!].defId) }), p.id);
  gainItem(s, p, o.cardId!, false);
  requireHandLimit(s, p);
  if (s.options?.heavyItems) s.turn.flags.endMoveCast = true;
}

export function applyAction(state: GameState, env: ActionEnvelope): GameState {
  const s: GameState = structuredClone(state);
  applyActionMut(s, env);
  return s;
}

const CREATURE_ACTIONS = new Set<Action['type']>(['activateCreature', 'creatureMove', 'creatureAttack', 'creatureTreasure', 'endActivation']);

/** A discard-to-limit decision asks for as many cards as the player has at most: a spell that takes cards from the hand
 * after it was queued (Prismatic Mist, a hex, a `discard` step) must not leave it asking for more than are left, which
 * nobody could answer (wiz-war-nhll.2). */
function clampDiscardPending(s: GameState) {
  for (const d of s.pending) if (d.kind === 'discardToLimit') d.count = Math.min(d.count, player(s, d.playerId).hand.length);
}

export function applyActionMut(s: GameState, env: ActionEnvelope) {
  applyActionInner(s, env);
  clampDiscardPending(s);
}

function applyActionInner(s: GameState, env: ActionEnvelope) {
  if (s.winner) fail(m('error.gameOver'));
  const p = player(s, env.playerId);
  const a = env.action;
  aliveBeforeAction.set(s, new Set(alivePlayers(s).map((x) => x.id)));
  if (a.type === 'concede') {
    if (!p.alive) fail(m('error.alreadyEliminated'));
    log(s, 'concede', m('log.concedes', { name: p.name }), p.id);
    killWizard(s, p.id, null);
    if (activePlayer(s).id === p.id) s.turn.flags.endTurn = true;
    advance(s);
    return;
  }
  if (!p.alive) fail(m('error.eliminated'));

  // Pending decisions take priority
  const pend = s.pending[0];
  if (pend) {
    if (pend.playerId !== p.id) fail(m('error.waitingOther'));
    if (pend.kind === 'respond') {
      if (a.type !== 'respond') fail(m('error.respondFirst'));
      handleRespond(s, p, pend.frameId, a);
    } else if (pend.kind === 'discardToLimit') {
      if (a.type !== 'discard') fail(m('error.discardToLimit'));
      if (a.cardIds.length !== pend.count) fail(m('error.discardExactly', { n: pend.count }));
      removeFromHand(p, a.cardIds);
      s.discard.push(...a.cardIds);
      log(s, 'discard', m('log.discards', { name: p.name, n: a.cardIds.length }), p.id);
      s.pending.shift();
      // if still over limit (items/maintained), shed maintained spells, then items
      while (handCount(s, p) > handLimit(s, p)) {
        if (p.hand.length) {
          s.pending.unshift({ kind: 'discardToLimit', playerId: p.id, count: Math.min(p.hand.length, handCount(s, p) - handLimit(s, p)) });
          break;
        }
        const m = maintainedBy(s, p.id)[0];
        if (m) endEffect(s, m.id, 'to make room');
        else if (p.items.length) dropItem(s, p, p.items[0]);
        else break;
      }
    } else if (pend.kind === 'choice') {
      if (a.type !== 'choose') fail(m('error.chooseFirst'));
      const pick = pend.pick ?? 1;
      const min = pend.min ?? pick;
      const ids = a.optionIds;
      if (ids.length < min || ids.length > pick) fail(m('error.chooseCount', { range: min === pick ? pick : `${min}-${pick}` }));
      if (new Set(ids).size !== ids.length) fail(m('error.duplicateChoices'));
      for (const id of ids) if (!pend.options.some((o) => o.id === id)) fail(m('error.invalidChoice'));
      s.pending.shift();
      const h = CHOICE_HANDLERS[pend.handler];
      if (!h) throw new Error(`No handler ${pend.handler}`);
      h(s, pend, ids);
    }
    advance(s);
    return;
  }

  if (CREATURE_ACTIONS.has(a.type)) {
    requireActiveMoveCast(s, p.id);
    if (!CREATURE_RULES.act) fail(m('error.illegalTarget'));
    CREATURE_RULES.act(s, p, a);
    advance(s);
    return;
  }
  // while a creature acts its wizard can't move and may only cast counters (BF-R5), or cast through it
  if (s.turn.activation && !(a.type === 'cast' && a.via)) fail(m('creature.error.acting'));

  switch (a.type) {
    case 'move':
      requireActiveMoveCast(s, p.id);
      doMove(s, p, a.dir);
      break;
    case 'boost': {
      requireActiveMoveCast(s, p.id);
      if (s.turn.boostUsed) fail(m('error.boostUsed'));
      if (!p.hand.includes(a.cardId)) fail(m('error.cardNotInHand'));
      const v = energyValueOf(s, p, a.cardId);
      if (v === null) fail(m('error.noEnergyValue'));
      if (!canBoostSpeedWith(s, p, a.cardId)) fail(m('error.noSpeedBoost'));
      removeFromHand(p, [a.cardId]);
      s.discard.push(a.cardId);
      s.turn.boostUsed = true;
      const n = committedEnergy(s, p, [a.cardId]);
      s.turn.movement += n;
      log(s, 'boost', m('log.boost', { name: p.name, n }), p.id);
      break;
    }
    case 'pickUp':
      requireActiveMoveCast(s, p.id);
      doPickUp(s, p, a);
      s.turn.flags.acted = true;
      break;
    case 'drop': {
      requireActiveMoveCast(s, p.id);
      if (a.treasure) {
        if (!p.treasure) fail(m('error.noTreasure'));
        dropTreasure(s, p);
      } else {
        if (!a.cardId || !p.items.includes(a.cardId)) fail(m('error.noSuchItem'));
        dropItem(s, p, a.cardId);
      }
      break;
    }
    case 'punch': {
      requireActiveMoveCast(s, p.id);
      if (!canAttackNow(s, p)) fail(m('error.cannotAttack'));
      if (a.target.kind === 'creature') {
        const cid = a.target.creatureId;
        if (!CREATURE_RULES.punchTargets?.(s, p).some((t) => t.kind === 'creature' && t.creatureId === cid)) fail(m('error.notInReach'));
        markAttack(s, p);
        pushFrame(s, newFrame(s, { kind: 'punch', casterId: p.id, target: a.target, isAttack: true }));
        s.turn.flags.acted = true;
        break;
      }
      if (a.target.kind !== 'wizard') fail(m('error.punchWizard'));
      const tid = a.target.playerId;
      if (!punchTargets(s, p).some((t) => t.id === tid)) fail(m('error.notInReach'));
      markAttack(s, p);
      const f = newFrame(s, { kind: 'punch', casterId: p.id, target: a.target, isAttack: true });
      if (effectsOn(s, p.id, 'extra-arms').length) {
        f.mods.targets = punchTargets(s, p).map((x) => x.id);
        if (s.creatures?.length) f.mods.creatureTargets = (CREATURE_RULES.punchTargets?.(s, p) ?? []).map((x) => (x as { creatureId: string }).creatureId);
      }
      pushFrame(s, f);
      s.turn.flags.acted = true;
      break;
    }
    case 'cast': {
      requireActiveMoveCast(s, p.id);
      if (!p.hand.includes(a.cardId)) fail(m('error.cardNotInHand'));
      const def = cardDef(s, a.cardId);
      if (def.type === 'item') {
        if (castRestricted(s, p, a.cardId, false)) fail(castRestricted(s, p, a.cardId, false)!);
        if (def.traits.includes('Relic') && carryBlocked(s, p, 'relic')) fail(m('error.cannotPickThatUp'));
        removeFromHand(p, [a.cardId]);
        log(s, 'item', m('log.readies', { name: p.name, card: card(def.id) }), p.id);
        gainItem(s, p, a.cardId, true);
        requireHandLimit(s, p);
        break;
      }
      const mods = a.modifiers ?? [];
      const info = modifierInfo(s, p, mods);
      const beguiled = s.config.expansions && !mods.length ? beguiledFrom(s, p.id) : null;
      const viaPos = a.via ? (CREATURE_RULES.castVia?.(s, p.id, a.via, a.cardId) ?? null) : null;
      const variants = castVariants(s, p.id, { cardId: a.cardId, energyCardIds: a.energyCardIds, modifiers: a.modifiers, only: a.target, via: a.via });
      const v = matchVariant(variants, a.target, a.params);
      // only a cast that goes through uses the Beguile up; a rejected one changes nothing (wiz-war-nhll.1)
      if (beguiled && !viaPos) delete s.turn.flags.beguile;
      const impl = implFor(def.id)!;
      const energyIds = a.energyCardIds ?? [];
      const energy = committedEnergy(s, p, energyIds);
      const f = newFrame(s, {
        kind: 'card',
        cardId: a.cardId,
        defId: def.id,
        casterId: p.id,
        target: v.target,
        params: v.params ?? {},
        energy,
        energyCardIds: energyIds,
        modifierCardIds: mods.map((m) => m.cardId),
        origin: viaPos ?? beguiled ?? (v.params?.castFrom as Pos | undefined) ?? info.origin,
        isSpell: true,
      });
      if (a.via) f.params = { ...f.params, via: a.via };
      f.mods.aroundCorner = info.around;
      f.isAttack = impl.isAttack ? impl.isAttack(f) : def.type === 'attack';
      if (impl.area) f.mods.area = true;
      removeFromHand(p, [a.cardId, ...energyIds, ...f.modifierCardIds]);
      if (viaPos) CREATURE_RULES.committedVia?.(s);
      else if (f.isAttack) markAttack(s, p);
      log(
        s,
        'cast',
        m('log.casts', {
          name: p.name,
          card: card(def.id),
          energy: energyIds.length ? m('log.castEnergy', { n: energy }) : '',
          target: v.target.kind !== 'none' && v.target.kind !== 'self' ? m('log.castAt', { target: targetLabel(s, v.target) }) : '',
        }),
        p.id,
        { cardId: a.cardId, defId: def.id, target: v.target, energy, ...(a.via ? { via: a.via } : {}) },
      );
      pushFrame(s, f);
      // choices made as the spell is cast are settled before the response window opens
      impl.onCast?.(s, f);
      s.turn.flags.acted = true;
      break;
    }
    case 'useItem': {
      requireActiveMoveCast(s, p.id);
      const variants = itemUseVariants(s, p.id, a.cardId, a.energyCardIds ?? [], a.target);
      const v = matchVariant(variants, a.target, a.params);
      const def = cardDef(s, a.cardId);
      const impl = implFor(def.id)!;
      const energyIds = a.energyCardIds ?? [];
      const f = newFrame(s, {
        kind: 'use',
        cardId: a.cardId,
        defId: def.id,
        casterId: p.id,
        target: v.target,
        params: v.params ?? {},
        energy: committedEnergy(s, p, energyIds),
        energyCardIds: energyIds,
      });
      f.isAttack = impl.useIsAttack ? impl.useIsAttack(f) : false;
      removeFromHand(p, energyIds);
      if (f.isAttack) markAttack(s, p);
      log(
        s,
        'use',
        m('log.uses', { name: p.name, card: card(def.id), target: v.target.kind !== 'none' && v.target.kind !== 'self' ? m('log.useOn', { target: targetLabel(s, v.target) }) : '' }),
        p.id,
        { defId: def.id, target: v.target },
      );
      pushFrame(s, f);
      s.turn.flags.acted = true;
      break;
    }
    case 'endEffect': {
      if (s.pending.length || s.stack.length) fail(m('error.resolvingSpells'));
      if (activePlayer(s).id !== p.id) fail(m('error.notYourTurn'));
      const e = s.effects.find((x) => x.id === a.effectId);
      if (!e || e.casterId !== p.id) fail(m('error.notYourSpell'));
      if (s.options?.permanentCreations && cardDef(s, e.cardId).traits.includes('Creation')) fail(m('error.permanentCreations'));
      endEffect(s, e.id, 'ended by caster');
      break;
    }
    case 'endMoveCast':
      requireActiveMoveCast(s, p.id);
      s.turn.flags.endMoveCast = true;
      break;
    case 'holdDoor': {
      requireActiveMoveCast(s, p.id);
      const e = s.board.edges[a.key];
      if (!e || !canHoldDoor(s, p, e)) fail(m('error.cannotHoldDoor'));
      if (a.hold) {
        e.heldBy = p.id;
        log(s, 'door', m('log.holdsDoor', { name: p.name }), p.id, { key: a.key, action: 'hold' });
      } else {
        if (e.heldBy !== p.id) fail(m('error.notHoldingDoor'));
        delete e.heldBy;
        log(s, 'door', m('log.releasesDoor', { name: p.name }), p.id, { key: a.key, action: 'release' });
      }
      break;
    }
    case 'discard': {
      if (activePlayer(s).id !== p.id || s.turn.phase !== 'discardDraw') fail(m('error.discardPhaseOnly'));
      if (s.turn.flags.discarded) fail(m('error.alreadyDiscarded'));
      removeFromHand(p, a.cardIds);
      s.discard.push(...a.cardIds);
      s.turn.flags.discarded = true;
      if (a.cardIds.length) log(s, 'discard', m('log.discards', { name: p.name, n: a.cardIds.length }), p.id);
      break;
    }
    case 'draw': {
      if (activePlayer(s).id !== p.id || s.turn.phase !== 'discardDraw') fail(m('error.drawPhaseOnly'));
      const max = maxDraw(s, p);
      if (a.count < 0 || a.count > max) fail(m('error.drawUpTo', { n: max }));
      drawCards(s, p, a.count);
      s.turn.drew = true;
      break;
    }
    case 'respond':
    case 'choose':
      fail(m('error.nothingToRespond'));
  }
  advance(s);
}

export function maxDraw(s: GameState, p: PlayerState): number {
  const extra = itemStat(s, p, 'draw');
  if (s.options?.refillHand) return Math.max(0, handLimit(s, p) - handCount(s, p));
  return Math.max(0, Math.min(2 + extra, handLimit(s, p) - handCount(s, p)));
}

export function drawCards(s: GameState, p: PlayerState, n: number) {
  for (let i = 0; i < n; i++) {
    if (s.groupDecks) {
      // Custom Spellbook: the player's group deck, refilled from that group's discards
      const g = p.group ?? 0;
      if (!s.groupDecks[g].length) {
        const mine = s.discard.filter((c) => (s.cards[c].group ?? 0) === g);
        if (!mine.length) break;
        s.discard = s.discard.filter((c) => (s.cards[c].group ?? 0) !== g);
        s.groupDecks[g] = shuffle(s, mine);
        log(s, 'shuffle', m('log.reshuffle'));
      }
      p.hand.push(s.groupDecks[g].pop()!);
    } else {
      if (!s.deck.length) {
        if (!s.discard.length) break;
        s.deck = shuffleDiscard(s);
        log(s, 'shuffle', m('log.reshuffle'));
      }
      p.hand.push(s.deck.pop()!);
    }
    for (const e of effectsOn(s, p.id, 'slow-death')) {
      void e;
      log(s, 'damage', m('log.slowDeath', { name: p.name }), p.id);
      damageWizard(s, p.id, 1, { magical: true, sourceId: null, isAttack: false });
      if (!p.alive) return;
    }
  }
  if (n) log(s, 'draw', m('log.draws', { name: p.name, n }), p.id);
}

function shuffleDiscard(s: GameState): string[] {
  const a = shuffle(s, s.discard);
  s.discard = [];
  return a;
}

function handleRespond(s: GameState, p: PlayerState, frameId: string, a: Extract<Action, { type: 'respond' }>) {
  const frame = s.stack.find((f) => f.id === frameId);
  s.pending.shift();
  if (!frame) return;
  if (!a.cardId) return; // pass
  const energyIds = a.energyCardIds ?? [];
  const opts = counterOptions(s, p.id, frame, energyIds);
  const opt = opts.find((o) => o.cardId === a.cardId);
  if (!opt) fail(m('error.cannotRespond'));
  const v = matchVariant(opt.variants, a.target ?? { kind: 'none' }, a.params);
  const def = cardDef(s, a.cardId);
  if (!opt.fromItem) validateEnergyCards(s, p, energyIds, [a.cardId], false);
  const f = newFrame(s, {
    kind: opt.fromItem ? 'use' : 'card',
    cardId: a.cardId,
    defId: def.id,
    casterId: p.id,
    target: v.target,
    params: { ...(v.params ?? {}), asCounter: true },
    energy: committedEnergy(s, p, energyIds),
    energyCardIds: energyIds,
    isSpell: !opt.fromItem,
    respondsTo: frame.id,
  });
  if (opt.fromItem) {
    // item counter uses: the item card is consumed by the impl
  } else removeFromHand(p, [a.cardId]);
  removeFromHand(p, energyIds);
  // the responder may respond again after this resolves
  frame.queue.unshift(p.id);
  log(s, 'counter', m('log.respondsWith', { name: p.name, card: card(def.id) }), p.id, { cardId: a.cardId, defId: def.id, target: v.target, against: frame.casterId });
  pushFrame(s, f);
}

// ---------------------------------------------------------------------------
// Choice handlers (resumable multi-step effects)
// ---------------------------------------------------------------------------

export type ChoiceHandler = (s: GameState, d: Extract<GameState['pending'][number], { kind: 'choice' }>, optionIds: string[]) => void;
export const CHOICE_HANDLERS: Record<string, ChoiceHandler> = {};

export function registerChoice(name: string, h: ChoiceHandler) {
  CHOICE_HANDLERS[name] = h;
}

export { targetPos, enterSquare, countItemsWithTrait, hasItem };
