// Offline adversity (spec 021 WS5, docs/perf/adversarial-offline-2026-12-20.md): full or failing storage, and saves made
// by other builds, against the real IndexedDB code (fake-indexeddb) and the real match host.
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RULES_VERSION } from '@wizwar/engine';
import { MatchHost, type StoredMatch } from '@wizwar/host';
import { dbAll, dbGet, dbPut } from '../src/offline/db';
import { downloadPack, QuotaError, packRecords } from '../src/offline/packs';
import { makeSaveStore, modeOf, type OfflineSave } from '../src/offline/saveStore';

const FIXTURES = join(__dirname, '..', '..', 'server', 'test', 'fixtures', 'stored');
const fixtures: [string, StoredMatch][] = readdirSync(FIXTURES)
  .filter((f) => /^match-.*\.json$/.test(f))
  .map((f) => [f, JSON.parse(readFileSync(join(FIXTURES, f), 'utf8'))]);

const clear = async () => {
  for (const s of ['saves', 'replays', 'packs', 'settings', 'outbox'] as const) {
    const db = await (await import('../src/offline/db')).openDb();
    await new Promise<void>((ok) => {
      const tx = db!.transaction(s, 'readwrite');
      tx.objectStore(s).clear();
      tx.oncomplete = () => ok();
    });
  }
};
beforeEach(clear);
afterEach(() => vi.restoreAllMocks());

/** The way a full disk shows in a browser: the request succeeds, then the transaction aborts when it commits. */
function failCommits() {
  const put = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...a: [unknown, IDBValidKey?]) {
    const req = put.apply(this, a);
    req.addEventListener('success', () => this.transaction.abort());
    return req;
  });
}

const hostOf = (store: ReturnType<typeof makeSaveStore>['store']) => new MatchHost({ send: () => undefined, schedule: () => 0, cancel: () => undefined, store, aiDelay: 10 });
const asSave = (rec: StoredMatch): OfflineSave => ({ ...structuredClone(rec), mode: modeOf(rec) });
function open(saves: OfflineSave[]) {
  const ref: { host?: MatchHost } = {};
  const s = makeSaveStore(saves, undefined, () => ref.host!);
  const host = (ref.host = hostOf(s.store));
  s.keepOutdated(host);
  return { host, ...s };
}

describe('storage under pressure', () => {
  it('a write that the browser aborts at commit is an error, not a silent success', async () => {
    failCommits();
    await expect(dbPut('saves', { id: 'a' })).rejects.toThrow();
    vi.restoreAllMocks();
    expect(await dbAll('saves')).toEqual([]);
    await dbPut('saves', { id: 'a' });
    expect(await dbGet('saves', 'a')).toEqual({ id: 'a' });
  });

  it('an autosave that cannot be written is reported, later saves still go through, the match goes on', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { host, store, flush } = open([]);
    const g = host.authenticate(undefined, 'Ana').guest;
    failCommits();
    const m = host.create(g.id, { maxPlayers: 2, aiFill: 'casual' });
    host.start(g.id, m.id, 1);
    await flush();
    expect(err).toHaveBeenCalledWith(expect.stringContaining('offline save failed'));
    expect(m.status).toBe('playing');
    vi.restoreAllMocks();
    store.saveMatch({ ...structuredClone(fixtures[0][1]), id: 'later' });
    await flush();
    expect((await dbAll<OfflineSave>('saves')).map((s) => s.id)).toContain('later');
  });
});

describe('packs under pressure', () => {
  const pack = { id: 'music', bytes: 80, files: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ url: `/assets/m${n}.webm`, bytes: 10 })) };
  const stores = new Map<string, Map<string, Response>>();
  beforeEach(() => {
    stores.clear();
    vi.stubGlobal('caches', {
      keys: async () => [...stores.keys()],
      delete: async (n: string) => stores.delete(n),
      open: async (n: string) => {
        const c = stores.get(n) ?? new Map<string, Response>();
        stores.set(n, c);
        return { match: async (u: string) => c.get(u), put: async (u: string, r: Response) => void c.set(u, r) };
      },
    });
    vi.stubGlobal('navigator', { storage: undefined });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('a quota error on the third file removes the partial pack and keeps the release that was there', async () => {
    await dbPut('packs', { id: 'music', release: 'old', status: 'complete', bytes: 30, files: 3 });
    stores.set('wizwar-pack-music-old', new Map());
    let n = 0;
    vi.stubGlobal('fetch', async () => {
      if (++n === 3) throw new DOMException('full', 'QuotaExceededError');
      return new Response('x');
    });
    await expect(downloadPack(pack, 'new', () => undefined)).rejects.toBeInstanceOf(QuotaError);
    expect([...stores.keys()]).toEqual(['wizwar-pack-music-old']);
    expect((await packRecords()).map((p) => [p.id, p.release, p.status])).toEqual([['music', 'old', 'complete']]);
  });

  it('a record that cannot be written leaves no cache behind', async () => {
    failCommits();
    vi.stubGlobal('fetch', async () => new Response('x'));
    await expect(downloadPack(pack, 'new', () => undefined)).rejects.toThrow();
    vi.restoreAllMocks();
    expect(stores.size).toBe(0);
    expect(await packRecords()).toEqual([]);
  });

  it('a cancelled download leaves no pack and no record', async () => {
    const ac = new AbortController();
    vi.stubGlobal('fetch', async () => {
      ac.abort();
      return new Response('x');
    });
    await expect(downloadPack(pack, 'new', () => undefined, ac.signal)).rejects.toThrow();
    expect(stores.size).toBe(0);
    expect(await packRecords()).toEqual([]);
  });
});

describe('saves made by other builds', () => {
  for (const [f, rec] of fixtures)
    it(`resumes ${f} (store v${rec.version}, rules ${rec.rulesVersion ?? 1}, now ${RULES_VERSION}) and keeps its save`, async () => {
      const save = asSave({ ...rec, version: 2, appVersion: rec.appVersion ?? 'old', rulesVersion: rec.rulesVersion ?? 1 });
      await dbPut('saves', save);
      const { host, flush } = open(await dbAll<OfflineSave>('saves'));
      await flush();
      expect(host.matches.has(rec.id)).toBe(true);
      expect(await dbGet('saves', rec.id)).toBeTruthy();
      expect((await dbAll('replays')).length).toBe(0);
      host.shutdown();
    });

  it('a save from a newer build is left alone: not replayed, not turned into a replay, not deleted', async () => {
    const rec = asSave({ ...fixtures[0][1], version: 2, appVersion: 'newer', rulesVersion: RULES_VERSION + 1 });
    await dbPut('saves', rec);
    const { host, flush } = open(await dbAll<OfflineSave>('saves'));
    await flush();
    expect(host.matches.has(rec.id)).toBe(false);
    expect(await dbGet('saves', rec.id)).toBeTruthy();
    expect(await dbAll('replays')).toEqual([]);
  });

  it('a save this build cannot replay becomes an outdated replay and the save is dropped', async () => {
    const rec = asSave({ ...fixtures.find(([f]) => f === 'match-v2.json')![1] });
    rec.actions = [...rec.actions.slice(0, 3), { playerId: 'nobody', action: { type: 'endTurn' } as never }];
    await dbPut('saves', rec);
    const { host, flush } = open(await dbAll<OfflineSave>('saves'));
    await flush();
    expect(host.matches.has(rec.id)).toBe(false);
    expect(await dbGet('saves', rec.id)).toBeUndefined();
    expect((await dbAll<{ id: string; outdated: boolean }>('replays')).map((r) => [r.id, r.outdated])).toEqual([[rec.id, true]]);
  });

  it('a v1 record (before the store recorded versions) is migrated, not refused', async () => {
    const v1 = JSON.parse(readFileSync(join(FIXTURES, 'match-v1.json'), 'utf8'));
    await dbPut('saves', { ...v1, mode: modeOf(v1) });
    const { host } = open(await dbAll<OfflineSave>('saves'));
    expect(host.matches.has(v1.id)).toBe(true);
    host.shutdown();
  });
});
