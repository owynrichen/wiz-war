// Each expansion school's rules code loads on demand (wiz-war-pjh.5): only for a match, replay or sandbox that uses
// that school, and for the Library and rules (all of them). The client bundles the engine core (vite alias); this adds
// the rest, one chunk per school (engine-hexcraft, engine-mythology, ...), each bringing its expansion's shared code
// (engine-malefic: the hexes; engine-bestial: the creature system).
// subpath import: the first screen must not pull in the rules engine or the card data (vite.config.ts manualChunks)
import { EXPANSIONS, EXPANSION_IDS, PLAYABLE_EXPANSION_SCHOOLS, READY_EXPANSION_SCHOOLS } from '@wizwar/engine/src/schools.js';
import type { ExpansionId } from '@wizwar/engine/src/types.js';
import { registerMessages } from './i18n';

type Loaded = { SCHOOL: string; EXPANSION_MESSAGES?: Record<string, string> };
const SCHOOL_LOADERS: Record<string, () => Promise<Loaded>> = {
  Hexcraft: () => import('@wizwar/engine/src/expansions/schools/hexcraft.js'),
  Chaos: () => import('@wizwar/engine/src/expansions/schools/chaos.js'),
  Necromancy: () => import('@wizwar/engine/src/expansions/schools/necromancy.js'),
  Mythology: () => import('@wizwar/engine/src/expansions/schools/mythology.js'),
  Totem: () => import('@wizwar/engine/src/expansions/schools/totem.js'),
  Draconic: () => import('@wizwar/engine/src/expansions/schools/draconic.js'),
  Grimoire: () => import('@wizwar/engine/src/expansions/schools/grimoire.js'),
};
const loading = new Map<string, Promise<unknown>>();

/** The built schools of these expansions. */
export const schoolsOf = (ids: readonly ExpansionId[]) => ids.flatMap((id) => (EXPANSIONS[id] ?? []).filter((x) => PLAYABLE_EXPANSION_SCHOOLS.includes(x)));
const expansionSchools = (schools: readonly string[]) => schools.filter((x) => x in SCHOOL_LOADERS);

/** Whether these schools' code is in (base schools always are). */
export const schoolsLoaded = (schools: readonly string[]) => expansionSchools(schools).every((x) => READY_EXPANSION_SCHOOLS.has(x) && loading.has(x));

/** Load these schools' code once (base schools need none); resolves when their cards and rules are registered. The
 * engine runs their hooks in a fixed order whichever arrives first (addHook, readyExpansionSchool). */
export function ensureSchools(schools: readonly string[]): Promise<void> {
  return Promise.all(
    expansionSchools(schools).map((x) => {
      let p = loading.get(x);
      if (!p) loading.set(x, (p = SCHOOL_LOADERS[x]().then((m) => m.EXPANSION_MESSAGES && registerMessages(m.EXPANSION_MESSAGES))));
      return p;
    }),
  ).then(() => undefined);
}

/** Whether these expansions' code is in, every school of them (default: every expansion). */
export const expansionsLoaded = (ids: readonly ExpansionId[] = EXPANSION_IDS) => schoolsLoaded(schoolsOf(ids));

/** Load every school of these expansions (default: every expansion: the Library, rules and card checks). */
export const ensureExpansions = (ids: readonly ExpansionId[] = EXPANSION_IDS) => ensureSchools(schoolsOf(ids));

/** The schools a player-made card's expansion steps need (wiz-war-pjh.5, wiz-war-hyq5): createHex Hexcraft's hexes;
 * summon the creature system and the creatures (Mythology's and the Drake); the Grimoire steps the Grimoire's rules. */
const PACK_SCHOOLS: Partial<Record<ExpansionId, string[]>> = { 'malefic-curses': ['Hexcraft'], 'bestial-forces': ['Mythology', 'Draconic'], 'classic-grimoire': ['Grimoire'] };
export const packSchools = (ids: readonly ExpansionId[]): string[] => ids.flatMap((id) => PACK_SCHOOLS[id] ?? []);
