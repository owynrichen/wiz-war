// Fixed starting positions (tutorials). A scenario is applied on top of a normal match setup, so the rules are
// unchanged: it only places wizards and treasures, deals chosen hands, stacks the top of the deck and fixes dice.
import { CARD_DEFS } from './data.js';
import { gainItem } from './rules.js';
import { newId } from './state.js';
import type { GameState, PlayerId, Scenario } from './types.js';

/** A lesson's starting fix-up for one wizard (see TutorialStep.setup). */
export interface StepSetupPlayer {
  /** cards the hand must hold: any missing are taken from the deck or discard (or made) */
  hand?: string[];
  life?: number;
}

/** A card instance of `defId`: taken from the deck when one is there, otherwise made for the scenario. */
function takeCard(s: GameState, defId: string): string {
  if (!CARD_DEFS[defId]) throw new Error(`Scenario: unknown card ${defId}`);
  const i = s.deck.findIndex((c) => s.cards[c].defId === defId);
  if (i >= 0) return s.deck.splice(i, 1)[0];
  const id = newId(s, 'c');
  s.cards[id] = { id, defId };
  return id;
}

export function applyScenario(s: GameState, sc: Scenario) {
  const ids = new Set(s.players.map((p) => p.id));
  const known = (pid: PlayerId) => {
    if (!ids.has(pid)) throw new Error(`Scenario: unknown player ${pid}`);
  };
  const entries = Object.entries(sc.players ?? {});
  for (const [pid] of entries) known(pid);
  for (const c of sc.creatures ?? []) {
    known(c.controller);
    const cardId = takeCard(s, c.card);
    const id = newId(s, 'k');
    const effectId = newId(s, 'e');
    s.effects.push({ id: effectId, cardId, defId: c.card, casterId: c.controller, target: { kind: 'creature', creatureId: id }, energy: 1, tokens: null, maintained: true, data: {} });
    (s.creatures ??= []).push({ id, kind: c.kind, controller: c.controller, summoner: c.controller, pos: { ...c.pos }, life: c.life ?? 6, stun: 0, effectId });
  }
  // return the dealt hands we replace, then deal the scripted ones
  for (const [pid, sp] of entries) {
    const p = s.players.find((x) => x.id === pid)!;
    if (sp.hand) {
      s.deck.unshift(...p.hand);
      p.hand = [];
    }
  }
  for (const [pid, sp] of entries) {
    const p = s.players.find((x) => x.id === pid)!;
    if (sp.hand) p.hand = sp.hand.map((d) => takeCard(s, d));
    for (const d of sp.items ?? []) gainItem(s, p, takeCard(s, d), true);
    if (sp.pos) p.pos = { ...sp.pos };
    if (sp.life !== undefined) p.life = sp.life;
    if (sp.turnsTaken !== undefined) s.turnsTaken[pid] = sp.turnsTaken;
    if (sp.minLife !== undefined) (s.minLife ??= {})[pid] = sp.minLife;
  }
  // deck.pop() draws, so the first card to draw goes last
  if (sc.deckTop) {
    const top = sc.deckTop.map((d) => takeCard(s, d));
    s.deck.push(...top.reverse());
  }
  for (const [key, pos] of Object.entries(sc.treasures ?? {})) {
    const [owner, index] = key.split(':');
    known(owner);
    const t = s.treasures.find((x) => x.id === `t-${owner}-${index}`);
    if (!t) throw new Error(`Scenario: unknown treasure ${key}`);
    t.pos = { ...pos };
  }
  if (sc.dice) s.dice = [...sc.dice];
  if (sc.first) {
    known(sc.first);
    s.turn.active = s.players.findIndex((p) => p.id === sc.first);
  }
}

/**
 * Make sure each wizard holds the listed cards and has the given life, so a lesson always starts passable. Cards the
 * wizard already holds are kept, so a run that arrives as planned is left unchanged.
 */
export function applyStepSetup(s: GameState, players: Record<PlayerId, StepSetupPlayer>) {
  for (const [pid, sp] of Object.entries(players)) {
    const p = s.players.find((x) => x.id === pid);
    if (!p) throw new Error(`Step setup: unknown player ${pid}`);
    const kept = new Set<string>();
    for (const d of sp.hand ?? []) {
      const have = p.hand.find((c) => s.cards[c].defId === d && !kept.has(c));
      if (have) {
        kept.add(have);
        continue;
      }
      const j = s.discard.findIndex((c) => s.cards[c].defId === d);
      const id = j >= 0 ? s.discard.splice(j, 1)[0] : takeCard(s, d);
      p.hand.push(id);
      kept.add(id);
    }
    if (sp.life !== undefined) {
      p.life = sp.life;
      p.alive = true;
    }
  }
}
