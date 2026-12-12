// Host parity (specs/017-offline-play, OF-1.4): the shared MatchHost with no observer (as the in-browser host runs it)
// and the server's MatchManager must send every player the identical message stream for the golden games, the
// restore fixtures and a scripted new game. The clock, ids and the AI's time budget are made deterministic.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listActions } from '@wizwar/engine';
import { dispatch, LocalHub, MatchHost, MemoryStore, type HostOptions, type ServerMessage, type StoredGuest, type StoredMatch } from '../src/index.js';
import { MatchManager } from '../../server/src/match.js';

const SERVER_TEST = join(__dirname, '..', '..', 'server', 'test', 'fixtures');
const T0 = 1_800_000_000_000;

/** A deterministic clock: timers run in deadline order when the test steps it. */
class FakeClock {
  t = T0;
  private seq = 0;
  private timers = new Map<number, { at: number; fn: () => void; n: number }>();
  now = () => this.t;
  schedule = (fn: () => void, ms: number) => {
    const id = ++this.seq;
    this.timers.set(id, { at: this.t + ms, fn, n: id });
    return id;
  };
  cancel = (h: unknown) => void this.timers.delete(h as number);
  /** run the next timer; false when none is left */
  step(): boolean {
    const next = [...this.timers.entries()].sort((a, b) => a[1].at - b[1].at || a[1].n - b[1].n)[0];
    if (!next) return false;
    this.timers.delete(next[0]);
    this.t = Math.max(this.t, next[1].at);
    next[1].fn();
    return true;
  }
}

type Out = { to: string; msg: ServerMessage }[];
type Make = (o: HostOptions) => MatchHost;
const makers: [string, Make][] = [
  ['server', (o) => new MatchManager(o)],
  ['shared host', (o) => new MatchHost(o)],
];

/** Same ids and the same AI search in both runs: randomUUID counts up, and the AI's clock stands still. */
function deterministic() {
  let n = 0;
  vi.spyOn(crypto, 'randomUUID').mockImplementation(
    () => `${(++n).toString(16).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}` as `${string}-${string}-${string}-${string}-${string}`,
  );
  vi.spyOn(performance, 'now').mockReturnValue(0);
}
afterEach(() => vi.restoreAllMocks());

function guestsFor(rec: StoredMatch): StoredGuest[] {
  return rec.seats.flatMap((s) => (s.kind === 'human' ? [{ id: s.guestId, token: `tok-${s.guestId}`, name: s.name, matchId: rec.id, lastSeen: T0, tokenIssuedAt: T0 }] : []));
}

/** Restore `rec`, bring every seated player back, and let up to `steps` timers run (AI moves, clocks, timeouts). */
function runRestore(make: Make, rec: StoredMatch, steps = 30): Out {
  deterministic();
  const out: Out = [];
  const clock = new FakeClock();
  const store = new MemoryStore();
  store.matches.set(rec.id, structuredClone(rec));
  store.guests = guestsFor(rec);
  const host = make({ send: (to, msg) => out.push({ to, msg: structuredClone(msg) }), store, now: clock.now, schedule: clock.schedule, cancel: clock.cancel, aiDelay: 10 });
  for (const g of store.guests) {
    const { guest } = host.authenticate(g.token, undefined);
    host.greet(guest);
    host.tableReady(guest.id, rec.id);
  }
  for (let i = 0; i < steps && clock.step(); i++);
  host.shutdown();
  vi.restoreAllMocks();
  return out;
}

/** A new game: two humans and an AI, played to the end (humans take their last legal action) or `limit` moves. */
function runScripted(make: Make, limit = 120): Out {
  deterministic();
  const out: Out = [];
  const clock = new FakeClock();
  const host = make({ send: (to, msg) => out.push({ to, msg: structuredClone(msg) }), now: clock.now, schedule: clock.schedule, cancel: clock.cancel, aiDelay: 10 });
  const a = host.authenticate(undefined, 'Ana').guest;
  const b = host.authenticate(undefined, 'Bo').guest;
  host.greet(a);
  host.greet(b);
  const m = host.create(a.id, { maxPlayers: 3, aiFill: 'casual', turnSeconds: 60, responseSeconds: 20 });
  host.join(b.id, m.id);
  host.start(a.id, m.id, 'parity-seed');
  host.tableReady(a.id, m.id);
  host.tableReady(b.id, m.id);
  const ids = [a.id, b.id];
  for (let i = 0; i < limit && m.status === 'playing'; i++) {
    const pid = host.actor(m);
    const idx = Number(pid?.slice(1));
    const seat = m.seats[idx];
    if (seat?.kind === 'human' && ids.includes(seat.guestId) && i % 5 !== 4) {
      const acts = listActions(m.state!, pid!);
      host.action(seat.guestId, m.id, acts[acts.length - 1].action);
    } else if (!clock.step()) break; // AI moves, and every fifth human decision times out
  }
  host.shutdown();
  vi.restoreAllMocks();
  return out;
}

function expectSame(run: (make: Make) => Out) {
  const [server, shared] = makers.map(([, make]) => run(make));
  expect(server.length).toBeGreaterThan(0);
  expect(JSON.stringify(shared)).toBe(JSON.stringify(server));
}

const golden: StoredMatch[] = (JSON.parse(readFileSync(join(SERVER_TEST, 'golden', 'index.json'), 'utf8')) as { file: string; kind: string }[])
  .filter((e) => e.kind === 'match')
  .map((e) => JSON.parse(readFileSync(join(SERVER_TEST, 'golden', e.file), 'utf8')));
const stored: [string, StoredMatch][] = readdirSync(join(SERVER_TEST, 'stored'))
  .filter((f) => /^match-.*\.json$/.test(f))
  .map((f) => [f, JSON.parse(readFileSync(join(SERVER_TEST, 'stored', f), 'utf8'))]);

describe('host parity: server and shared host send the same messages', () => {
  it('has fixtures to compare', () => {
    expect(golden.length).toBeGreaterThan(5);
    expect(stored.length).toBeGreaterThan(5);
  });
  for (const rec of golden) it(`golden ${rec.id} (${rec.status}, ${rec.actions.length} actions)`, () => expectSame((make) => runRestore(make, rec)));
  for (const [f, rec] of stored) it(`restore fixture ${f}`, () => expectSame((make) => runRestore(make, rec)));
  it('a scripted new game with humans, an AI seat, clocks and timeouts', () => expectSame((make) => runScripted(make)));
});

/**
 * The in-browser host's connection layer (LocalHub: JSON text in and out, as over a MessageChannel) against the
 * server's manager called the way server.ts calls it, for the same scripted messages.
 */
function runMessages(local: boolean, limit = 80): string[] {
  deterministic();
  const clock = new FakeClock();
  const out: string[] = [];
  const opts = { now: clock.now, schedule: clock.schedule, cancel: clock.cancel, aiDelay: 10 };
  let send: (who: number, msg: Record<string, unknown>) => void;
  let host: MatchHost;
  if (local) {
    const hub = new LocalHub(() => host);
    host = new MatchHost({ ...opts, send: hub.send });
    const peers = [0, 1].map((i) => hub.connect((text) => out.push(`${i} ${text}`)));
    send = (who, msg) => peers[who].receive(JSON.stringify(msg));
  } else {
    const who = new Map<string, number>();
    host = new MatchManager({ ...opts, send: (to, msg) => out.push(`${who.get(to)} ${JSON.stringify(msg)}`) });
    const ids: string[] = [];
    send = (i, msg) => {
      if (msg.t === 'auth') {
        const { guest } = host.authenticate(undefined, String(msg.name));
        guest.protocol = msg.protocol as number;
        ids[i] = guest.id;
        who.set(guest.id, i);
        host.greet(guest);
      } else
        try {
          dispatch(host, ids[i], msg as { t: string });
        } catch (e) {
          const err = e as { message: string; msg?: unknown };
          out.push(`${i} ${JSON.stringify({ t: 'error', message: err.message, ...(err.msg ? { msg: err.msg } : {}) })}`);
        }
    };
  }
  send(0, { t: 'auth', name: 'Ana', protocol: 4 });
  send(1, { t: 'auth', name: 'Bo', protocol: 4 });
  send(0, { t: 'create', settings: { maxPlayers: 3, aiFill: 'tactical', expansions: ['malefic-curses'] } });
  const m = [...host.matches.values()][0];
  send(1, { t: 'join', matchId: m.id });
  send(1, { t: 'start', matchId: m.id }); // not the host: an error
  send(0, { t: 'configure', matchId: m.id, patch: { settings: { victoryPoints: 3 } } });
  send(0, { t: 'start', matchId: m.id });
  send(0, { t: 'ready', matchId: m.id });
  send(1, { t: 'ready', matchId: m.id });
  for (let i = 0; i < limit && m.status === 'playing'; i++) {
    const pid = host.actor(m)!;
    const seat = m.seats[Number(pid.slice(1))];
    if (seat.kind === 'human') {
      const acts = listActions(m.state!, pid);
      send(Number(pid.slice(1)), { t: 'action', matchId: m.id, action: acts[i % acts.length].action });
    } else if (!clock.step()) break;
  }
  send(1, { t: 'leave' });
  host.shutdown();
  vi.restoreAllMocks();
  return out;
}

describe('host parity: local connections', () => {
  it('LocalHub sends what the server sends for the same messages', () => {
    const server = runMessages(false);
    expect(server.length).toBeGreaterThan(50);
    expect(runMessages(true)).toEqual(server);
  });
});
