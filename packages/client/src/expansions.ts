// Each expansion's rules code loads on demand (wiz-war-pjh.5): only for a match, replay or sandbox that uses that
// expansion, and for the Library and rules (all of them). The client bundles the engine core (vite alias); this adds the
// rest, one chunk per expansion (engine-malefic, engine-bestial).
// subpath import: the first screen must not pull in the rules engine (vite.config.ts manualChunks)
import { EXPANSIONS, EXPANSION_IDS, PLAYABLE_EXPANSION_SCHOOLS, READY_EXPANSION_SCHOOLS } from '@wizwar/engine/src/data.js';
import type { ExpansionId } from '@wizwar/engine/src/types.js';
import { registerMessages } from './i18n';

const LOADERS: Record<ExpansionId, () => Promise<unknown>> = {
  'malefic-curses': () => import('@wizwar/engine/src/expansions/malefic.js'),
  'bestial-forces': () => import('@wizwar/engine/src/expansions/bestial.js').then((x) => registerMessages(x.EXPANSION_MESSAGES)),
};
const loading = new Map<ExpansionId, Promise<unknown>>();

const ready = (id: ExpansionId) =>
  (EXPANSIONS[id] ?? []).filter((x) => PLAYABLE_EXPANSION_SCHOOLS.includes(x)).every((x) => READY_EXPANSION_SCHOOLS.has(x)) && (id !== 'bestial-forces' || loading.has(id));

/** Whether these expansions' code is in (default: every expansion). */
export const expansionsLoaded = (ids: readonly ExpansionId[] = EXPANSION_IDS) => ids.every(ready);

/** Load these expansions' code once (default: every expansion); resolves when their cards and rules are registered. */
export function ensureExpansions(ids: readonly ExpansionId[] = EXPANSION_IDS): Promise<void> {
  return Promise.all(
    ids.map((id) => {
      let p = loading.get(id);
      if (!p) loading.set(id, (p = LOADERS[id]()));
      return p;
    }),
  ).then(() => undefined);
}
