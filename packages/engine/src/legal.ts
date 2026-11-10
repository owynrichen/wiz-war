import { astralSquares, extraArmsLoot, castVariants, counterOptions, energyValueOf, itemUseVariants, maxDraw, MODIFIER_KEYS, punchTargets, canAttackNow, treasureGlued, objectGlued } from './engine.js';
import { canHoldDoor, checkStep, effectsOn, globalEffect, keyOfCard, objectsAt, treasuresAt, form } from './rules.js';
import { activePlayer, cardDef, cardName, player } from './state.js';
import { variantKey, withVisibilityCache } from './targeting.js';
import type { Action, Dir, GameState, PlayerId } from './types.js';

export interface LegalAction {
  action: Action;
  label: string;
  /** grouping key for UIs: 'move' | 'cast' | 'item' | ... */
  kind: string;
  /** primary card involved */
  cardId?: string;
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
  const cards = p.hand
    .filter((c) => !exclude.includes(c) && energyValueOf(s, p, c) !== null)
    .sort((a, b) => energyValueOf(s, p, b)! - energyValueOf(s, p, a)!);
  return cards.length >= 2 ? cards.slice(0, 2) : null;
}

function energyLabel(s: GameState, pid: PlayerId, ids: string[]): string {
  if (!ids.length) return '';
  const p = player(s, pid);
  const total = ids.reduce((n, c) => n + (energyValueOf(s, p, c) ?? 0), 0);
  return ` [energy ${total}]`;
}

/** Legal actions for a player (read-only: does not mutate the state). */
export function listActions(s: GameState, pid: PlayerId): LegalAction[] {
  return withVisibilityCache(() => listActionsUncached(s, pid));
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
      out.push({ action: { type: 'respond', cardId: null }, label: 'Pass', kind: 'pass' });
      for (const opt of counterOptions(s, pid, frame)) {
        const energies = opt.fromItem ? [[]] : energyChoices(s, pid, [opt.cardId]);
        for (const e of energies) {
          const vs = e.length ? counterOptions(s, pid, frame, e).find((o) => o.cardId === opt.cardId)?.variants ?? [] : opt.variants;
          for (const v of vs)
            out.push({
              action: { type: 'respond', cardId: opt.cardId, target: v.target, params: v.params, energyCardIds: e },
              label: `${cardName(s, opt.cardId)}: ${v.label}${energyLabel(s, pid, e)}`,
              kind: 'counter',
              cardId: opt.cardId,
            });
        }
      }
      return out;
    }
    if (pend.kind === 'discardToLimit') {
      // enumerate single-card choices only when one card is needed; otherwise UIs pick freely
      if (pend.count === 1) for (const c of p.hand) out.push({ action: { type: 'discard', cardIds: [c] }, label: `Discard ${cardName(s, c)}`, kind: 'discard', cardId: c });
      else out.push({ action: { type: 'discard', cardIds: p.hand.slice(0, pend.count) }, label: `Discard ${pend.count} cards`, kind: 'discard' });
      return out;
    }
    if (pend.kind === 'choice') {
      const pick = pend.pick ?? 1;
      if (pick === 1) for (const o of pend.options) out.push({ action: { type: 'choose', optionIds: [o.id] }, label: o.label, kind: 'choice' });
      else out.push({ action: { type: 'choose', optionIds: pend.options.slice(0, pick).map((o) => o.id) }, label: 'Choose', kind: 'choice' });
      return out;
    }
  }
  if (s.stack.length) return [];
  if (activePlayer(s).id !== pid) return [];

  if (s.turn.phase === 'discardDraw') {
    const n = maxDraw(s, p);
    for (let i = n; i >= 0; i--) out.push({ action: { type: 'draw', count: i }, label: `Draw ${i} card(s)`, kind: 'draw' });
    if (!s.turn.flags.discarded) for (const c of p.hand) out.push({ action: { type: 'discard', cardIds: [c] }, label: `Discard ${cardName(s, c)}`, kind: 'discard', cardId: c });
    return out;
  }
  if (s.turn.phase !== 'moveCast') return [];

  // movement
  const stunBlock = s.turn.stunned && s.turn.attacked && !(effectsOn(s, pid, 'adrenaline').length && s.turn.attacks < 2);
  if (s.turn.movement >= 1 && !stunBlock && !s.turn.flags.noMove) {
    const inDust = objectsAt(s, p.pos).some((o) => o.kind === 'dust-cloud') && form(s, p) !== 'mist-body';
    for (const d of ['N', 'E', 'S', 'W'] as Dir[])
      if (inDust || checkStep(s, p, d).ok) out.push({ action: { type: 'move', dir: d }, label: `Move ${d}`, kind: 'move' });
  }
  if (!s.turn.boostUsed)
    for (const c of p.hand) {
      const v = energyValueOf(s, p, c);
      if (v !== null) out.push({ action: { type: 'boost', cardId: c }, label: `Boost speed +${v} (${cardName(s, c)})`, kind: 'boost', cardId: c });
    }
  // pick up / drop
  if (!globalEffect(s, 'gravity')) {
    if (s.turn.movement >= 1)
      for (const o of objectsAt(s, p.pos))
        if (o.kind === 'item' && !objectGlued(s, o.id)) out.push({ action: { type: 'pickUp', objectId: o.id }, label: `Pick up ${cardName(s, o.cardId!)}`, kind: 'pickup' });
    const treasureCostsMove = form(s, p) === 'golem-form' || effectsOn(s, pid, 'extra-arms').length > 0;
    if (!p.treasure && !s.turn.flags.noTreasure && (!treasureCostsMove || s.turn.movement >= 1))
      for (const t of treasuresAt(s, p.pos))
        if (!treasureGlued(s, t.id)) out.push({ action: { type: 'pickUp', treasureId: t.id }, label: `Pick up ${player(s, t.ownerId).color} treasure`, kind: 'pickup' });
    const elig: string[] = s.turn.flags.tacksEligible ?? [];
    if (!s.turn.moved && !s.turn.attacked && !s.turn.flags.acted)
      for (const o of s.objects) if (o.kind === 'tacks' && elig.includes(o.id)) out.push({ action: { type: 'pickUp', objectId: o.id }, label: 'Gather the tacks (ends Move and Cast)', kind: 'pickup' });
  }
  if (!globalEffect(s, 'gravity') && s.turn.movement >= 1 && effectsOn(s, pid, 'extra-arms').length) {
    const loot = extraArmsLoot(s, p);
    if (loot.items.length + (loot.treasure ? 1 : 0) > 1)
      out.push({ action: { type: 'pickUp', all: true }, label: `Extra Arms: pick up everything here (${loot.items.length} item(s)${loot.treasure ? ' + treasure' : ''}, 1 movement)`, kind: 'pickup' });
  }
  // hold doors open (FAQ): doors you could open, in your square's borders
  for (const e of Object.values(s.board.edges)) {
    if (e.kind !== 'door' || !canHoldDoor(s, p, e)) continue;
    if (e.heldBy === pid) out.push({ action: { type: 'holdDoor', key: e.key, hold: false }, label: `Let the door at ${e.key} close`, kind: 'door' });
    else if (!e.heldBy) out.push({ action: { type: 'holdDoor', key: e.key, hold: true }, label: `Hold the door at ${e.key} open`, kind: 'door' });
  }
  if (p.treasure) out.push({ action: { type: 'drop', treasure: true }, label: 'Drop treasure', kind: 'drop' });
  for (const c of p.items) out.push({ action: { type: 'drop', cardId: c }, label: `Drop ${cardName(s, c)}`, kind: 'drop', cardId: c });
  // punch
  if (canAttackNow(s, p))
    for (const t of punchTargets(s, p)) out.push({ action: { type: 'punch', target: { kind: 'wizard', playerId: t.id } }, label: `Punch ${t.name}`, kind: 'punch' });
  // cast spells / play items
  for (const c of p.hand) {
    const k = keyOfCard(s, c);
    if (MODIFIER_KEYS.has(k)) continue;
    const card = cardName(s, c);
    const type = cardDef(s, c).type;
    if (type === 'item') {
      if (!(globalEffect(s, 'flood') && cardDef(s, c).traits.includes('Fire')))
        out.push({ action: { type: 'cast', cardId: c, target: { kind: 'none' } }, label: `Play ${card}`, kind: 'item', cardId: c });
      continue;
    }
    if (type !== 'attack' && type !== 'neutral') continue;
    const seen = new Set<string>();
    const add = (energyCardIds: string[], modifiers: { cardId: string }[]) => {
      for (const v of castVariants(s, pid, { cardId: c, energyCardIds, modifiers })) {
        const key = variantKey(v) + '|' + energyCardIds.join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          action: { type: 'cast', cardId: c, target: v.target, params: v.params, energyCardIds, modifiers: modifiers.length ? modifiers : undefined },
          label: `${card}: ${v.label}${energyLabel(s, pid, energyCardIds)}${modifiers.length ? ` (+${modifiers.map((m) => cardName(s, m.cardId)).join(', ')})` : ''}`,
          kind: 'cast',
          cardId: c,
        });
      }
    };
    for (const e of energyChoices(s, pid, [c])) add(e, []);
    const addCard = p.hand.find((x) => keyOfCard(s, x) === 'add');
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
            out.push({
              action: { type: 'cast', cardId: c, target: v.target, params: v.params, energyCardIds: e, modifiers },
              label: `${card}: ${v.label}${energyLabel(s, pid, e)} (astral, from ${pos.x},${pos.y})`,
              kind: 'cast',
              cardId: c,
            });
          }
        }
      }
    }
    const atc = p.hand.find((x) => keyOfCard(s, x) === 'around-the-corner');
    if (atc) {
      const base = new Set(castVariants(s, pid, { cardId: c }).map(variantKey));
      for (const v of castVariants(s, pid, { cardId: c, modifiers: [{ cardId: atc }] })) {
        if (base.has(variantKey(v))) continue;
        out.push({
          action: { type: 'cast', cardId: c, target: v.target, params: v.params, energyCardIds: [], modifiers: [{ cardId: atc }] },
          label: `${card}: ${v.label} (around the corner)`,
          kind: 'cast',
          cardId: c,
        });
      }
    }
  }
  // item / effect uses
  const usable = [...p.items, ...s.effects.filter((e) => e.casterId === pid).map((e) => e.cardId)];
  for (const c of usable) {
    for (const e of energyChoices(s, pid, [c])) {
      for (const v of itemUseVariants(s, pid, c, e))
        out.push({ action: { type: 'useItem', cardId: c, target: v.target, params: v.params, energyCardIds: e }, label: `${cardName(s, c)}: ${v.label}${energyLabel(s, pid, e)}`, kind: 'use', cardId: c });
    }
  }
  for (const e of s.effects.filter((x) => x.casterId === pid && !(s.options?.permanentCreations && cardDef(s, x.cardId).traits.includes('Creation'))))
    out.push({ action: { type: 'endEffect', effectId: e.id }, label: `End ${cardName(s, e.cardId)}`, kind: 'end', cardId: e.cardId });
  out.push({ action: { type: 'endMoveCast' }, label: 'End Move and Cast', kind: 'endPhase' });
  return out;
}


export { canAttackNow };
