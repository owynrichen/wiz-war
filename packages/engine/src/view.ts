import { CARD_DEFS } from './data.js';
import { handCount, handLimit, victoryPoints, baseSpeed } from './rules.js';
import type { GameEvent, GameState, PlayerId } from './types.js';
import type { WizardLook } from './look.js';

export interface PlayerView {
  id: PlayerId;
  name: string;
  color: string;
  seat: number;
  pos: { x: number; y: number };
  life: number;
  alive: boolean;
  handSize: number;
  handCount: number;
  handLimit: number;
  hand: string[] | null;
  items: string[];
  stun: number;
  treasure: string | null;
  vp: number;
  transformation: string | null;
  baseSpeed: number;
  /** cosmetic appearance (spec 002); absent in matches from before looks existed */
  look?: WizardLook;
}

export interface GameView extends Omit<GameState, 'players' | 'deck' | 'rng' | 'groupDecks'> {
  viewer: PlayerId | null;
  players: PlayerView[];
  deckSize: number;
  /** Custom Spellbook: each group deck's size */
  groupDeckSizes?: number[];
}

const LOG_COPIES = new WeakMap<GameEvent, GameEvent>();
/** A log entry's copy for views (entries are written once and never changed afterwards). */
function logCopy(ev: GameEvent): GameEvent {
  let c = LOG_COPIES.get(ev);
  if (!c) LOG_COPIES.set(ev, (c = structuredClone(ev)));
  return c;
}

/** A copy of a game state: everything deep-copied but the log's entries, which are shared (written once, never
 * changed). For backups and views of long games, where copying the log dominated (wiz-war-pjh.1.26). */
export function copyState(s: GameState): GameState {
  return withLog(s, s.log.slice()) as unknown as GameState;
}

/** A deep copy of `s` with `log` in the log's place (the keys keep their order, so the JSON is the same). */
function withLog(s: GameState, log: GameEvent[]): Record<string, unknown> {
  const { log: _log, ...live } = s;
  const copy = structuredClone(live) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(s)) out[k] = k === 'log' ? log : copy[k];
  return out;
}

/** State as seen by one player (hidden information removed). */
export function viewFor(s: GameState, viewer: PlayerId | null, opts: { reveal?: boolean } = {}): GameView {
  const known = new Set<string>();
  const players: PlayerView[] = s.players.map((p) => {
    const mine = p.id === viewer || s.winner !== null || !!opts.reveal;
    if (mine) p.hand.forEach((c) => known.add(c));
    p.items.forEach((c) => known.add(c));
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      seat: p.seat,
      pos: p.pos,
      life: p.life,
      alive: p.alive,
      handSize: p.hand.length,
      handCount: handCount(s, p),
      handLimit: handLimit(s, p),
      hand: mine ? [...p.hand] : null,
      items: [...p.items],
      stun: p.stun,
      treasure: p.treasure,
      vp: victoryPoints(s, p),
      transformation: p.transformation,
      baseSpeed: baseSpeed(s, p),
      ...(p.look ? { look: { ...p.look } } : {}),
    };
  });
  s.discard.forEach((c) => known.add(c));
  s.effects.forEach((e) => known.add(e.cardId));
  s.objects.forEach((o) => o.cardId && known.add(o.cardId));
  s.stack.forEach((f) => {
    if (f.cardId) known.add(f.cardId);
    f.energyCardIds.forEach((c) => known.add(c));
    f.modifierCardIds.forEach((c) => known.add(c));
  });
  const pending = s.pending.map((d) => (d.playerId === viewer || d.kind !== 'choice' || opts.reveal ? d : { ...d, options: [] }));
  for (const d of s.pending) if (d.kind === 'choice' && (d.playerId === viewer || opts.reveal)) d.options.forEach((o) => s.cards[o.id] && known.add(o.id));
  const cards = Object.fromEntries([...known].map((c) => [c, s.cards[c]]));
  const objects = s.objects.map((o) => (o.kind === 'trap' && o.ownerId !== viewer && !opts.reveal ? { ...o, data: {} } : o));
  // the log is most of a long game's state and its entries never change once written: each is copied once and the
  // copy reused by every later view (wiz-war-pjh.1.26), the rest is copied each time
  const { players: _p, deck, rng: _r, groupDecks, ...rest } = withLog(s, s.log.map(logCopy)) as unknown as GameState;
  // Custom Spellbook: only the group decks' sizes are public
  return {
    ...rest,
    objects: structuredClone(objects),
    cards,
    pending: structuredClone(pending),
    viewer,
    players,
    deckSize: groupDecks ? groupDecks[0].length + groupDecks[1].length : deck.length,
    ...(groupDecks ? { groupDeckSizes: groupDecks.map((d) => d.length) } : {}),
  };
}

export { CARD_DEFS };
