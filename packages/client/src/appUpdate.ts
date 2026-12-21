// A tab left open across a deploy (wiz-war-ew3u): notice the new build from the welcome message, a light
// /api/version poll and failed code-chunk loads, and offer one "The game was updated, please reload" prompt at a safe
// point (menus, or a match between this player's turns). Matches resume after the reload through the reconnect.
import { useSyncExternalStore } from 'react';
import { CLIENT_VERSION } from './version';
import { count, warn } from './telemetry';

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

/**
 * A lazy code chunk failed to load. Only a chunk the server really no longer has is a deploy: with the network down
 * (a flap, a tunnel, airplane mode) the same failure says nothing about the build, and "Wiz-War was updated" in the
 * middle of a match would be false and can't wait (wiz-war-nhll.5.6).
 */
export async function noteChunkFailure(err?: unknown) {
  const url = chunkUrl(err);
  if (await chunkReallyGone(url)) mark('chunk', url);
}

/** The server answers, and either has no such file or answers a chunk URL with something that isn't code. */
export async function chunkReallyGone(url?: string, ask: typeof fetch = (...a) => fetch(...a)): Promise<boolean> {
  try {
    // Safari's message names no file: then only that the server is reachable
    if (!url) return (await ask('/api/version', { cache: 'no-store' })).ok;
    const r = await ask(url, { method: 'HEAD', cache: 'no-store' });
    return (!r.ok && r.status < 500) || /text\/html/i.test(r.headers.get('content-type') ?? '');
  } catch {
    return false;
  }
}

/** The module or stylesheet URL in a chunk-load error message, if it names one. */
export const chunkUrl = (err: unknown) => /(https?:\/\/\S+|\/static\/\S+)/.exec(String((err as Error | undefined)?.message ?? err ?? ''))?.[1]?.replace(/[)'"]+$/, '');

/** sessionStorage key: the build and reason the last update reload was for (wiz-war-up9h). */
export const RELOAD_KEY = 'wizwar.updateReload';
interface ReloadNote {
  version: string;
  reason: UpdateReason;
  chunk?: string;
}
let lastChunk: string | undefined;

/**
 * The reload this page came from was for the same reason on the same build: reloading didn't help (a stale shell, or a
 * chunk really missing), so prompting again would only loop.
 */
export function reloadDidNotHelp(r: UpdateReason, chunk: string | undefined, note: string | null): boolean {
  if (!note) return false;
  try {
    const n = JSON.parse(note) as ReloadNote;
    return n.version === CLIENT_VERSION && n.reason === r && (r !== 'chunk' || n.chunk === chunk);
  } catch {
    return false;
  }
}

const session = () => {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
};

/** Remember what this update reload is for (call just before reloading). */
export function noteUpdateReload() {
  if (!reason) return;
  const note: ReloadNote = { version: CLIENT_VERSION, reason, ...(lastChunk ? { chunk: lastChunk } : {}) };
  session()?.setItem(RELOAD_KEY, JSON.stringify(note));
}

function mark(r: UpdateReason, chunk?: string) {
  if (reason === 'chunk' || reason === r) return;
  const attrs = { reason: r, chunk: chunk ?? '', client: CLIENT_VERSION };
  if (reloadDidNotHelp(r, chunk, session()?.getItem(RELOAD_KEY) ?? null)) {
    count('app.update_loop', 1, { reason: r });
    warn('app.update-loop', `update reload didn't change the build (${r}${chunk ? ` ${chunk}` : ''})`, attrs);
    return;
  }
  count('app.update_prompt', 1, { reason: r });
  warn('app.update', `update prompt: ${r}${chunk ? ` ${chunk}` : ''}`, attrs);
  lastChunk = chunk;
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
    void noteChunkFailure((ev as Event & { payload?: unknown }).payload);
  });
  window.addEventListener('unhandledrejection', (ev) => isChunkError(ev.reason) && void noteChunkFailure(ev.reason));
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
