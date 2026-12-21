// The in-browser match host (specs/017-offline-play, docs/architecture/offline.md): the same MatchHost the server
// runs, in a Web Worker. Each client connects with a MessagePort and speaks the WebSocket protocol as JSON text.
// The AI's searches run here too, off the page's thread. Matches and guests are kept in IndexedDB (offline/db.ts):
// one autosave per mode (vs AI, pass-and-play), and every finished match's replay.
import { m, INTERPRETER, PACK_SCHEMA, validatePack, type CustomCard, type CustomPack } from '@wizwar/engine';
import { LocalHub, MatchHost, type HostPacks, type StoredGuest } from '@wizwar/host';
import { listDrafts } from '../workshop/drafts';
import { DRAFTS_CODE } from './mode';
import { loadHostSchools } from './hostSchools';
import { dbAll, dbGet } from './db';
import { makeSaveStore, type OfflineSave } from './saveStore';

export type { OfflineMode, OfflineSave } from './saveStore';
export { modeOf } from './saveStore';

/** What the page sends the worker itself (not a client's port). */
export type HostControl = { type: 'connect'; version: string };

let host: MatchHost | null = null;
let starting: Promise<MatchHost> | null = null;
const hub = new LocalHub(() => host!);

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
  const { store, keepOutdated } = makeSaveStore(saves, guests, () => host!);
  host = new MatchHost({ send: hub.send, version, store, packs: draftPacks, openSeatsAreAi: true });
  keepOutdated(host);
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
