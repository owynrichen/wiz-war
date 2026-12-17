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

const isNetwork = (e: unknown) => /fetch|network|load|import|module/i.test(e instanceof Error ? `${e.name} ${e.message}` : String(e));
/** The chunk URLs this worker has requested for a school, best effort (a failed dynamic import rarely names its URL). */
function chunkUrls(school: string): string[] {
  try {
    return performance
      .getEntriesByType('resource')
      .map((r) => r.name)
      .filter((u) => u.toLowerCase().includes(school.toLowerCase()));
  } catch {
    return [];
  }
}

/** Load one school's chunk, retrying once after a network error; a failure names the school, the chunk and the cause. */
async function loadOne(school: string, load: () => Promise<unknown>): Promise<void> {
  try {
    await load().catch((e) => (isNetwork(e) ? load() : Promise.reject(e)));
  } catch (e) {
    const cause = e instanceof Error ? e.message : String(e);
    const urls = [...new Set(chunkUrls(school))];
    const text = `school code failed to load: ${school} (${urls.join(', ') || 'chunk URL unknown'}; worker ${globalThis.location?.href ?? '?'}): ${cause}`;
    console.error(text, e);
    throw new Error(text, { cause: e });
  }
}

let all: Promise<void> | undefined;
/** Load every school once; rejects (and may be retried) if a chunk fails or a school did not register. */
export function loadHostSchools(): Promise<void> {
  all ??= Promise.all(Object.entries(HOST_SCHOOL_LOADERS).map(([school, load]) => loadOne(school, load)))
    .then(() => {
      const missing = [...PLAYABLE_EXPANSION_SCHOOLS, 'Grimoire'].filter((x) => !READY_EXPANSION_SCHOOLS.has(x));
      if (missing.length) {
        const text = `school code loaded but not registered: ${missing.join(', ')}`;
        console.error(text);
        throw new Error(text);
      }
    })
    .catch((e) => {
      all = undefined;
      throw e;
    });
  return all;
}
