import { implFor } from './registry.js';
import { noPickUp, traitBlocked } from './globals.js';
import { hasStatus } from './statuses.js';
import {
  astralSquares,
  extraArmsLoot,
  castVariants,
  counterOptions,
  energyValueOf,
  canBoostSpeedWith,
  itemUseVariants,
  maxDraw,
  MODIFIER_KEYS,
  punchTargets,
  canAttackNow,
  treasureGlued,
  objectGlued,
  carryBlocked,
} from './engine.js';
import { canHoldDoor, checkStep, effectsOn, keyOfCard, objectsAt, treasuresAt, form } from './rules.js';
import { activePlayer, cardDef, player } from './state.js';
import { both, card, list, m, type Msg, type Text } from './msg.js';
import { variantKey, withVisibilityCache } from './targeting.js';
import { actionCue } from './cues.js';
import { CREATURE_RULES, ROOTED } from './hooks.js';
import type { Action, Dir, DirCue, GameState, PlayerId } from './types.js';

export interface LegalAction {
  action: Action;
  /** English label; `msg` is the same as a message for showing in the player's language */
  label: string;
  msg?: Msg;
  /** grouping key for UIs: 'move' | 'cast' | 'item' | ... */
  kind: string;
  /** primary card involved */
  cardId?: string;
  /** chosen by direction: the squares it leads through, for drawing on the board (wiz-war-3e3.15) */
  cue?: DirCue;
}

/** Distinct energy options for boosting: none, each distinct value, and (with Add) the best pair. */
export function energyChoices(s: GameState, pid: PlayerId, exclude: string[]): string[][] {
  const p = player(s, pid);
  const byValue = new Map<number, string>();
  for (const c of p.hand) {
    if (exclude.includes(c)) continue;
    const v = energyValueOf(s, p, c);
    if (v === null) continue;
    if (!byValue.has(v)) byValue.set(v, c);
  }
  return [[], ...[...byValue.values()].map((c) => [c])];
}

function bestPair(s: GameState, pid: PlayerId, exclude: string[]): string[] | null {
  const p = player(s, pid);
  const cards = p.hand.filter((c) => !exclude.includes(c) && energyValueOf(s, p, c) !== null).sort((a, b) => energyValueOf(s, p, b)! - energyValueOf(s, p, a)!);
  return cards.length >= 2 ? cards.slice(0, 2) : null;
}

function energyLabel(s: GameState, pid: PlayerId, ids: string[]): Text {
  if (!ids.length) return '';
  const p = player(s, pid);
  const total = ids.reduce((n, c) => n + (energyValueOf(s, p, c) ?? 0), 0);
  return m('action.energy', { n: total });
}

/** A card instance's name as a message. */
const cardOf = (s: GameState, cardId: string) => card(cardDef(s, cardId).id);

/** Every action gets its English label and message from one `label` text. */
function act(a: Omit<LegalAction, 'label' | 'msg'> & { label: Text }): LegalAction {
  const { text, msg } = both(a.label);
  return msg ? { ...a, label: text, msg } : { ...a, label: text };
}

/** Legal actions for a player (read-only: does not mutate the state). */
export function listActions(s: GameState, pid: PlayerId): LegalAction[] {
  return withVisibilityCache(() =>
    listActionsUncached(s, pid).map((a) => {
      const cue = actionCue(s, pid, a.action);
      return cue ? { ...a, cue } : a;
    }),
  );
}

function listActionsUncached(s: GameState, pid: PlayerId): LegalAction[] {
  if (s.winner) return [];
  const p = player(s, pid);
  if (!p.alive) return [];
  const out: LegalAction[] = [];
  const pend = s.pending[0];
  if (pend) {
    if (pend.playerId !== pid) return [];
    if (pend.kind === 'respond') {
      const frame = s.stack.find((f) => f.id === pend.frameId)!;
      out.push(act({ action: { type: 'respond', cardId: null }, label: m('action.pass'), kind: 'pass' }));
      for (const opt of counterOptions(s, pid, frame)) {
        const energies = opt.fromItem ? [[]] : energyChoices(s, pid, [opt.cardId]);
        for (const e of energies) {
          const vs = e.length ? (counterOptions(s, pid, frame, e).find((o) => o.cardId === opt.cardId)?.variants ?? []) : opt.variants;
          for (const v of vs)
            out.push(
              act({
                action: { type: 'respond', cardId: opt.cardId, target: v.target, params: v.params, energyCardIds: e },
                label: m('action.cardTarget', { card: cardOf(s, opt.cardId), target: v.label, energy: energyLabel(s, pid, e) }),
                kind: 'counter',
                cardId: opt.cardId,
              }),
            );
        }
      }
      return out;
    }
    if (pend.kind === 'discardToLimit') {
      // enumerate single-card choices only when one card is needed; otherwise UIs pick freely
      if (pend.count === 1) for (const c of p.hand) out.push(act({ action: { type: 'discard', cardIds: [c] }, label: m('action.discard', { card: cardOf(s, c) }), kind: 'discard', cardId: c }));
      else out.push(act({ action: { type: 'discard', cardIds: p.hand.slice(0, pend.count) }, label: m('action.discardN', { n: pend.count }), kind: 'discard' }));
      return out;
    }
    if (pend.kind === 'choice') {
      const pick = pend.pick ?? 1;
      if (pick === 1) for (const o of pend.options) out.push(act({ action: { type: 'choose', optionIds: [o.id] }, label: o.msg ?? o.label, kind: 'choice' }));
      else out.push(act({ action: { type: 'choose', optionIds: pend.options.slice(0, pick).map((o) => o.id) }, label: m('action.choose'), kind: 'choice' }));
      return out;
    }
  }
  if (s.stack.length) return [];
  if (activePlayer(s).id !== pid) return [];

  if (s.turn.phase === 'discardDraw') {
    const n = maxDraw(s, p);
    for (let i = n; i >= 0; i--) out.push(act({ action: { type: 'draw', count: i }, label: m('action.draw', { n: i }), kind: 'draw' }));
    if (!s.turn.flags.discarded) for (const c of p.hand) out.push(act({ action: { type: 'discard', cardIds: [c] }, label: m('action.discard', { card: cardOf(s, c) }), kind: 'discard', cardId: c }));
    return out;
  }
  if (s.turn.phase !== 'moveCast') return [];
  // a creature acting (Bestial Forces): only its actions (counters come through `respond`)
  if (s.turn.activation) return (CREATURE_RULES.legal?.(s, pid) ?? []).map(act);

  // movement
  const stunBlock = s.turn.stunned && s.turn.attacked && !(hasStatus(s, pid, 'extraAttack') && s.turn.attacks < 2);
  if (s.turn.movement >= 1 && !stunBlock && !s.turn.flags.noMove && !(s.config.expansions && ROOTED.some((h) => h(s, p)))) {
    const inDust = objectsAt(s, p.pos).some((o) => o.kind === 'dust-cloud') && form(s, p) !== 'mist-body';
    for (const d of ['N', 'E', 'S', 'W'] as Dir[]) if (inDust || checkStep(s, p, d).ok) out.push(act({ action: { type: 'move', dir: d }, label: m('action.move', { dir: d }), kind: 'move' }));
  }
  if (!s.turn.boostUsed)
    for (const c of p.hand) {
      const v = energyValueOf(s, p, c);
      if (v !== null && canBoostSpeedWith(s, p, c)) out.push(act({ action: { type: 'boost', cardId: c }, label: m('action.boost', { n: v, card: cardOf(s, c) }), kind: 'boost', cardId: c }));
    }
  // pick up / drop
  if (!noPickUp(s)) {
    if (s.turn.movement >= 1)
      for (const o of objectsAt(s, p.pos))
        if (o.kind === 'item' && !objectGlued(s, o.id) && !(cardDef(s, o.cardId!).traits.includes('Relic') && carryBlocked(s, p, 'relic')))
          out.push(act({ action: { type: 'pickUp', objectId: o.id }, label: m('action.pickUp', { card: cardOf(s, o.cardId!) }), kind: 'pickup' }));
    const treasureCostsMove = form(s, p) === 'golem-form' || effectsOn(s, pid, 'extra-arms').length > 0;
    if (!p.treasure && !s.turn.flags.noTreasure && (!treasureCostsMove || s.turn.movement >= 1) && !carryBlocked(s, p, 'treasure'))
      for (const t of treasuresAt(s, p.pos))
        if (!treasureGlued(s, t.id))
          out.push(act({ action: { type: 'pickUp', treasureId: t.id }, label: m('action.pickUpTreasure', { colour: m('colour', { c: player(s, t.ownerId).color }) }), kind: 'pickup' }));
    const elig: string[] = s.turn.flags.tacksEligible ?? [];
    if (!s.turn.moved && !s.turn.attacked && !s.turn.flags.acted)
      for (const o of s.objects) if (o.kind === 'tacks' && elig.includes(o.id)) out.push(act({ action: { type: 'pickUp', objectId: o.id }, label: m('action.gatherTacks'), kind: 'pickup' }));
  }
  if (!noPickUp(s) && s.turn.movement >= 1 && effectsOn(s, pid, 'extra-arms').length) {
    const loot = extraArmsLoot(s, p);
    if (loot.items.length + (loot.treasure ? 1 : 0) > 1)
      out.push(act({ action: { type: 'pickUp', all: true }, label: m('action.extraArms', { n: loot.items.length, treasure: loot.treasure ? 'yes' : 'no' }), kind: 'pickup' }));
  }
  // hold doors open (FAQ): doors you could open, in your square's borders
  for (const e of Object.values(s.board.edges)) {
    if (e.kind !== 'door' || !canHoldDoor(s, p, e)) continue;
    if (e.heldBy === pid) out.push(act({ action: { type: 'holdDoor', key: e.key, hold: false }, label: m('action.doorClose', { key: e.key }), kind: 'door' }));
    else if (!e.heldBy) out.push(act({ action: { type: 'holdDoor', key: e.key, hold: true }, label: m('action.doorHold', { key: e.key }), kind: 'door' }));
  }
  if (p.treasure) out.push(act({ action: { type: 'drop', treasure: true }, label: m('action.dropTreasure'), kind: 'drop' }));
  for (const c of p.items) out.push(act({ action: { type: 'drop', cardId: c }, label: m('action.drop', { card: cardOf(s, c) }), kind: 'drop', cardId: c }));
  // punch
  if (canAttackNow(s, p))
    for (const t of punchTargets(s, p)) out.push(act({ action: { type: 'punch', target: { kind: 'wizard', playerId: t.id } }, label: m('action.punch', { name: t.name }), kind: 'punch' }));
  if (s.creatures?.length) {
    if (canAttackNow(s, p))
      for (const t of CREATURE_RULES.punchTargets?.(s, p) ?? [])
        out.push(act({ action: { type: 'punch', target: t }, label: m('action.punch', { name: CREATURE_RULES.label!(s, (t as { creatureId: string }).creatureId) }), kind: 'punch' }));
    out.push(...(CREATURE_RULES.legal?.(s, pid) ?? []).map(act));
  }
  // cast spells / play items
  for (const c of p.hand) {
    const k = keyOfCard(s, c);
    if (MODIFIER_KEYS.has(k)) continue;
    const name = cardOf(s, c);
    const type = cardDef(s, c).type;
    if (type === 'item') {
      if (!traitBlocked(s, cardDef(s, c).traits) && !(cardDef(s, c).traits.includes('Relic') && carryBlocked(s, p, 'relic')))
        out.push(act({ action: { type: 'cast', cardId: c, target: { kind: 'none' } }, label: m('action.play', { card: name }), kind: 'item', cardId: c }));
      continue;
    }
    if (type !== 'attack' && type !== 'neutral') continue;
    const seen = new Set<string>();
    const add = (energyCardIds: string[], modifiers: { cardId: string }[]) => {
      for (const v of castVariants(s, pid, { cardId: c, energyCardIds, modifiers })) {
        const key = variantKey(v) + '|' + energyCardIds.join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        const target = { card: name, target: v.label, energy: energyLabel(s, pid, energyCardIds) };
        out.push(
          act({
            action: { type: 'cast', cardId: c, target: v.target, params: v.params, energyCardIds, modifiers: modifiers.length ? modifiers : undefined },
            label: modifiers.length ? m('action.cardTargetMods', { ...target, mods: list(modifiers.map((x) => cardOf(s, x.cardId))) }) : m('action.cardTarget', target),
            kind: 'cast',
            cardId: c,
          }),
        );
      }
    };
    const energyless = !!implFor(cardDef(s, c).id)?.energyless;
    for (const e of energyless ? [[]] : energyChoices(s, pid, [c])) add(e, []);
    const addCard = energyless ? undefined : p.hand.find((x) => keyOfCard(s, x) === 'add');
    if (addCard) {
      const pair = bestPair(s, pid, [c, addCard]);
      if (pair) add(pair, [{ cardId: addCard }]);
    }
    // Astral Projection: cast from an empty square within 3, offering only targets you can't reach from here
    const astral = p.hand.find((x) => keyOfCard(s, x) === 'astral-projection');
    if (astral && cardDef(s, c).range !== 'anywhere') {
      for (const e of energyChoices(s, pid, [c, astral])) {
        const base = new Set(castVariants(s, pid, { cardId: c, energyCardIds: e }).map(variantKey));
        for (const pos of astralSquares(s, p)) {
          const modifiers = [{ cardId: astral, pos }];
          for (const v of castVariants(s, pid, { cardId: c, energyCardIds: e, modifiers })) {
            const key = variantKey(v);
            if (base.has(key)) continue;
            base.add(key);
            out.push(
              act({
                action: { type: 'cast', cardId: c, target: v.target, params: v.params, energyCardIds: e, modifiers },
                label: m('action.cardTargetAstral', { card: name, target: v.label, energy: energyLabel(s, pid, e), x: String(pos.x), y: String(pos.y) }),
                kind: 'cast',
                cardId: c,
              }),
            );
          }
        }
      }
    }
    const atc = p.hand.find((x) => keyOfCard(s, x) === 'around-the-corner');
    if (atc) {
      const base = new Set(castVariants(s, pid, { cardId: c }).map(variantKey));
      for (const v of castVariants(s, pid, { cardId: c, modifiers: [{ cardId: atc }] })) {
        if (base.has(variantKey(v))) continue;
        out.push(
          act({
            action: { type: 'cast', cardId: c, target: v.target, params: v.params, energyCardIds: [], modifiers: [{ cardId: atc }] },
            label: m('action.cardTargetCorner', { card: name, target: v.label }),
            kind: 'cast',
            cardId: c,
          }),
        );
      }
    }
  }
  // item / effect uses
  const usable = [...p.items, ...s.effects.filter((e) => e.casterId === pid).map((e) => e.cardId)];
  for (const c of usable) {
    for (const e of energyChoices(s, pid, [c])) {
      for (const v of itemUseVariants(s, pid, c, e))
        out.push(
          act({
            action: { type: 'useItem', cardId: c, target: v.target, params: v.params, energyCardIds: e },
            label: m('action.cardTarget', { card: cardOf(s, c), target: v.label, energy: energyLabel(s, pid, e) }),
            kind: 'use',
            cardId: c,
          }),
        );
    }
  }
  for (const e of s.effects.filter((x) => x.casterId === pid && !(s.options?.permanentCreations && cardDef(s, x.cardId).traits.includes('Creation'))))
    out.push(act({ action: { type: 'endEffect', effectId: e.id }, label: m('action.end', { card: cardOf(s, e.cardId) }), kind: 'end', cardId: e.cardId }));
  out.push(act({ action: { type: 'endMoveCast' }, label: m('action.endMoveCast'), kind: 'endPhase' }));
  return out;
}

export { canAttackNow };
