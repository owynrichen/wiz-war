// The in-browser match host (specs/017-offline-play, docs/architecture/offline.md): the same MatchHost the server
// runs, in a Web Worker. Each client connects with a MessagePort and speaks the WebSocket protocol as JSON text.
// The AI's searches run here too, off the page's thread. Matches and guests are kept in IndexedDB (offline/db.ts):
// one autosave per mode (vs AI, pass-and-play), and every finished match's replay.
import { m, INTERPRETER, PACK_SCHEMA, validatePack, type CustomCard, type CustomPack } from '@wizwar/engine';
import { LocalHub, MatchHost, matchConfig, type HostPacks, type MatchStore, type StoredGuest, type StoredMatch } from '@wizwar/host';
import { listDrafts } from '../workshop/drafts';
import { DRAFTS_CODE } from './mode';
import { loadHostSchools } from './hostSchools';
import { dbAll, dbDelete, dbGet, dbPut } from './db';

/** What the page sends the worker itself (not a client's port). */
export type HostControl = { type: 'connect'; version: string };

/** A saved match: the server's record format, and which autosave slot it fills. */
export type OfflineSave = StoredMatch & { mode: OfflineMode };
export type OfflineMode = 'ai' | 'hotseat';
export const modeOf = (rec: Pick<StoredMatch, 'seats'>): OfflineMode => (rec.seats.filter((s) => s.kind === 'human').length > 1 ? 'hotseat' : 'ai');

let host: MatchHost | null = null;
let starting: Promise<MatchHost> | null = null;
const hub = new LocalHub(() => host!);
// writes go one after another, in the order the host made them
let writes: Promise<unknown> = Promise.resolve();
const write = (f: () => Promise<unknown>) => (writes = writes.then(f, f).catch(() => undefined));

/**
 * The Card Workshop's drafts as a card pack (decision 7: drafts against the AI offline), under the fixed code
 * DRAFTS_CODE: every draft that passes the same checks a published pack does, read again for each new connection.
 */
let drafts: CustomPack | null = null;
async function loadDrafts() {
  const cards = (await listDrafts().catch(() => [])).map((d) => d.card).filter((c: CustomCard) => validatePack(packOf([c])).length === 0);
  drafts = cards.length ? packOf(cards.slice(0, 40)) : null;
}
const packOf = (cards: CustomCard[]): CustomPack => ({ schema: PACK_SCHEMA, interpreter: INTERPRETER, name: 'Workshop', description: '', look: cards[0]?.look?.school ?? 'Thaumaturgy', cards });
const draftPacks: HostPacks = {
  get: (code) => (code === DRAFTS_CODE && drafts ? { ...drafts, code, author: { name: '', aid: '' }, createdAt: 0, warnings: [] } : null),
  record: (code) => (code === DRAFTS_CODE && drafts ? { hash: `drafts-${drafts.cards.map((c) => c.id).join('.')}` } : undefined),
  usedBy: () => undefined,
};

async function start(version: string): Promise<MatchHost> {
  await loadHostSchools();
  const [saves, guests] = await Promise.all([dbAll<OfflineSave>('saves'), dbGet<StoredGuest[]>('settings', 'guests')]);
  const store: MatchStore = {
    load: () => ({ matches: saves.map(({ mode: _mode, ...rec }) => rec), guests: guests ?? [] }),
    saveMatch: (rec) => {
      const mode = modeOf(rec);
      write(async () => {
        // one autosave per mode: the newest match replaces the last one
        for (const old of await dbAll<OfflineSave>('saves')) if (old.mode === mode && old.id !== rec.id) await dbDelete('saves', old.id);
        await dbPut('saves', { ...structuredClone(rec), mode });
        if (rec.status === 'finished') await dbPut('replays', { ...host!.replayFor(rec.id), mode, savedAt: Date.now() });
      });
    },
    saveGuests: (list) => void write(() => dbPut('settings', structuredClone(list), 'guests')),
  };
  host = new MatchHost({ send: hub.send, version, store, packs: draftPacks, openSeatsAreAi: true });
  // a save this build can't continue (the rules changed since): kept as a replay, which plays up to where they differ
  for (const rec of saves)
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
  return host;
}

self.onmessage = async (e: MessageEvent<HostControl>) => {
  if (e.data?.type !== 'connect' || !e.ports[0]) return;
  const port = e.ports[0];
  // every school's code is in before the host exists, so no create, start or resume can run without it (wiz-war-a06e)
  try {
    await Promise.all([(starting ??= start(e.data.version).catch((err) => ((starting = null), Promise.reject(err)))), loadDrafts()]);
  } catch (err) {
    // no host: open the port anyway and answer every message with the cause, which the page shows and logs
    const detail = err instanceof Error ? err.message : String(err);
    port.onmessage = () => port.postMessage(JSON.stringify({ t: 'error', message: `Something went wrong: ${detail}`, msg: m('server.local-fault', { detail }) }));
    port.postMessage({ type: 'open' });
    return;
  }
  const session = hub.connect((text) => port.postMessage(text));
  port.onmessage = (ev: MessageEvent<unknown>) => {
    if (typeof ev.data === 'string') session.receive(ev.data);
    else if ((ev.data as { type?: string })?.type === 'close') {
      session.close();
      port.close();
    }
  };
  port.postMessage({ type: 'open' });
};
