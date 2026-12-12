import alchemy from '../../../data/cards/schools/alchemy.json';
import cantrip from '../../../data/cards/schools/cantrip.json';
import blackCantrip from '../../../data/cards/schools/black-cantrip.json';
import conjuring from '../../../data/cards/schools/conjuring.json';
import elemental from '../../../data/cards/schools/elemental.json';
import mentalism from '../../../data/cards/schools/mentalism.json';
import mutation from '../../../data/cards/schools/mutation.json';
import thaumaturgy from '../../../data/cards/schools/thaumaturgy.json';
import sectorsJson from '../../../data/boards/sectors.json';
import type { CardData, ExpansionId } from './types.js';
import type { SectorData } from './board.js';

export const BASE_SCHOOLS = ['White Cantrip', 'Alchemy', 'Conjuring', 'Elemental', 'Mentalism', 'Mutation', 'Thaumaturgy'] as const;

/** Schools a match may choose from besides White Cantrip (always included). */
export const SELECTABLE_SCHOOLS = BASE_SCHOOLS.filter((s) => s !== 'White Cantrip');

// Black Cantrip duplicates White Cantrip and is used only by the Custom Spellbook rule (specs/015); last, so base decks
// are built exactly as before
export const ALL_CARDS: CardData[] = [...cantrip, ...alchemy, ...conjuring, ...elemental, ...mentalism, ...mutation, ...thaumaturgy, ...blackCantrip] as CardData[];

export const CARD_DEFS: Record<string, CardData> = Object.fromEntries(ALL_CARDS.map((c) => [c.id, c]));

/** Expansions and their schools, in the order the lobby shows them (specs/013-malefic-curses, 014-bestial-forces). */
export const EXPANSIONS: Record<ExpansionId, readonly string[]> = {
  'malefic-curses': ['Hexcraft', 'Chaos', 'Necromancy'],
  'bestial-forces': ['Draconic', 'Totem', 'Mythology'],
};
export const EXPANSION_IDS = Object.keys(EXPANSIONS) as ExpansionId[];

/** Cards of the ready expansion schools (data/cards/expansions). A school's code imports its own JSON when it is
 * built, so unbuilt schools cost nothing in the client bundles. */
export const EXPANSION_CARDS: CardData[] = [];

/** Expansion schools whose every card is implemented (a school's code marks it ready when it loads). */
export const READY_EXPANSION_SCHOOLS = new Set<string>();

/** Mark an expansion school playable with its card data: its cards join CARD_DEFS and it may be chosen when its
 * expansion is on. */
export function readyExpansionSchool(school: string, cards: readonly unknown[]) {
  if (READY_EXPANSION_SCHOOLS.has(school)) return;
  READY_EXPANSION_SCHOOLS.add(school);
  for (const c of cards as CardData[]) {
    if (c.school !== school) continue;
    EXPANSION_CARDS.push(c);
    CARD_DEFS[c.id] = c;
  }
}

/** Expansion schools whose code is built (it may not be loaded yet in the client: wiz-war-pjh.5). Loading
 * expansions/index.ts readies exactly these (test: expansionLoading.test.ts). */
export const PLAYABLE_EXPANSION_SCHOOLS: readonly string[] = ['Hexcraft', 'Chaos', 'Necromancy', 'Mythology', 'Totem', 'Draconic'];

/** Schools a match may choose from besides White Cantrip: the base six, plus the built schools of its expansions. */
export function selectableSchools(expansions?: readonly ExpansionId[]): string[] {
  const extra = (expansions ?? []).flatMap((e) => (EXPANSIONS[e] ?? []).filter((x) => PLAYABLE_EXPANSION_SCHOOLS.includes(x)));
  return [...SELECTABLE_SCHOOLS, ...extra];
}

export const SECTORS: SectorData[] = (sectorsJson as unknown as { sectors: SectorData[] }).sectors;

export const COLORS = ['red', 'blue', 'green', 'yellow', 'purple'] as const;

/** Cards that can be in a match: the base cards and the ready expansion schools' cards (display text, Library). */
export function playableCards(): CardData[] {
  return [...ALL_CARDS, ...EXPANSION_CARDS];
}
