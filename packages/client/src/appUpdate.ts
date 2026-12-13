// A tab left open across a deploy (wiz-war-ew3u): notice the new build from the welcome message, a light
// /api/version poll and failed code-chunk loads, and offer one "The game was updated, please reload" prompt at a safe
// point (menus, or a match between this player's turns). Matches resume after the reload through the reconnect.
import { useSyncExternalStore } from 'react';
import { CLIENT_VERSION } from './version';

export type UpdateReason = 'server' | 'chunk';

let reason: UpdateReason | null = null;
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));

/** Only a deployed build compares versions (dev and test builds are 'dev'). */
const comparable = (served: string | null | undefined): served is string => !import.meta.env.DEV && CLIENT_VERSION !== 'dev' && !!served && served !== 'dev';

/** The server now serves a different client build than this one. */
export function noteServedClient(served: string | null | undefined) {
  if (comparable(served) && served !== CLIENT_VERSION) mark('server');
}

/** A lazy code chunk of this build is gone from the server (it was replaced by a deploy). */
export function noteChunkFailure() {
  mark('chunk');
}

function mark(r: UpdateReason) {
  if (reason === 'chunk' || reason === r) return;
  reason = r;
  listeners.forEach((f) => f());
  // the installed app: fetch the new service worker now, so the reload goes straight to the new build (offline/pwa.ts)
  void navigator.serviceWorker?.getRegistration().then(
    (reg) => reg?.update().catch(() => undefined),
    () => undefined,
  );
}

export const updateReason = () => reason;
export const useUpdateReason = () =>
  useSyncExternalStore(
    subscribe,
    () => reason,
    () => null,
  );

/** A module-load failure message (Chrome, Firefox, Safari), from a dynamic import or a CSS preload. */
export const isChunkError = (err: unknown) =>
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(
    String((err as Error | undefined)?.message ?? err ?? ''),
  );

/**
 * Listen for chunk-load failures and poll /api/version (every `everyMs`, and whenever the tab comes back into view).
 * Offline play has no server to ask: pass poll=false.
 */
export function watchForUpdates({ poll = true, everyMs = 5 * 60_000 }: { poll?: boolean; everyMs?: number } = {}) {
  window.addEventListener('vite:preloadError', (ev) => {
    // Vite would rethrow it as an uncaught error: the prompt handles it instead
    ev.preventDefault();
    noteChunkFailure();
  });
  window.addEventListener('unhandledrejection', (ev) => isChunkError(ev.reason) && noteChunkFailure());
  if (!poll || import.meta.env.DEV || CLIENT_VERSION === 'dev') return;
  let last = 0;
  const check = () => {
    if (reason || Date.now() - last < 60_000) return;
    last = Date.now();
    fetch('/api/version', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((v: { client?: string } | null) => noteServedClient(v?.client))
      .catch(() => undefined);
  };
  setInterval(check, everyMs);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
}

/**
 * A safe point to interrupt: not in a match, or in one while nobody waits on this player (not their turn, no
 * decision of theirs pending). A lost chunk can't wait: the screen that needed it can't open.
 */
export function promptNow(r: UpdateReason | null, game: { inGame: boolean; myMove: boolean }): boolean {
  if (!r) return false;
  return r === 'chunk' || !game.inGame || !game.myMove;
}
