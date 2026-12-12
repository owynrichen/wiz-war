import alchemy from '../../../data/cards/schools/alchemy.json';
import cantrip from '../../../data/cards/schools/cantrip.json';
import blackCantrip from '../../../data/cards/schools/black-cantrip.json';
import conjuring from '../../../data/cards/schools/conjuring.json';
import elemental from '../../../data/cards/schools/elemental.json';
import mentalism from '../../../data/cards/schools/mentalism.json';
import mutation from '../../../data/cards/schools/mutation.json';
import thaumaturgy from '../../../data/cards/schools/thaumaturgy.json';
import sectorsJson from '../../../data/boards/sectors.json';
import type { CardData } from './types.js';
import type { SectorData } from './board.js';
import { PLAYABLE_EXPANSION_SCHOOLS, READY_EXPANSION_SCHOOLS } from './schools.js';

export * from './schools.js';

// Black Cantrip duplicates White Cantrip and is used only by the Custom Spellbook rule (specs/015); last, so base decks
// are built exactly as before
export const ALL_CARDS: CardData[] = [...cantrip, ...alchemy, ...conjuring, ...elemental, ...mentalism, ...mutation, ...thaumaturgy, ...blackCantrip] as CardData[];

export const CARD_DEFS: Record<string, CardData> = Object.fromEntries(ALL_CARDS.map((c) => [c.id, c]));

/** Cards of the ready expansion schools (data/cards/expansions). A school's code imports its own JSON when it is
 * built, so unbuilt schools cost nothing in the client bundles. */
export const EXPANSION_CARDS: CardData[] = [];

/** Mark an expansion school playable with its card data: its cards join CARD_DEFS and it may be chosen when its
 * expansion is on. */
export function readyExpansionSchool(school: string, cards: readonly unknown[]) {
  if (READY_EXPANSION_SCHOOLS.has(school)) return;
  READY_EXPANSION_SCHOOLS.add(school);
  // in the schools' fixed order, whichever loads first (the client loads them on demand), so decks are built alike
  const rank = (x: string) => PLAYABLE_EXPANSION_SCHOOLS.indexOf(x);
  let at = EXPANSION_CARDS.findIndex((c) => rank(c.school) > rank(school));
  if (at < 0) at = EXPANSION_CARDS.length;
  for (const c of cards as CardData[]) {
    if (c.school !== school) continue;
    EXPANSION_CARDS.splice(at++, 0, c);
    CARD_DEFS[c.id] = c;
  }
}

export const SECTORS: SectorData[] = (sectorsJson as unknown as { sectors: SectorData[] }).sectors;

export const COLORS = ['red', 'blue', 'green', 'yellow', 'purple'] as const;

/** Cards that can be in a match: the base cards and the ready expansion schools' cards (display text, Library). */
export function playableCards(): CardData[] {
  return [...ALL_CARDS, ...EXPANSION_CARDS];
}
