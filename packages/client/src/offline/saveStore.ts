// The in-browser host's match store (docs/architecture/offline.md#local-storage-indexeddb-wizwar-offline), apart from the
// worker so it can be tested: saves and guests in IndexedDB, one autosave per mode, and what becomes of a save this
// build can't continue.
import { isFromNewerVersion, matchConfig, migrateStoredMatch, type MatchHost, type MatchStore, type StoredGuest, type StoredMatch } from '@wizwar/host';
import { dbAll, dbDelete, dbPut } from './db';

/** A saved match: the server's record format, and which autosave slot it fills. */
export type OfflineSave = StoredMatch & { mode: OfflineMode };
export type OfflineMode = 'ai' | 'hotseat';
export const modeOf = (rec: Pick<StoredMatch, 'seats'>): OfflineMode => (rec.seats.filter((s) => s.kind === 'human').length > 1 ? 'hotseat' : 'ai');

/** Called when a write to IndexedDB fails (a full disk): the match goes on in memory, but the autosave is lost. */
export const reportSaveFailure = (e: unknown) => console.error(`offline save failed: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);

export function makeSaveStore(saves: OfflineSave[], guests: StoredGuest[] | undefined, getHost: () => MatchHost) {
  // writes go one after another, in the order the host made them; a failed one is reported, never swallowed
  let writes: Promise<unknown> = Promise.resolve();
  const write = (f: () => Promise<unknown>) =>
    (writes = writes.then(f, f).then(undefined, (e) => {
      reportSaveFailure(e);
    }));
  // a save written by a newer build (another tab, or this tab after a rollback) is not this build's to replay or drop
  const usable = saves.filter((s) => !isFromNewerVersion(s));
  const store: MatchStore = {
    load: () => ({ matches: usable.map(({ mode: _mode, ...rec }) => migrateStoredMatch(rec)), guests: guests ?? [] }),
    saveMatch: (rec) => {
      const mode = modeOf(rec);
      write(async () => {
        // one autosave per mode: the newest match replaces the last one
        for (const old of await dbAll<OfflineSave>('saves')) if (old.mode === mode && old.id !== rec.id) await dbDelete('saves', old.id);
        await dbPut('saves', { ...structuredClone(rec), mode });
        if (rec.status === 'finished') await dbPut('replays', { ...getHost().replayFor(rec.id), mode, savedAt: Date.now() });
      });
    },
    saveGuests: (list) => void write(() => dbPut('settings', structuredClone(list), 'guests')),
  };
  /** Saves this build couldn't continue (the rules changed since): kept as a replay, which plays up to where they differ. */
  const keepOutdated = (host: MatchHost) => {
    for (const rec of usable)
      if (!host.matches.has(rec.id))
        write(async () => {
          await dbPut('replays', {
            format: 'wizwar-replay',
            version: 1,
            id: rec.id,
            name: rec.settings.name,
            serverVersion: rec.appVersion,
            rulesVersion: rec.rulesVersion,
            createdAt: rec.createdAt,
            config: matchConfig(rec.id, rec.settings, rec.seats, rec.seed, rec.customCards),
            seats: rec.seats.map((x, i) => ({ playerId: `s${i}`, name: x.kind === 'open' ? '?' : x.name, kind: x.kind === 'ai' ? 'ai' : 'human', ...(x.kind === 'ai' ? { style: x.style } : {}) })),
            actions: rec.actions,
            winner: null,
            mode: rec.mode,
            savedAt: Date.now(),
            outdated: true,
          });
          await dbDelete('saves', rec.id);
        });
  };
  return { store, keepOutdated, flush: () => writes };
}
