// Offline packs on this device (specs/017-offline-play, docs/architecture/offline.md#offline-packs): the list from
// the server, downloads into Cache Storage with progress, the storage estimate and persistence, and which packs are
// out of date. The service worker (src/sw.ts) answers the game's requests from these caches.
import { CHUNK_CACHE, PACK_CACHE_PREFIX } from './cacheNames';
import { dbAll, dbDelete, dbPut } from './db';

export interface PackFile {
  url: string;
  bytes: number;
  format?: 'webm' | 'm4a';
}
export interface PackInfo {
  id: string;
  bytes: number;
  files: PackFile[];
}
export interface PackList {
  release: string;
  packs: PackInfo[];
}
/** A pack's record in IndexedDB (`packs` store). */
export interface PackRecord {
  id: string;
  release: string;
  status: 'complete' | 'partial';
  bytes: number;
  files: number;
  completedAt?: number;
}

export const cacheName = (id: string, release: string) => `${PACK_CACHE_PREFIX}${id}-${release}`;

/** The sound format this browser plays (the audio engine's own choice): the other one is never downloaded. */
function audioFormat(): string | null {
  if (typeof Audio === 'undefined') return null;
  const a = new Audio();
  // the audio engine's order of preference (audio/engine.ts FORMATS), for the two formats the packs carry
  if (a.canPlayType('audio/webm; codecs="opus"') !== '') return 'webm';
  if (a.canPlayType('audio/mp4; codecs="mp4a.40.2"') !== '') return 'm4a';
  return null;
}

/** The files this device needs from a pack: one format per sound. */
export function filesFor(pack: PackInfo, format = audioFormat()): PackFile[] {
  return pack.files.filter((f) => !f.format || !format || f.format === format);
}
export const sizeOf = (pack: PackInfo) => filesFor(pack).reduce((n, f) => n + f.bytes, 0);

export async function fetchPackList(): Promise<PackList> {
  const r = await fetch('/api/offline/packs', { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export const packRecords = () => dbAll<PackRecord>('packs');

/** How much this site stores and may store (bytes), where the browser says. */
export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  const e = await navigator.storage?.estimate?.().catch(() => null);
  return e?.quota ? { usage: e.usage ?? 0, quota: e.quota } : null;
}

/** Ask the browser to keep this site's data under storage pressure (granted more readily to installed apps). */
export const requestPersist = () => navigator.storage?.persist?.().catch(() => false) ?? Promise.resolve(false);

export class QuotaError extends Error {
  constructor(public needed: number) {
    super('quota');
  }
}

/** The lazy chunks the service worker doesn't precache (3D board, Library, Workshop...), stored for offline play. */
export async function cacheLazyChunks(signal?: AbortSignal): Promise<void> {
  const list = await fetch('/static/lazy-chunks.json', { cache: 'no-store', signal });
  if (!list.ok) throw new Error(`HTTP ${list.status} /static/lazy-chunks.json`);
  const urls = (await list.json()) as string[];
  const cache = await caches.open(CHUNK_CACHE);
  let next = 0;
  const worker = async () => {
    while (next < urls.length) {
      const u = urls[next++];
      if (await cache.match(u)) continue;
      const r = await fetch(u, { signal });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${u}`);
      await cache.put(u, r);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

/**
 * Download one pack into its cache, a few files at a time; `onProgress(bytesDone, bytesTotal)`. Files already in the
 * cache are kept (a stopped download picks up where it was). Any failure, or `signal` aborting, removes the partial
 * pack. On success the pack's older releases are deleted.
 */
export async function downloadPack(pack: PackInfo, release: string, onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<void> {
  const files = filesFor(pack);
  const total = files.reduce((n, f) => n + f.bytes, 0);
  const est = await storageEstimate();
  if (est && est.quota - est.usage < total) throw new QuotaError(total - (est.quota - est.usage));
  const name = cacheName(pack.id, release);
  const prior = (await packRecords()).find((r) => r.id === pack.id);
  let done = 0;
  let next = 0;
  onProgress(0, total);
  try {
    const cache = await caches.open(name);
    await dbPut('packs', { id: pack.id, release, status: 'partial', bytes: total, files: files.length } satisfies PackRecord);
    const worker = async () => {
      while (next < files.length) {
        if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
        const f = files[next++];
        if (!(await cache.match(f.url))) {
          const r = await fetch(f.url, { signal });
          if (!r.ok) throw new Error(`HTTP ${r.status} ${f.url}`);
          await cache.put(f.url, r);
        }
        done += f.bytes;
        onProgress(done, total);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (pack.id === 'core') await cacheLazyChunks(signal);
    await dbPut('packs', { id: pack.id, release, status: 'complete', bytes: total, files: files.length, completedAt: Date.now() } satisfies PackRecord);
  } catch (e) {
    await caches.delete(name);
    // an older release's cache is still there and still served: its record stays, or it could never be removed or updated
    if (prior && prior.release !== release) await dbPut('packs', prior).catch(() => undefined);
    else await dbDelete('packs', pack.id).catch(() => undefined);
    if ((e as DOMException)?.name === 'QuotaExceededError') throw new QuotaError(total);
    throw e;
  }
  for (const k of await caches.keys()) if (k.startsWith(`${PACK_CACHE_PREFIX}${pack.id}-`) && k !== name) await caches.delete(k);
}

/** Remove a downloaded pack. */
export async function removePack(id: string): Promise<void> {
  if (id === 'core') await caches.delete(CHUNK_CACHE);
  for (const k of await caches.keys()) if (k.startsWith(`${PACK_CACHE_PREFIX}${id}-`)) await caches.delete(k);
  await dbDelete('packs', id);
}

/**
 * Packs recorded as downloaded whose cache is gone (iOS clears a site's storage after a week unused unless it is
 * installed; storage pressure elsewhere): they are forgotten so the player is offered them again.
 */
export async function missingPacks(): Promise<PackRecord[]> {
  if (typeof caches === 'undefined') return [];
  const names = new Set(await caches.keys());
  const gone = (await packRecords()).filter((p) => p.status === 'complete' && !names.has(cacheName(p.id, p.release)));
  for (const p of gone) await dbDelete('packs', p.id);
  return gone;
}
