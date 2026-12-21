// The service worker (specs/017-offline-play, docs/architecture/offline.md#service-worker-and-caching): the app shell
// precached for offline play, downloaded packs served from their caches, and the network for everything else.
// Built by vite-plugin-pwa (Workbox injectManifest): `self.__WB_MANIFEST` is the build's shell file list.
import { cleanupOutdatedCaches, precacheAndRoute, matchPrecache } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { createPartialResponse } from 'workbox-range-requests';
import { CHUNK_CACHE, PACK_CACHE_PREFIX } from './offline/cacheNames';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };

// pages: the network when there is one (an update shows at once), else the shell from the precache. API URLs opened
// in a tab (a published replay, a report file) are left to the network: never kept in the pages cache (WS6)
const pages = new NetworkFirst({ cacheName: 'wizwar-pages', networkTimeoutSeconds: 4 });
registerRoute(
  new NavigationRoute(
    async (opts) => {
      try {
        const r = await pages.handle(opts);
        if (r) return r;
      } catch {
        // offline: fall through to the shell
      }
      return (await matchPrecache('/index.html')) ?? Response.error();
    },
    { denylist: [/^\/api\//, /^\/ws/, /^\/metrics/] },
  ),
);

cleanupOutdatedCaches();
// hashed /static/* files are immutable; index.html and the root files carry the build's revision. Registered after the
// pages route: the first matching route wins, and the precache's own match for `/` would serve this worker's old
// index.html on every navigation until the new worker takes over, so a reload never reached a new build (wiz-war-up9h)
precacheAndRoute(self.__WB_MANIFEST, { ignoreURLParametersMatching: [/.*/] });

// lazy chunks left out of the precache (Workshop, Library, rules, 3D board...): hashed, so cache-first once fetched; the
// offline download stores them ahead of time in the same cache. Old builds' files age out.
const chunks = new CacheFirst({ cacheName: CHUNK_CACHE, plugins: [new ExpirationPlugin({ maxEntries: 200, purgeOnQuotaError: true })] });
registerRoute(
  ({ url, request }) => url.origin === self.location.origin && url.pathname.startsWith('/static/') && request.method === 'GET',
  // offline and not stored yet: a plain network error (the import fails and the page copes), not a rejected respondWith
  // that WebKit logs as a console error for every chunk (wiz-war-nhll.5.7)
  async (opts) => (await chunks.handle(opts).catch(() => undefined)) ?? Response.error(),
);

/**
 * A downloaded pack's copy of an asset: the exact URL (its `?v=` revision too), or with `anyRevision` the same file
 * from another release (offline, an out-of-date pack beats no picture).
 */
async function fromPacks(req: Request, anyRevision = false): Promise<Response | undefined> {
  for (const name of await caches.keys()) {
    if (!name.startsWith(PACK_CACHE_PREFIX)) continue;
    const hit = await (await caches.open(name)).match(req, { ignoreSearch: anyRevision });
    if (hit) return hit;
  }
  return undefined;
}

// art, audio and models: a downloaded pack's copy first (they are versioned, so it's the same file), else the network
registerRoute(
  ({ url, request }) => url.origin === self.location.origin && url.pathname.startsWith('/assets/') && request.method === 'GET',
  // offline and not downloaded: a plain network error (the page shows its fallback), not a rejected respondWith
  async ({ request }) => {
    const hit = (await fromPacks(request)) ?? (await fetch(request).catch(() => fromPacks(request, true)));
    if (!hit) return Response.error();
    // audio and video elements ask for byte ranges (Safari won't play a whole-file answer): cut the cached file
    return request.headers.has('range') && hit.status === 200 && hit.type !== 'opaque' ? createPartialResponse(request, hit) : hit;
  },
);

// the version file: the network, else what the shell was built with
registerRoute(({ url }) => url.origin === self.location.origin && url.pathname === '/version.json', new NetworkFirst({ cacheName: 'wizwar-pages', networkTimeoutSeconds: 4 }));

// an update waits until the page asks (on a menu, never mid-game: offline/pwa.ts)
self.addEventListener('message', (e) => {
  if ((e.data as { type?: string })?.type === 'SKIP_WAITING') void self.skipWaiting();
});
