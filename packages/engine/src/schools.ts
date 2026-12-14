// The schools and expansions by name, without any card data: the client's first screen (lobby, waiting room) needs
// these, the card data loads with the game (wiz-war-pjh.5). Re-exported by data.ts.
import type { ExpansionId } from './types.js';

export const BASE_SCHOOLS = ['White Cantrip', 'Alchemy', 'Conjuring', 'Elemental', 'Mentalism', 'Mutation', 'Thaumaturgy'] as const;

/** Schools a match may choose from besides White Cantrip (always included). */
export const SELECTABLE_SCHOOLS = BASE_SCHOOLS.filter((s) => s !== 'White Cantrip');

/** Expansions and their schools, in the order the lobby shows them (specs/013-malefic-curses, 014-bestial-forces). */
export const EXPANSIONS: Record<ExpansionId, readonly string[]> = {
  'malefic-curses': ['Hexcraft', 'Chaos', 'Necromancy'],
  'bestial-forces': ['Draconic', 'Totem', 'Mythology'],
  // specs/019-classic-grimoire: one school; offered in the lobby once it is playable (PLAYABLE_EXPANSION_SCHOOLS)
  'classic-grimoire': ['Grimoire'],
};
export const EXPANSION_IDS = Object.keys(EXPANSIONS) as ExpansionId[];

/** Expansion schools whose every card is implemented (a school's code marks it ready when it loads). */
export const READY_EXPANSION_SCHOOLS = new Set<string>();

/** Expansion schools whose code is built (it may not be loaded yet in the client: wiz-war-pjh.5), in the order Node
 * loads them (expansions/index.ts): the order their cards join the deck and their hooks run, however the client loads
 * them (`readyExpansionSchool`, `addHook`). Loading expansions/index.ts readies exactly these (expansionLoading.test.ts). */
export const PLAYABLE_EXPANSION_SCHOOLS: readonly string[] = ['Hexcraft', 'Chaos', 'Necromancy', 'Mythology', 'Totem', 'Draconic', 'Grimoire'];

/** The expansion a school belongs to (null: a base school). */
export function expansionOf(school: string): ExpansionId | null {
  return EXPANSION_IDS.find((e) => EXPANSIONS[e].includes(school)) ?? null;
}

/** Schools a match may choose from besides White Cantrip: the base six, plus the built schools of its expansions. */
export function selectableSchools(expansions?: readonly ExpansionId[]): string[] {
  const extra = (expansions ?? []).flatMap((e) => (EXPANSIONS[e] ?? []).filter((x) => PLAYABLE_EXPANSION_SCHOOLS.includes(x)));
  return [...SELECTABLE_SCHOOLS, ...extra];
}
