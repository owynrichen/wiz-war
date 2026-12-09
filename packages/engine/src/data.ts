import alchemy from '../../../data/cards/schools/alchemy.json';
import cantrip from '../../../data/cards/schools/cantrip.json';
import conjuring from '../../../data/cards/schools/conjuring.json';
import elemental from '../../../data/cards/schools/elemental.json';
import mentalism from '../../../data/cards/schools/mentalism.json';
import mutation from '../../../data/cards/schools/mutation.json';
import thaumaturgy from '../../../data/cards/schools/thaumaturgy.json';
import hexcraft from '../../../data/cards/expansions/hexcraft.json';
import chaos from '../../../data/cards/expansions/chaos.json';
import necromancy from '../../../data/cards/expansions/necromancy.json';
import draconic from '../../../data/cards/expansions/draconic.json';
import totem from '../../../data/cards/expansions/totem.json';
import mythology from '../../../data/cards/expansions/mythology.json';
import sectorsJson from '../../../data/boards/sectors.json';
import type { CardData, ExpansionId } from './types.js';
import type { SectorData } from './board.js';

export const BASE_SCHOOLS = ['White Cantrip', 'Alchemy', 'Conjuring', 'Elemental', 'Mentalism', 'Mutation', 'Thaumaturgy'] as const;

/** Schools a match may choose from besides White Cantrip (always included). */
export const SELECTABLE_SCHOOLS = BASE_SCHOOLS.filter((s) => s !== 'White Cantrip');

export const ALL_CARDS: CardData[] = [...cantrip, ...alchemy, ...conjuring, ...elemental, ...mentalism, ...mutation, ...thaumaturgy] as CardData[];

export const CARD_DEFS: Record<string, CardData> = Object.fromEntries(ALL_CARDS.map((c) => [c.id, c]));

/** Expansions and their schools, in the order the lobby shows them (specs/013-malefic-curses, 014-bestial-forces). */
export const EXPANSIONS: Record<ExpansionId, readonly string[]> = {
  'malefic-curses': ['Hexcraft', 'Chaos', 'Necromancy'],
  'bestial-forces': ['Draconic', 'Totem', 'Mythology'],
};
export const EXPANSION_IDS = Object.keys(EXPANSIONS) as ExpansionId[];

/** Every transcribed expansion card (data/cards/expansions), playable or not. Only cards of ready schools are in
 * CARD_DEFS and can reach a deck. */
export const EXPANSION_CARDS: CardData[] = [...hexcraft, ...chaos, ...necromancy, ...draconic, ...totem, ...mythology] as unknown as CardData[];

/** Expansion schools whose every card is implemented (a school's code marks it ready when it loads). */
export const READY_EXPANSION_SCHOOLS = new Set<string>();

/** Mark an expansion school playable: its cards join CARD_DEFS and it may be chosen when its expansion is on. */
export function readyExpansionSchool(school: string) {
  if (READY_EXPANSION_SCHOOLS.has(school)) return;
  READY_EXPANSION_SCHOOLS.add(school);
  for (const c of EXPANSION_CARDS) if (c.school === school) CARD_DEFS[c.id] = c;
}

/** Schools a match may choose from besides White Cantrip: the base six, plus the ready schools of its expansions. */
export function selectableSchools(expansions?: readonly ExpansionId[]): string[] {
  const extra = (expansions ?? []).flatMap((e) => (EXPANSIONS[e] ?? []).filter((x) => READY_EXPANSION_SCHOOLS.has(x)));
  return [...SELECTABLE_SCHOOLS, ...extra];
}

export const SECTORS: SectorData[] = (sectorsJson as unknown as { sectors: SectorData[] }).sectors;

export const COLORS = ['red', 'blue', 'green', 'yellow', 'purple'] as const;
