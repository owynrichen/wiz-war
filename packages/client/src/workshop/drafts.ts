// The Card Workshop's drafts (specs/012-card-creator US1): kept in this browser's IndexedDB, never sent anywhere.
// Without IndexedDB (private mode, tests) they live in memory for the session.
import type { CustomCard } from '@wizwar/engine';

export interface Draft {
  card: CustomCard;
  updatedAt: number;
}

const DB = 'wizwar-workshop';
const STORE = 'drafts';
const memory = new Map<string, Draft>();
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
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
      r.onblocked = () => ok(null);
    });
  return db;
}

/** Every draft, most recently edited first. */
export async function listDrafts(): Promise<Draft[]> {
  const d = await openDb();
  const rows = d ? ((await req(d.transaction(STORE).objectStore(STORE).getAll())) as Draft[]) : [...memory.values()];
  return rows.filter((r) => r?.card?.id).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveDraft(card: CustomCard, now = Date.now()): Promise<Draft> {
  const draft = { card: structuredClone(card), updatedAt: now };
  const d = await openDb();
  if (d) await req(d.transaction(STORE, 'readwrite').objectStore(STORE).put(draft, card.id));
  else memory.set(card.id, draft);
  return draft;
}

export async function deleteDraft(id: string): Promise<void> {
  const d = await openDb();
  if (d) await req(d.transaction(STORE, 'readwrite').objectStore(STORE).delete(id));
  else memory.delete(id);
}
