// Every expansion school's rules code for the in-browser match host (wiz-war-a06e, docs/architecture/offline.md): a
// local match may use any expansion, the Grimoire, the 9th edition deck, Custom Spellbook schools or a custom pack's
// mechanics, and the engine refuses to build a match whose school code is not in ("expansion code not loaded").
// The host awaits this before it takes a client's first message, so no create, start or resume can come earlier.
import { PLAYABLE_EXPANSION_SCHOOLS, READY_EXPANSION_SCHOOLS } from '@wizwar/engine/src/schools.js';

export const HOST_SCHOOL_LOADERS: Record<string, () => Promise<unknown>> = {
  Hexcraft: () => import('@wizwar/engine/src/expansions/schools/hexcraft.js'),
  Chaos: () => import('@wizwar/engine/src/expansions/schools/chaos.js'),
  Necromancy: () => import('@wizwar/engine/src/expansions/schools/necromancy.js'),
  Mythology: () => import('@wizwar/engine/src/expansions/schools/mythology.js'),
  Totem: () => import('@wizwar/engine/src/expansions/schools/totem.js'),
  Draconic: () => import('@wizwar/engine/src/expansions/schools/draconic.js'),
  Grimoire: () => import('@wizwar/engine/src/expansions/schools/grimoire.js'),
};

let all: Promise<void> | undefined;
/** Load every school once; rejects (and may be retried) if a chunk fails or a school did not register. */
export function loadHostSchools(): Promise<void> {
  all ??= Promise.all(Object.values(HOST_SCHOOL_LOADERS).map((load) => load()))
    .then(() => {
      const missing = [...PLAYABLE_EXPANSION_SCHOOLS, 'Grimoire'].filter((x) => !READY_EXPANSION_SCHOOLS.has(x));
      if (missing.length) throw new Error(`expansion code not loaded: ${missing.join(', ')}`);
    })
    .catch((e) => {
      all = undefined;
      throw e;
    });
  return all;
}
