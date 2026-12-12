// The offline database (specs/017-offline-play, docs/architecture/offline.md#local-storage-indexeddb-wizwar-offline):
// saves, replays, packs, offline settings and the outbox, in IndexedDB. Used by the page and the host worker alike.

export const DB_NAME = 'wizwar-offline';
export const DB_VERSION = 1;
export type StoreName = 'saves' | 'replays' | 'packs' | 'settings' | 'outbox';

let opening: Promise<IDBDatabase | null> | null = null;

/** The database, created or upgraded on first use; null where IndexedDB is missing or refused (private modes). */
export function openDb(): Promise<IDBDatabase | null> {
  return (opening ??= new Promise((ok) => {
    if (typeof indexedDB === 'undefined') return ok(null);
    let r: IDBOpenDBRequest;
    try {
      r = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      return ok(null);
    }
    r.onupgradeneeded = (e) => {
      const db = r.result;
      // version 1: the first schema (a later version adds its steps after this one: `if (e.oldVersion < 2) ...`)
      if (e.oldVersion < 1) {
        db.createObjectStore('saves', { keyPath: 'id' });
        db.createObjectStore('replays', { keyPath: 'id' });
        db.createObjectStore('packs', { keyPath: 'id' });
        db.createObjectStore('settings');
        db.createObjectStore('outbox', { autoIncrement: true });
      }
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ok(null);
    r.onblocked = () => ok(null);
  }));
}

const done = <T>(req: IDBRequest<T>) => new Promise<T>((ok, fail) => ((req.onsuccess = () => ok(req.result)), (req.onerror = () => fail(req.error))));

export async function dbGet<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDb();
  return db ? done(db.transaction(store).objectStore(store).get(key) as IDBRequest<T | undefined>) : undefined;
}

export async function dbAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDb();
  return db ? done(db.transaction(store).objectStore(store).getAll() as IDBRequest<T[]>) : [];
}

/** Put a value (stores with a key path take it from the value; others need `key`). */
export async function dbPut(store: StoreName, value: unknown, key?: IDBValidKey): Promise<void> {
  const db = await openDb();
  if (db) await done(db.transaction(store, 'readwrite').objectStore(store).put(value, key));
}

export async function dbDelete(store: StoreName, key: IDBValidKey): Promise<void> {
  const db = await openDb();
  if (db) await done(db.transaction(store, 'readwrite').objectStore(store).delete(key));
}

/** Every key and value of a store (the outbox: auto-increment keys). */
export async function dbEntries<T>(store: StoreName): Promise<[IDBValidKey, T][]> {
  const db = await openDb();
  if (!db) return [];
  const os = db.transaction(store).objectStore(store);
  const [keys, values] = await Promise.all([done(os.getAllKeys()), done(os.getAll() as IDBRequest<T[]>)]);
  return keys.map((k, i) => [k, values[i]]);
}
