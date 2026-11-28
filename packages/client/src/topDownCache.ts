// Cache of the 2D board's top-down model renders (wiz-war-8ew.31.8): object URLs in memory for this page,
// PNG blobs in IndexedDB across sessions. Keys hold the model URL, whose ?v= is the model's revision, so a
// changed model renders afresh. No three.js here: the renderer (topDown.ts) loads only on a cache miss.
import type { TopDownRequest } from './topDown';

/** Key for a request: the same piece in the same state is rendered once. */
export function topDownKey(req: TopDownRequest): string {
  return JSON.stringify([req.url, req.extent, req.turn ?? 0, req.tilt ?? 0, req.tint, req.glow, req.parts, req.stage ?? 0, req.swing ?? 0, !!req.sealed, req.size ?? 256]);
}

const urls = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

const DB = 'wizwar-topdown';
const STORE = 'images';
/** drop entries not used for this long, so old model revisions don't pile up */
const MAX_AGE_MS = 30 * 24 * 3600 * 1000;
let db: Promise<IDBDatabase | null> | null = null;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((ok, fail) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}

function openDb(): Promise<IDBDatabase | null> {
  if (!db)
    db = new Promise<IDBDatabase | null>((ok) => {
      if (typeof indexedDB === 'undefined') return ok(null);
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => {
        ok(r.result);
        void prune(r.result);
      };
      r.onerror = () => ok(null);
      r.onblocked = () => ok(null);
    });
  return db;
}

async function prune(d: IDBDatabase) {
  try {
    const store = d.transaction(STORE, 'readwrite').objectStore(STORE);
    const keys = (await req(store.getAllKeys())) as string[];
    const rows = (await req(store.getAll())) as { at: number }[];
    const now = Date.now();
    const tx = d.transaction(STORE, 'readwrite').objectStore(STORE);
    rows.forEach((row, i) => now - (row?.at ?? 0) > MAX_AGE_MS && tx.delete(keys[i]));
  } catch {
    // a cache: nothing to do if it can't be tidied
  }
}

async function stored(key: string): Promise<Blob | null> {
  try {
    const d = await openDb();
    if (!d) return null;
    const row = (await req(d.transaction(STORE).objectStore(STORE).get(key))) as { blob: Blob; at: number } | undefined;
    return row?.blob ?? null;
  } catch {
    return null;
  }
}

async function store(key: string, blob: Blob) {
  try {
    const d = await openDb();
    d?.transaction(STORE, 'readwrite').objectStore(STORE).put({ blob, at: Date.now() }, key);
  } catch {
    // private browsing or quota: the render still shows, it just isn't kept
  }
}

/** The image URL for this request if it is already in memory (drawn at once, with no fade). */
export function cachedTopDown(req: TopDownRequest): string | null {
  return urls.get(topDownKey(req)) ?? null;
}

/** An image URL of the piece seen from above: from memory, IndexedDB, or rendered (lowest `priority` first). */
export function topDown(req: TopDownRequest, priority = 0): Promise<string> {
  const key = topDownKey(req);
  const hit = urls.get(key);
  if (hit) return Promise.resolve(hit);
  let p = pending.get(key);
  if (!p) {
    p = (async () => {
      let blob = await stored(key);
      if (!blob) {
        blob = await (await import('./topDown')).renderTopDown(req, priority);
        void store(key, blob);
      }
      const url = URL.createObjectURL(blob);
      urls.set(key, url);
      return url;
    })();
    p.catch(() => pending.delete(key));
    pending.set(key, p);
  }
  return p;
}
