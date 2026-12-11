// The expansion schools' rules code loads on demand (wiz-war-pjh.5): only for a match, replay or sandbox that uses an
// expansion, and for the Library. The client bundles the engine core (vite alias); this adds the rest.
// subpath import: the first screen must not pull in the rules engine (vite.config.ts manualChunks)
import { PLAYABLE_EXPANSION_SCHOOLS, READY_EXPANSION_SCHOOLS } from '@wizwar/engine/src/data.js';
import { registerMessages } from './i18n';

let loading: Promise<void> | null = null;

/** Whether the expansion code is in (every built school ready). */
export const expansionsLoaded = () => PLAYABLE_EXPANSION_SCHOOLS.every((x) => READY_EXPANSION_SCHOOLS.has(x));

/** Load the expansion code once; resolves when its cards and rules are registered. */
export function ensureExpansions(): Promise<void> {
  if (expansionsLoaded()) return Promise.resolve();
  loading ??= import('@wizwar/engine/src/expansions/index.js').then((x) => registerMessages(x.EXPANSION_MESSAGES));
  return loading;
}
