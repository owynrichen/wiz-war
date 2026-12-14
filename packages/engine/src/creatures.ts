// Creatures (Bestial Forces; specs/014-bestial-forces/creatures-design.md, rulings BF-R4..R16 and R-A1..R-A20 in
// rulings.md). Summoned by a card with the Creature trait, a creature belongs to its controller; it is activated for 2
// of his movement points, moves with its own speed and makes one attack, and dies at 0 life, with its controller, or
// when its summon card leaves play. This module is expansion code: it plugs into the core through CREATURE_RULES.
import { DELTA, getEdge, isAdjacentSquare, onBoard, posKey, samePos, step } from './board.js';
import { castVariants, hitWizard, newFrame, pushFrame, RuleError } from './engine.js';
import { addHook, AFTER_DAMAGE, BLOCK_EFFECT_END, CREATURE_RULES, EXPANSION_STEP_RUNNERS, EXPANSION_STEP_SQUARES, SQUARES_MOVED } from './hooks.js';
import creatureMessages from '../../../data/locales/engine/en.creatures.json';
import { card, ENGINE_MESSAGES, m, type Msg, type Text } from './msg.js';
import type { CardImpl, CastCtx, Variant } from './registry.js';
import { rollDie } from './rng.js';
import { canSee, createEffect, damageWizard, doorUnlockedFor, effectKey, endEffect, killWizard, MOVE_BLOCKING_OBJECTS, objectsAt } from './rules.js';
import { hexAt } from './hexes.js';
import { FORM_MODS } from './modifiers.js';
import { cardDef, log, newId, player } from './state.js';
import { inRange, variantKey } from './targeting.js';
import type { Action, Creature, Dir, Frame, GameState, PlayerId, PlayerState, Pos, Range, Target } from './types.js';

const DIRS: Dir[] = ['N', 'E', 'S', 'W'];

/** The creatures' English messages load with this (expansion) code, not with the engine core. */
export const CREATURE_MESSAGES: Record<string, string> = Object.fromEntries(Object.entries(creatureMessages as Record<string, string>).filter(([k]) => !k.startsWith('_')));
Object.assign(ENGINE_MESSAGES, CREATURE_MESSAGES);
/** a creature's life never goes above this (BF-R12) */
export const CREATURE_MAX_LIFE = 12;

export interface CreatureAttack {
  /** message key of the attack's name, e.g. 'creature.attack.claw' */
  label: Msg;
  /** what it may target from the creature's square */
  targets(s: GameState, c: Creature): Target[];
  /** an attack (Mist Body, Shield and counters see it as one; default true) */
  isAttack?: boolean;
  resolve(s: GameState, f: Frame, c: Creature): void;
}

export interface CreatureDef {
  /** base speed; null: moves by its own rule (the Minotaur, BF-L7) */
  speed: number | null;
  life: number;
  attacks: CreatureAttack[];
  /** moves (but doesn't attack) through walls and doors (Totem Spirit) */
  throughWalls?: boolean;
  /** extra moves besides stepping (Minotaur: any square in its line of sight) */
  moveTargets?(s: GameState, c: Creature): Pos[];
  /** may cast creature attack spells through it (default true) */
  casts?: boolean;
}

/** Creature kinds, filled by the school modules (mythology.ts, …). */
export const CREATURES: Record<string, CreatureDef> = {};

export const creatures = (s: GameState): Creature[] => s.creatures ?? [];
export const creatureById = (s: GameState, id: string): Creature | undefined => s.creatures?.find((c) => c.id === id);
export const creaturesAt = (s: GameState, pos: Pos): Creature[] => creatures(s).filter((c) => samePos(c.pos, pos));
export const creatureName = (c: Pick<Creature, 'kind'>): Msg => m('creature.name', { kind: c.kind });

/** Creatures can't attack in the first round of the game (BF-R8, R-A10). */
export function firstRound(s: GameState): boolean {
  // a scripted start (tutorials) may begin past the first round: every wizard already had a turn
  return s.turn.number <= s.players.length && s.players.some((p) => (s.turnsTaken[p.id] ?? 0) < 2);
}

// ---------------------------------------------------------------------------
// Summoning (BF-R4)
// ---------------------------------------------------------------------------

/** Squares a creature may be summoned into: adjacent, in view, and with no creature (R-A9). */
export function summonSquares(s: GameState, origin: Pos): Pos[] {
  const out: Pos[] = [];
  for (const d of DIRS) {
    const to = { x: origin.x + DELTA[d].x, y: origin.y + DELTA[d].y };
    if (!onBoard(s.board, to) || !isAdjacentSquare(s.board, origin, to) || !canSee(s, origin, to)) continue;
    if (creaturesAt(s, to).length || objectsAt(s, to).some((o) => MOVE_BLOCKING_OBJECTS.has(o.kind))) continue;
    out.push(to);
  }
  return out;
}

/** Summon a creature at `pos` from a resolving frame: the summoner suffers a die roll less one, damage that can't be
 * prevented or reduced, and the creature's life is its printed life plus the roll (BF-R4). */
export function summonCreature(s: GameState, f: Frame, kind: string, pos: Pos): Creature | null {
  const def = CREATURES[kind];
  const p = player(s, f.casterId);
  const roll = rollDie(s, { roller: p.id, purpose: 'summon' });
  log(s, 'roll', m('creature.summonRoll', { name: p.name, n: roll }), p.id, { value: roll });
  let hurt = roll - 1;
  const floor = s.minLife?.[p.id];
  if (floor !== undefined) hurt = Math.max(0, Math.min(hurt, p.life - floor));
  if (hurt > 0) {
    p.life -= hurt;
    log(s, 'damage', m('creature.summonHurts', { name: p.name, n: hurt, life: Math.max(p.life, 0) }), p.id, { amount: hurt });
    if (p.life <= 0) killWizard(s, p.id, null);
  }
  // R-A11: a summoner killed by the roll summons nothing
  if (!p.alive) return null;
  const c: Creature = { id: newId(s, 'k'), kind, controller: p.id, summoner: p.id, pos: { ...pos }, life: Math.min(def.life + roll, CREATURE_MAX_LIFE), stun: 0, effectId: '' };
  const e = createEffect(s, f, { target: { kind: 'creature', creatureId: c.id }, tokens: null });
  c.effectId = e.id;
  (s.creatures ??= []).push(c);
  log(s, 'summon', m('creature.summoned', { name: p.name, creature: creatureName(c), life: c.life }), p.id, { creatureId: c.id, kind, pos: { ...pos } });
  return c;
}

/** The card behaviour of a summon spell: target an adjacent square, summon there. */
export function summonImpl(kind: string, extra: Partial<CardImpl> = {}): CardImpl {
  return {
    variants: (ctx: CastCtx) =>
      summonSquares(ctx.s, ctx.origin).map((pos) => ({ target: { kind: 'square', pos }, label: m('creature.summonAt', { creature: creatureName({ kind }), pos: posKey(pos) }) }) as Variant),
    resolve: (s, f) => {
      if (f.target.kind !== 'square') return;
      if (!summonSquares(s, f.origin).some((q) => samePos(q, (f.target as { pos: Pos }).pos))) {
        log(s, 'fizzle', m('creature.noRoom'), f.casterId);
        return;
      }
      summonCreature(s, f, kind, f.target.pos);
    },
    // the summon card leaving play kills its creature (BF-R13)
    onEnd: (s, effectId) => {
      const c = creatures(s).find((x) => x.effectId === effectId);
      if (c) killCreature(s, c, null);
    },
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// Damage and death (BF-R12, BF-R13)
// ---------------------------------------------------------------------------

/** Hooks for school rules (evasion, damage reduction, Phoenix Flames). */
export const CREATURE_HOOKS = {
  /** may the creature evade this attack? return true to evade */
  evade: [] as ((s: GameState, f: Frame, c: Creature) => boolean)[],
  /** change the damage a creature is about to take */
  damage: [] as ((s: GameState, c: Creature, amount: number, info: { magical: boolean; element?: string }) => number)[],
  /** a creature at 0 life: return true when something saved it */
  dying: [] as ((s: GameState, c: Creature, killerId: PlayerId | null) => boolean)[],
};

/** Damage a creature. Returns the damage dealt. */
export function damageCreature(s: GameState, c: Creature, amount: number, info: { magical: boolean; element?: string; sourceId: PlayerId | null }): number {
  if (!creatureById(s, c.id) || amount <= 0) return 0;
  let dmg = amount;
  for (const h of CREATURE_HOOKS.damage) dmg = h(s, c, dmg, info);
  if (dmg <= 0) {
    log(s, 'creatureDamage', m('creature.shrugsOff', { creature: creatureName(c) }), c.controller, { creatureId: c.id });
    return 0;
  }
  c.life -= dmg;
  for (const h of AFTER_DAMAGE) h(s, null, dmg, info);
  log(s, 'creatureDamage', m('creature.suffers', { creature: creatureName(c), n: dmg, life: Math.max(c.life, 0) }), c.controller, { creatureId: c.id, amount: dmg });
  if (c.life <= 0 && !CREATURE_HOOKS.dying.some((h) => h(s, c, info.sourceId))) killCreature(s, c, info.sourceId);
  return dmg;
}

export function healCreature(s: GameState, c: Creature, amount: number) {
  c.life = Math.min(CREATURE_MAX_LIFE, c.life + amount);
}

/** Remove a dead creature: its summon card and the spells on it are discarded, a carried treasure drops (BF-R13). */
export function killCreature(s: GameState, c: Creature, killerId: PlayerId | null) {
  if (!creatureById(s, c.id)) return;
  s.creatures = creatures(s).filter((x) => x.id !== c.id);
  if (s.turn.activation?.creatureId === c.id) delete s.turn.activation;
  log(s, 'creatureDeath', m('creature.dies', { creature: creatureName(c), name: player(s, c.controller).name }), c.controller, { creatureId: c.id, kind: c.kind, killerId });
  if (c.carrying) {
    const t = s.treasures.find((x) => x.id === c.carrying);
    if (t) {
      t.carriedBy = null;
      t.pos = { ...c.pos };
    }
  }
  for (const e of [...s.effects]) if (e.target.kind === 'creature' && e.target.creatureId === c.id) endEffect(s, e.id, e.id === c.effectId ? 'destroyed' : 'target died');
}

/** A frame hits a creature: evasion, then damage. */
export function hitCreature(s: GameState, f: Frame, creatureId: string, amount: number, opts: { magical?: boolean; element?: string; unevadable?: boolean } = {}): number {
  const c = creatureById(s, creatureId);
  if (!c) return 0;
  if (f.isAttack && !opts.unevadable) {
    f.mods.evadeCreature ??= {};
    if (!(c.id in f.mods.evadeCreature)) f.mods.evadeCreature[c.id] = CREATURE_HOOKS.evade.some((h) => h(s, f, c));
    if (f.mods.evadeCreature[c.id]) {
      log(s, 'creatureEvade', m('creature.evades', { creature: creatureName(c) }), c.controller, { creatureId: c.id });
      return 0;
    }
  }
  return damageCreature(s, c, amount, { magical: opts.magical ?? true, element: opts.element, sourceId: f.casterId });
}

// ---------------------------------------------------------------------------
// Movement (BF-R9, BF-R11)
// ---------------------------------------------------------------------------

/** Where a creature would go one step in `dir`, or null if it can't. */
export function creatureStep(s: GameState, c: Creature, dir: Dir): Pos | null {
  const st = step(s.board, c.pos, dir);
  if (!st) return null;
  const def = CREATURES[c.kind];
  for (const k of st.edges) {
    const e = getEdge(s.board, k);
    if (!e || e.kind === 'open') continue;
    if (e.outer) return null;
    if (def?.throughWalls) continue;
    if (e.kind === 'wall') return null;
    if (e.kind === 'door' && !e.sealed && creatureForm(s, c) === 'slime-form') continue;
    // its controller's doors only; it can't hold doors open
    if (e.kind === 'door' && !(doorUnlockedFor(s, e, c.controller) && !e.sealed)) return null;
  }
  if (objectsAt(s, st.to).some((o) => MOVE_BLOCKING_OBJECTS.has(o.kind))) return null;
  if (creaturesAt(s, st.to).some((x) => x.id !== c.id)) return null;
  // a Big Man (a wizard in Big Man Form) fills his square
  if (s.players.some((w) => w.alive && samePos(w.pos, st.to) && s.effects.some((e) => e.id === w.transformation && effectKey(e) === 'big-man-form'))) return null;
  if (s.effects.some((e) => e.target.kind === 'creature' && e.target.creatureId === c.id && e.data?.rooted)) return null;
  return st.to;
}

// ---------------------------------------------------------------------------
// Targets
// ---------------------------------------------------------------------------

/** Creatures a spell may target from the cast context. */
function creatureTargets(ctx: CastCtx, range: Range, opts: { attack?: boolean; own?: boolean } = {}): Target[] {
  return creatures(ctx.s)
    .filter((c) => opts.own === undefined || (c.controller === ctx.casterId) === opts.own)
    .filter((c) => inRange(ctx, c.pos, range))
    .map((c) => ({ kind: 'creature', creatureId: c.id }) as Target);
}

/** Creatures a wizard may punch: adjacent and in view (BF-R14). */
function creaturePunchTargets(s: GameState, p: PlayerState): Target[] {
  return creatures(s)
    .filter((c) => c.controller !== p.id && isAdjacentSquare(s.board, p.pos, c.pos) && canSee(s, p.pos, c.pos))
    .map((c) => ({ kind: 'creature', creatureId: c.id }) as Target);
}

/** Wizards and creatures adjacent to a creature, in view (most printed attacks). */
export function adjacentFoes(s: GameState, c: Creature): Target[] {
  const near = (q: Pos) => isAdjacentSquare(s.board, c.pos, q) && canSee(s, c.pos, q);
  return [
    ...s.players.filter((p) => p.alive && near(p.pos)).map((p) => ({ kind: 'wizard', playerId: p.id }) as Target),
    ...creatures(s)
      .filter((x) => x.id !== c.id && near(x.pos))
      .map((x) => ({ kind: 'creature', creatureId: x.id }) as Target),
  ];
}

// ---------------------------------------------------------------------------
// Activation (BF-R5, BF-R6, BF-R16)
// ---------------------------------------------------------------------------

function fail(text: Text): never {
  throw new RuleError(text);
}

function own(s: GameState, p: PlayerState, id: string): Creature {
  const c = creatureById(s, id);
  if (!c) fail(m('creature.error.none'));
  if (c.controller !== p.id) fail(m('creature.error.notYours'));
  return c;
}

function acting(s: GameState, p: PlayerState, id: string): Creature {
  const c = own(s, p, id);
  if (s.turn.activation?.creatureId !== c.id) fail(m('creature.error.notActive'));
  return c;
}

export function canActivate(s: GameState, c: Creature): boolean {
  return !s.turn.activation && !c.turn?.activated && s.turn.movement >= 2;
}

function canMove(s: GameState, c: Creature): boolean {
  const a = s.turn.activation!;
  return !(c.turn?.stunLimited && a.attacks > 0);
}

export function canCreatureAttack(s: GameState, c: Creature): boolean {
  const a = s.turn.activation;
  if (!a || a.creatureId !== c.id || firstRound(s)) return false;
  if (a.attacks >= (creatureEffect(s, c, 'adrenaline') ? 2 : 1)) return false;
  return !(c.turn?.stunLimited && a.moved);
}

export function attackTargets(s: GameState, c: Creature, i: number): Target[] {
  const atk = attacksOf(s, c)[i];
  return atk ? atk.targets(s, c) : [];
}

function act(s: GameState, p: PlayerState, a: Action) {
  switch (a.type) {
    case 'activateCreature': {
      const c = own(s, p, a.creatureId);
      if (s.turn.activation) fail(m('creature.error.busy'));
      if (c.turn?.activated) fail(m('creature.error.activated'));
      if (s.turn.movement < 2) fail(m('creature.error.noMovement'));
      s.turn.movement -= 2;
      c.turn = { ...c.turn, activated: true };
      s.turn.activation = { creatureId: c.id, movement: creatureSpeed(s, c) * (c.turn.dash ? 2 : 1), attacks: 0, moved: false };
      log(s, 'activate', m('creature.activates', { name: p.name, creature: creatureName(c) }), p.id, { creatureId: c.id });
      return;
    }
    case 'creatureMove': {
      const c = acting(s, p, a.creatureId);
      const act = s.turn.activation!;
      if (!canMove(s, c)) fail(m('creature.error.stunned'));
      const from = { ...c.pos };
      if (a.to) {
        const def = CREATURES[c.kind];
        if (act.moved || !def?.moveTargets?.(s, c).some((q) => samePos(q, a.to!))) fail(m('creature.error.cannotMove'));
        c.pos = { ...a.to };
        act.moved = true;
      } else {
        if (!a.dir || act.movement < 1) fail(m('creature.error.noMovement'));
        let dir = a.dir;
        // leaving a Dust Cloud: it stumbles a random way, and a blocked way costs the step
        if (objectsAt(s, c.pos).some((o) => o.kind === 'dust-cloud') && creatureForm(s, c) !== 'slime-form') {
          if (!creatureStep(s, c, a.dir)) fail(m('creature.error.cannotMove'));
          dir = DIRS[rollDie(s, { roller: c.controller, purpose: 'dust-cloud' }) - 1];
          if (!creatureStep(s, c, dir)) {
            act.movement -= 1;
            act.moved = true;
            log(s, 'creatureMove', m('creature.stumbles', { creature: creatureName(c) }), p.id, { creatureId: c.id });
            return;
          }
        }
        const to = creatureStep(s, c, dir);
        if (!to) fail(m('creature.error.cannotMove'));
        act.movement -= 1;
        act.moved = true;
        const st = step(s.board, c.pos, dir);
        c.pos = to;
        log(s, 'creatureMove', m('creature.moves', { creature: creatureName(c) }), p.id, { creatureId: c.id, from, to: { ...c.pos } });
        crossFire(s, c, st?.edges ?? []);
        if (creatureById(s, c.id)) creatureEnter(s, c);
        return;
      }
      log(s, 'creatureMove', m('creature.moves', { creature: creatureName(c) }), p.id, { creatureId: c.id, from, to: { ...c.pos } });
      creatureEnter(s, c);
      return;
    }
    case 'creatureAttack': {
      const c = acting(s, p, a.creatureId);
      if (!canCreatureAttack(s, c)) fail(m('creature.error.cannotAttack'));
      const atk = attacksOf(s, c)[a.attack];
      if (!atk) fail(m('creature.error.cannotAttack'));
      const key = variantKey({ target: a.target });
      if (!atk.targets(s, c).some((t) => variantKey({ target: t }) === key)) fail(m('error.illegalTarget'));
      s.turn.activation!.attacks += 1;
      const f = newFrame(s, {
        kind: 'creature',
        casterId: p.id,
        target: a.target,
        origin: { ...c.pos },
        params: { creatureId: c.id, attack: a.attack },
        isAttack: atk.isAttack ?? true,
      });
      log(s, 'creatureAttack', m('creature.attacks', { creature: creatureName(c), attack: atk.label }), p.id, { creatureId: c.id, attack: a.attack, target: a.target });
      pushFrame(s, f);
      return;
    }
    case 'creatureTreasure': {
      const c = acting(s, p, a.creatureId);
      const hook = TREASURE_OPS[c.kind];
      if (!hook) fail(m('creature.error.cannotCarry'));
      hook(s, c, a.op);
      return;
    }
    case 'endActivation': {
      if (!s.turn.activation) fail(m('creature.error.notActive'));
      const c = creatureById(s, s.turn.activation.creatureId);
      delete s.turn.activation;
      if (c) log(s, 'activationEnds', m('creature.activationEnds', { creature: creatureName(c) }), p.id, { creatureId: c.id });
      return;
    }
  }
}

/** Treasure handling for creatures that may carry one (the Boggart). */
export const TREASURE_OPS: Record<string, (s: GameState, c: Creature, op: 'pickUp' | 'drop') => void> = {};
/** Which treasure ops a creature may do now. */
export const TREASURE_LEGAL: Record<string, (s: GameState, c: Creature) => ('pickUp' | 'drop')[]> = {};

/** Resolve a creature's printed attack frame. */
function resolveCreatureFrame(s: GameState, f: Frame) {
  const c = creatureById(s, f.params.creatureId);
  if (!c) {
    log(s, 'fizzle', m('creature.attackFizzles'), f.casterId);
    return;
  }
  attacksOf(s, c)[f.params.attack]?.resolve(s, f, c);
}

// ---------------------------------------------------------------------------
// Legal actions
// ---------------------------------------------------------------------------

type Legal = { action: Action; label: Text; kind: string; cardId?: string };

/** Card ids in hand castable through the acting creature: creature attack spells (BF-R6). */
function viaCards(s: GameState, p: PlayerState, c: Creature): string[] {
  if (s.turn.activation?.free) return p.hand.filter((id) => ['attack', 'neutral'].includes(cardDef(s, id).type));
  if (CREATURES[c.kind]?.casts === false || !canCreatureAttack(s, c)) return [];
  return p.hand.filter((id) => cardDef(s, id).types.includes('creatureAttack' as never));
}

function legal(s: GameState, pid: PlayerId): Legal[] {
  const p = player(s, pid);
  const out: Legal[] = [];
  const a = s.turn.activation;
  if (!a) {
    for (const c of creatures(s))
      if (c.controller === pid && canActivate(s, c))
        out.push({ action: { type: 'activateCreature', creatureId: c.id }, label: m('creature.action.activate', { creature: creatureName(c) }), kind: 'creature' });
    return out;
  }
  const c = creatureById(s, a.creatureId);
  if (!c) return [{ action: { type: 'endActivation' }, label: m('creature.action.end'), kind: 'endActivation' }];
  if (canMove(s, c)) {
    if (a.movement >= 1)
      for (const d of DIRS)
        if (creatureStep(s, c, d))
          out.push({ action: { type: 'creatureMove', creatureId: c.id, dir: d }, label: m('creature.action.move', { creature: creatureName(c), dir: d }), kind: 'creatureMove' });
    if (!a.moved)
      for (const to of CREATURES[c.kind]?.moveTargets?.(s, c) ?? [])
        out.push({ action: { type: 'creatureMove', creatureId: c.id, to }, label: m('creature.action.moveTo', { creature: creatureName(c), pos: posKey(to) }), kind: 'creatureMove' });
  }
  if (canCreatureAttack(s, c) || a.free) {
    if (canCreatureAttack(s, c))
      attacksOf(s, c).forEach((atk, i) => {
        for (const t of atk.targets(s, c))
          out.push({
            action: { type: 'creatureAttack', creatureId: c.id, attack: i, target: t },
            label: m('creature.action.attack', { creature: creatureName(c), attack: atk.label, target: targetText(s, t) }),
            kind: 'creatureAttack',
          });
      });
    for (const id of viaCards(s, p, c))
      for (const v of castVariants(s, pid, { cardId: id, via: c.id }))
        out.push({
          action: { type: 'cast', cardId: id, target: v.target, params: v.params, energyCardIds: [], via: c.id },
          label: m('creature.action.cast', { creature: creatureName(c), card: card(cardDef(s, id).id), target: v.label }),
          kind: 'creatureCast',
          cardId: id,
        });
  }
  for (const op of TREASURE_LEGAL[c.kind]?.(s, c) ?? [])
    out.push({ action: { type: 'creatureTreasure', creatureId: c.id, op }, label: m('creature.action.treasure', { creature: creatureName(c), op }), kind: 'creatureTreasure' });
  out.push({ action: { type: 'endActivation' }, label: m('creature.action.end'), kind: 'endActivation' });
  return out;
}

function targetText(s: GameState, t: Target): Text {
  if (t.kind === 'wizard') return player(s, t.playerId).name;
  if (t.kind === 'creature') {
    const c = creatureById(s, t.creatureId);
    return c ? creatureName(c) : '';
  }
  if (t.kind === 'object') return m('object', { kind: s.objects.find((o) => o.id === t.objectId)?.kind ?? '' });
  if (t.kind === 'edge') return m('target.edge', { kind: s.board.edges[t.key]?.kind ?? 'open' });
  return '';
}

// ---------------------------------------------------------------------------
// Turn start (BF-R16)
// ---------------------------------------------------------------------------

function startTurn(s: GameState, p: PlayerState) {
  for (const c of creatures(s)) {
    if (c.controller !== p.id) continue;
    c.turn = {};
    if (c.stun > 0) {
      c.stun -= 1;
      c.turn.stunLimited = true;
      log(s, 'creatureStun', m('creature.stunned', { creature: creatureName(c) }), p.id, { creatureId: c.id });
    }
  }
}

/** A cast through a creature: allowed during its activation for creature attack spells; returns its square. */
function castVia(s: GameState, pid: PlayerId, creatureId: string, cardId: string): Pos | null {
  const c = creatureById(s, creatureId);
  if (!c || c.controller !== pid || s.turn.activation?.creatureId !== c.id) return null;
  if (s.turn.activation.free) return c.pos;
  if (!canCreatureAttack(s, c)) return null;
  const allowed = cardDef(s, cardId).types.includes('creatureAttack' as never) || !!VIA_EXTRA.some((h) => h(s, c, cardId));
  return allowed && CREATURES[c.kind]?.casts !== false ? c.pos : null;
}
/** A wizard entered a square (the Minotaur's charge). */
export const ENTERED: ((s: GameState, p: PlayerState) => void)[] = [];
/** Other casts a creature allows. */
export const VIA_EXTRA: ((s: GameState, c: Creature, cardId: string) => boolean)[] = [];

// Creatures move with their squares when a sector moves (wiz-war-g57v); their facing is drawn, not kept.
addHook(SQUARES_MOVED, 'creatures', (s, mv) => {
  for (const c of s.creatures ?? []) if (mv.moves(c.pos)) c.pos = mv.to(c.pos);
});

Object.assign(CREATURE_RULES, {
  place: (s: GameState, id: string, pos: Pos) => {
    const c = creatureById(s, id);
    if (!c) return;
    c.pos = { ...pos };
    creatureEnter(s, c);
  },
  push: (s: GameState, id: string, dir: Dir, opts: { noDoors?: boolean }) => {
    const c = creatureById(s, id);
    return !!c && forceCreatureStep(s, c, dir, opts);
  },
  act,
  legal,
  startTurn,
  targets: creatureTargets,
  hit: hitCreature,
  punchTargets: creaturePunchTargets,
  castVia,
  resolve: resolveCreatureFrame,
  committedVia: (s: GameState) => {
    const a = s.turn.activation;
    if (!a) return;
    if (a.free) delete a.free;
    else a.attacks += 1;
  },
  entered: (s: GameState, p: PlayerState) => {
    for (const h of ENTERED) h(s, p);
  },
  label: (s: GameState, id: string) => {
    const c = creatureById(s, id);
    return c ? creatureName(c) : m('creature.gone');
  },
  pos: (s: GameState, id: string) => creatureById(s, id)?.pos ?? null,
  damage: (s: GameState, id: string, amount: number, info: { magical: boolean; element?: string; sourceId: PlayerId | null }) => {
    const c = creatureById(s, id);
    return c ? damageCreature(s, c, amount, info) : 0;
  },
  squareFree: (s: GameState, pos: Pos) => !creaturesAt(s, pos).length,
  bigAt: (s: GameState, pos: Pos) => creaturesAt(s, pos).some((c) => creatureForm(s, c) === 'big-man-form'),
  planOptions: (s: GameState) => {
    const a = s.turn.activation;
    const c = a && creatureById(s, a.creatureId);
    if (!a || !c) return { moves: [], attacks: [] };
    const moves: { action: Action; to: Pos }[] = [];
    if (canMove(s, c)) {
      if (a.movement >= 1)
        for (const d of DIRS) {
          const to = creatureStep(s, c, d);
          if (to) moves.push({ action: { type: 'creatureMove', creatureId: c.id, dir: d }, to });
        }
      if (!a.moved) for (const to of CREATURES[c.kind]?.moveTargets?.(s, c) ?? []) moves.push({ action: { type: 'creatureMove', creatureId: c.id, to }, to });
    }
    const attacks: Action[] = [];
    if (canCreatureAttack(s, c)) attacksOf(s, c).forEach((atk, i) => atk.targets(s, c).forEach((t) => attacks.push({ type: 'creatureAttack', creatureId: c.id, attack: i, target: t })));
    return { moves, attacks };
  },
  strong: (s: GameState, f: Frame) => {
    const c = creatureById(s, (f.params.creatureId ?? f.params.via) as string);
    return !!c && !!creatureEffect(s, c, 'strength');
  },
});

// ---------------------------------------------------------------------------
// Base and Malefic Curses cards on creatures (wiz-war-pjh.1.19)
// ---------------------------------------------------------------------------

/** A spell on a creature by its effect key (Adrenaline, Strength, a Mutation form, Acid Bath …). */
export function creatureEffect(s: GameState, c: Creature, key: string) {
  return s.effects.find((e) => e.target.kind === 'creature' && e.target.creatureId === c.id && effectKey(e) === key);
}

/** The Mutation form a creature wears (BF-R15), or null. */
export function creatureForm(s: GameState, c: Creature): string | null {
  const e = s.effects.find((x) => x.target.kind === 'creature' && x.target.creatureId === c.id && x.data?.creatureForm);
  return e ? (e.data.creatureForm as string) : null;
}

/** Its base speed: the form's (it overrides the printed one), else the printed one. */
export function creatureSpeed(s: GameState, c: Creature): number {
  const f = creatureForm(s, c);
  const sp = f ? (FORM_MODS[f]?.speed ?? (f === 'big-man-form' || f === 'slime-form' ? 3 : undefined)) : undefined;
  return sp ?? CREATURES[c.kind]?.speed ?? 0;
}

/** Something happens to a creature entering a square: bushes, tacks, traps, hexes, Boneyard, Bone Armor (R-A7). */
export function creatureEnter(s: GameState, c: Creature) {
  const here = c.pos;
  const alive = () => !!creatureById(s, c.id);
  const hurt = (n: number, magical: boolean, element?: string) => damageCreature(s, c, n, { magical, element, sourceId: null });
  const slime = creatureForm(s, c) === 'slime-form';
  for (const o of [...objectsAt(s, here)]) {
    if (!alive()) return;
    if (slime && o.kind !== 'stone-block') continue;
    if (o.kind === 'rosebush' || o.kind === 'tacks') hurt(3, false);
    else if (o.kind === 'thornbush') {
      hurt(1, false);
      if (alive()) {
        c.stun += 1;
        if (s.turn.activation?.creatureId === c.id) delete s.turn.activation;
      }
    } else if (o.kind === 'trap' && o.ownerId !== c.controller) {
      if (o.data?.real) {
        log(s, 'trap', m('creature.trap', { creature: creatureName(c) }), c.controller, { objectId: o.id, real: true });
        endEffect(s, o.effectId!, 'spent');
        hurt(4, true);
      } else {
        log(s, 'trap', m('creature.blankTrap', { creature: creatureName(c) }), c.controller, { objectId: o.id, real: false });
        s.objects = s.objects.filter((x) => x.id !== o.id);
      }
    } else if (o.kind === 'boneyard') hurt(rollDie(s, { roller: c.controller, purpose: 'boneyard' }), false);
  }
  if (!alive()) return;
  // a slime oozing in: 1 physical to every wizard and creature there, not an attack
  if (slime) {
    for (const w of s.players) if (w.alive && samePos(w.pos, here)) damageWizard(s, w.id, 1, { magical: false, sourceId: c.controller, isAttack: false });
    for (const x of creaturesAt(s, here)) if (x.id !== c.id) damageCreature(s, x, 1, { magical: false, sourceId: c.controller });
  }
  // a wizard in Bone Armor in the square
  for (const w of s.players) if (w.alive && samePos(w.pos, here) && s.effects.some((e) => effectKey(e) === 'bone-armor' && e.target.kind === 'wizard' && e.target.playerId === w.id)) hurt(1, false);
  const hex = s.config.expansions ? hexAt(s, here) : undefined;
  if (hex && alive()) {
    const kind = hex.data.hex as string;
    log(s, 'hex', m('creature.hex', { creature: creatureName(c), hex: card(hex.defId) }), c.controller, { hex: kind, pos: { ...here }, creatureId: c.id });
    if (kind === 'hex-of-pain') hurt(1 + rollDie(s, { roller: null, purpose: 'hex-of-pain' }), true);
    else if (kind === 'hex-of-lethargy') c.stun += 1;
    else if (kind === 'hex-of-teleportation') teleportCreature(s, c, DIRS[rollDie(s, { roller: null, purpose: 'random-direction' }) - 1], 3);
  }
}

/** Teleport a creature `n` squares (the Malefic Curses teleport rule: walls ignored, wraps, Stone Blocks bump on). */
export function teleportCreature(s: GameState, c: Creature, dir: Dir, n: number) {
  let at = { ...c.pos };
  let d = dir;
  for (let i = 0; i < n; i++) {
    const st = step(s.board, at, d);
    if (!st) break;
    at = st.to;
    d = st.dir;
  }
  for (let g = 0; g < 40 && (objectsAt(s, at).some((o) => o.kind === 'stone-block') || creaturesAt(s, at).some((x) => x.id !== c.id)); g++) {
    const st = step(s.board, at, d);
    if (!st) return;
    at = st.to;
    d = st.dir;
  }
  c.pos = at;
  log(s, 'creatureMove', m('creature.moves', { creature: creatureName(c) }), c.controller, { creatureId: c.id, to: { ...at }, teleport: true });
}

/** Move a creature one step by force (Mental Force, knockback): it pays Wall of Fire and its new square. */
export function forceCreatureStep(s: GameState, c: Creature, dir: Dir, opts: { noDoors?: boolean } = {}): boolean {
  const st = step(s.board, c.pos, dir);
  if (!st) return false;
  for (const k of st.edges) {
    const e = getEdge(s.board, k);
    if (e && e.kind !== 'open' && (opts.noDoors || e.kind === 'wall' || !doorUnlockedFor(s, e, c.controller))) return false;
  }
  if (objectsAt(s, st.to).some((o) => MOVE_BLOCKING_OBJECTS.has(o.kind)) || creaturesAt(s, st.to).length) return false;
  c.pos = st.to;
  crossFire(s, c, st.edges);
  if (creatureById(s, c.id)) creatureEnter(s, c);
  return true;
}

/** Wall of Fire on the edges a creature crossed: 4 magical fire damage. */
function crossFire(s: GameState, c: Creature, edges: string[]) {
  for (const k of edges) if (getEdge(s.board, k)?.overlay === 'fire' && creatureById(s, c.id)) damageCreature(s, c, 4, { magical: true, element: 'fire', sourceId: null });
}

/** Squares a creature could be pushed to within n steps, with the steps (Mental Force). */
export function creatureReach(s: GameState, c: Creature, n: number): Map<string, Dir[]> {
  const out = new Map<string, Dir[]>([[posKey(c.pos), []]]);
  let frontier = [c.pos];
  const saved = c.pos;
  for (let i = 0; i < n; i++) {
    const next: Pos[] = [];
    for (const p of frontier) {
      c.pos = p;
      for (const d of DIRS) {
        const to = creatureStep(s, c, d);
        if (!to || out.has(posKey(to))) continue;
        out.set(posKey(to), [...out.get(posKey(p))!, d]);
        next.push(to);
      }
    }
    frontier = next;
  }
  c.pos = saved;
  return out;
}

/** A creature drops what it carries (Terrify, Gravity, Mad Dash): the Boggart's treasure. */
export function creatureDrops(s: GameState, c: Creature) {
  if (c.carrying) TREASURE_OPS[c.kind]?.(s, c, 'drop');
}

/** Its attacks: the printed ones, then a punch while a Big Man, Werewolf or Golem form is on it (BF-R15). */
export function attacksOf(s: GameState, c: Creature): CreatureAttack[] {
  const printed = CREATURES[c.kind]?.attacks ?? [];
  const f = creatureForm(s, c);
  if (f !== 'big-man-form' && f !== 'werewolf-form' && f !== 'golem-form') return printed;
  return [...printed, PUNCH_ATTACK];
}

const PUNCH_ATTACK: CreatureAttack = {
  label: m('creature.attack.punch'),
  targets: adjacentFoes,
  resolve: (s, f, c) => {
    const fm = FORM_MODS[creatureForm(s, c) ?? ''] ?? {};
    const n = fm.punchDie ? rollDie(s, { roller: c.controller, purpose: 'punch-werewolf' }) : (fm.punch ?? 1);
    if (f.target.kind === 'wizard') hitWizard(s, f, f.target.playerId, n * (creatureEffect(s, c, 'strength') ? 2 : 1), { magical: false });
    else if (f.target.kind === 'creature') hitCreature(s, f, f.target.creatureId, n * (creatureEffect(s, c, 'strength') ? 2 : 1), { magical: false });
  },
};

// Gnome Form: evades attacks on 1-2; Golem Form: 2 less damage
CREATURE_HOOKS.evade.push((s, f, c) => {
  if (creatureForm(s, c) !== 'gnome-form') return false;
  return rollDie(s, { roller: c.controller, purpose: 'evade-gnome' }) <= 2;
});
CREATURE_HOOKS.damage.push((s, c, n) => (creatureForm(s, c) === 'golem-form' ? n - 2 : n));

// a player-made card's summon step (custom/blocks.ts interpreter 6, wiz-war-hyq5): the same summoning as the cards
EXPANSION_STEP_SQUARES.summon = summonSquares;
EXPANSION_STEP_RUNNERS.summon = (s, f, st) => {
  if (f.target.kind !== 'square' || !CREATURES[st.creature as string]) return;
  const pos = f.target.pos;
  if (!summonSquares(s, f.origin).some((q) => samePos(q, pos))) return void log(s, 'fizzle', m('creature.noRoom'), f.casterId);
  summonCreature(s, f, st.creature as string, pos);
};
BLOCK_EFFECT_END.push((s, effectId) => {
  const c = creatures(s).find((x) => x.effectId === effectId);
  if (c) killCreature(s, c, null);
});
