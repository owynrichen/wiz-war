import type { Text } from './msg.js';
import { CARD_DEFS } from './data.js';
import type { CardData, Frame, GameState, PlayerId, Pos, Target } from './types.js';

export interface Variant {
  target: Target;
  params?: Record<string, any>;
  /** what the option targets or does, e.g. a wizard's name or m('target.square', ...) */
  label: Text;
}

export interface CastCtx {
  s: GameState;
  casterId: PlayerId;
  cardId: string;
  def: CardData;
  energy: number;
  /** square the spell is cast from (Astral Projection may change it) */
  origin: Pos;
  /** Around the Corner in use */
  aroundCorner: boolean;
  /** an energy card was spent on this cast/use */
  boosted: boolean;
  /** validating one chosen target: the shared target helpers skip every other candidate (results for it are unchanged) */
  only?: { target: Target; key: string };
}

export interface CardImpl {
  /** Variants castable on the caster's own turn (from hand, or as an item use). */
  variants?(ctx: CastCtx): Variant[];
  /** Variants castable in response to `frame` (counter spells / "may cast as a counter"). */
  counterVariants?(ctx: CastCtx, frame: Frame): Variant[];
  /** Whether a frame of this card is an attack (default: card type === 'attack'). */
  isAttack?(frame: Frame): boolean;
  /** Whether a frame is a line-of-sight effect, when that differs from the card's range icon
   * (e.g. Stone Spikes are thrown at a target in LOS although the spell itself targets the caster). */
  los?(frame: Frame): boolean;
  /** Area attack without a single wizard target (Shield may still respond). */
  area?: boolean;
  /** The spell's energy changes nothing (no amount, no duration): its casts aren't offered with energy cards, which
   * would only repeat every target (Classic Grimoire, wiz-war-420k.17). */
  energyless?: boolean;
  /** Mundane actions cannot be countered. */
  mundane?: boolean;
  /** Cannot be canceled by counters (Anti-Anti). */
  uncancelable?: boolean;
  /** Choices the caster must make as the spell is cast, before anyone may respond (e.g. splitting Fire Darts). */
  onCast?(s: GameState, frame: Frame): void;
  /** Apply the effect. */
  resolve(s: GameState, frame: Frame): void;
  /** Called when a maintained effect created by this card ends. */
  onEnd?(s: GameState, effectId: string, effect?: import('./types.js').Effect): void;
  /** Item: called when put into play / picked up. */
  onAcquire?(s: GameState, playerId: PlayerId, cardId: string, firstTime: boolean): void;
  /** Item: called when it leaves a player's possession. */
  onLose?(s: GameState, playerId: PlayerId, cardId: string): void;
  /** Item: uses available while carried. Frames from uses have frame.fromItem = true. */
  itemUses?(ctx: CastCtx): Variant[];
  /** Item: counter uses while carried. */
  itemCounterUses?(ctx: CastCtx, frame: Frame): Variant[];
  resolveUse?(s: GameState, frame: Frame): void;
  /** Item use counts as an attack */
  useIsAttack?(frame: Frame): boolean;
}

export const IMPLS: Record<string, CardImpl> = {};

/** Builds the behaviour of a building-block card (custom/interpret.ts sets it when the engine loads). */
let blockImpl: ((b: import('./custom/blocks.js').BlocksBehavior) => CardImpl) | null = null;
export function setBlockImpl(f: typeof blockImpl) {
  blockImpl = f;
}
export function customImpl(b: import('./custom/blocks.js').BlocksBehavior): CardImpl {
  if (!blockImpl) throw new Error('building blocks are not loaded');
  return blockImpl(b);
}

export function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const SLUGS = new Map<string, string>();

export function implKey(defId: string): string {
  const def = CARD_DEFS[defId];
  if (!def) return defId;
  // player-made cards are keyed by id, never by name (a custom "Fireball" isn't Fireball); sealed clones run their base
  if (def.custom) return def.implKey ?? def.id;
  let k = SLUGS.get(def.name);
  if (k === undefined) SLUGS.set(def.name, (k = slug(def.name)));
  return k;
}

/** Changes to a card's behaviour from another expansion (creatures on Malefic Curses cards): applied when the card is
 * registered, or at once if it already is, so either expansion's code may load first. */
const PENDING: Record<string, ((impl: CardImpl) => CardImpl)[]> = {};

export function register(key: string, impl: CardImpl) {
  IMPLS[key] = impl;
  for (const f of PENDING[key] ?? []) IMPLS[key] = f(IMPLS[key]);
}

export function extendImpl(key: string, f: (impl: CardImpl) => CardImpl) {
  (PENDING[key] ??= []).push(f);
  if (IMPLS[key]) IMPLS[key] = f(IMPLS[key]);
}

/** Whether a card name's rules code is registered (an expansion school checks this before it marks itself ready). */
export const hasImpl = (name: string): boolean => !!IMPLS[slug(name)];

export function implFor(defId: string): CardImpl | undefined {
  return IMPLS[implKey(defId)];
}
