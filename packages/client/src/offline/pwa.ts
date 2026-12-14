// The installable app (specs/017-offline-play): registers the service worker (src/sw.ts), offers its updates on a
// menu, and the install prompt (Chrome, Edge, Android) or the Add to Home Screen hint (iOS, which has no prompt).
import { useSyncExternalStore } from 'react';
import { noteUpdateReload } from '../appUpdate';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const SW_OPT_IN = 'wizwar.sw';
let waiting: ServiceWorker | null = null;
let installEvent: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));

/**
 * Browser automation (Playwright, safaridriver) gets no service worker unless it asks with ?sw (remembered for the
 * session's later pages): the e2e suites that mock the network need every request to reach them.
 */
function wanted(): boolean {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return false;
  if (new URLSearchParams(location.search).has('sw')) sessionStorage.setItem(SW_OPT_IN, '1');
  return !navigator.webdriver || sessionStorage.getItem(SW_OPT_IN) === '1';
}

function watch(reg: ServiceWorkerRegistration) {
  const note = (w: ServiceWorker | null) => {
    // a first install isn't an update: only a new worker waiting behind one that controls this page is
    if (w && navigator.serviceWorker.controller) {
      waiting = w;
      changed();
    }
  };
  note(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w?.addEventListener('statechange', () => w.state === 'installed' && note(w));
  });
}

/** Register the service worker once the page has loaded (never in dev). */
export function registerServiceWorker() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as InstallPromptEvent;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    installed = true;
    changed();
  });
  if (!wanted()) return;
  const go = () => void navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(watch, () => undefined);
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
}

/** True when the page is controlled by the service worker (the shell is cached). */
export const swActive = () => 'serviceWorker' in navigator && !!navigator.serviceWorker.controller;

/** A new version is downloaded and waits for a reload. */
export const useUpdateWaiting = () =>
  useSyncExternalStore(
    subscribe,
    () => !!waiting,
    () => false,
  );

/** Reload into the newest version: a waiting service worker takes over first. */
export async function reloadForUpdate() {
  noteUpdateReload();
  // the new worker may have installed without this page seeing it (wiz-war-up9h): ask the registration too
  const w =
    waiting ??
    (await navigator.serviceWorker?.getRegistration().then(
      (r) => r?.waiting ?? null,
      () => null,
    )) ??
    null;
  if (!w || !navigator.serviceWorker) return location.reload();
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  w.postMessage({ type: 'SKIP_WAITING' });
  // never stay stuck: reload anyway if the worker doesn't take over
  setTimeout(() => location.reload(), 3000);
}

/** Running as the installed app (home screen, standalone window). */
export const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** iPhone and iPad Safari: no install prompt, Share → Add to Home Screen instead. */
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export type InstallState = 'installed' | 'prompt' | 'ios' | 'none';

export function installState(): InstallState {
  if (installed || standalone()) return 'installed';
  if (installEvent) return 'prompt';
  if (isIos()) return 'ios';
  return 'none';
}

export const useInstallState = () => useSyncExternalStore(subscribe, installState, () => 'none' as InstallState);

/** Show the browser's install prompt (only when installState() is 'prompt'). */
export async function promptInstall(): Promise<boolean> {
  const e = installEvent;
  if (!e) return false;
  installEvent = null;
  await e.prompt();
  const { outcome } = await e.userChoice;
  if (outcome === 'accepted') installed = true;
  changed();
  return outcome === 'accepted';
}

/** navigator.onLine, kept current (false: certainly offline; true: maybe online). */
export const useOnline = () =>
  useSyncExternalStore(
    (f) => {
      window.addEventListener('online', f);
      window.addEventListener('offline', f);
      return () => {
        window.removeEventListener('online', f);
        window.removeEventListener('offline', f);
      };
    },
    () => navigator.onLine,
    () => true,
  );
