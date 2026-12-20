// Regression tests for findings of the WS3 protocol fuzzer (spec 021, tools/protocol-fuzz.ts).
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { MatchManager } from '../src/match.js';
import { scrub } from '../src/clientErrors.js';
import { ReportStore } from '../src/reports.js';
import { MemoryStore } from '../src/store.js';
import { ReplayPool } from '../src/offlineReplay.js';
import { startServer } from '../src/server.js';

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const SETTINGS = { name: 'Ghost', maxPlayers: 2, side: 'A', schools: null, victoryPoints: 2, reconnectSeconds: 5, disconnectPolicy: 'ai', responseSeconds: 5, turnSeconds: 0, aiFill: 'casual' };

describe('wiz-war-nhll.3.1: a socket that authenticates as another guest', () => {
  it('takes the first guest offline, so its lobby match is abandoned when the socket closes', async () => {
    const srv = await startServer(0, { limits: { newGuestsPerMinute: 100, matchCreatesPerMinute: 100 }, aiWorkers: 0 });
    try {
      const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
      await new Promise((ok) => ws.once('open', ok));
      for (let i = 0; i < 3; i++) {
        ws.send(JSON.stringify({ t: 'auth', name: `g${i}`, protocol: 6 }));
        await sleep(30);
        ws.send(JSON.stringify({ t: 'create', settings: SETTINGS }));
        await sleep(30);
      }
      // switching guests left the first two with no socket: their lobbies are gone already, the last goes on close
      expect(srv.manager.matches.size).toBe(1);
      ws.close();
      await sleep(200);
      expect(srv.manager.matches.size).toBe(0);
    } finally {
      await srv.close();
    }
  });
});

describe('wiz-war-nhll.3.2: a plain resume does not rewrite the guest list', () => {
  it('saves for a new guest, a rename and a rotated token, and for lastSeen at most once a minute', () => {
    let saves = 0;
    const store = new MemoryStore();
    const save = store.saveGuests.bind(store);
    store.saveGuests = (g) => (saves++, save(g));
    let now = 1_000_000_000_000;
    const m = new MatchManager({ send: () => {}, store, now: () => now, tokenRotateMs: 10 ** 12 });
    const first = m.authenticate(undefined, 'Ann');
    expect(first.status).toBe('new');
    expect(saves).toBe(1);
    for (let i = 0; i < 500; i++) m.authenticate(first.guest.token, 'Ann');
    expect(saves).toBe(1);
    m.authenticate(first.guest.token, 'Bea');
    expect(saves).toBe(2);
    now += 61_000;
    m.authenticate(first.guest.token, 'Bea');
    expect(saves).toBe(3);
    expect(store.load().guests.find((g) => g.id === first.guest.id)?.lastSeen).toBe(now);
  });
});

describe('wiz-war-nhll.3.3: the replay pool when no worker can start', () => {
  it('answers `unavailable` instead of leaving the request open', async () => {
    // a V8 flag in execArgv makes `new Worker` throw (the fuzzer's own server child hit this by accident)
    process.execArgv.push('--expose-gc');
    try {
      const pool = new ReplayPool({ size: 1 });
      const r = await Promise.race([pool.replay('k', {}, 'm'), sleep(2000).then(() => 'hung')]);
      expect(r).toEqual({ kind: 'unavailable' });
      await pool.close();
    } finally {
      process.execArgv.pop();
    }
  });
});

describe('wiz-war-nhll.3.4: guests nobody can return as', () => {
  it('are dropped when a new guest arrives, unless set up, online or seated', () => {
    const DAY = 86_400_000;
    let now = 10 * DAY * 100;
    const online = new Set<string>();
    const m = new MatchManager({ send: () => {}, store: new MemoryStore(), now: () => now, isOnline: (id) => online.has(id), tokenTtlMs: 30 * DAY });
    const plain = m.authenticate(undefined, 'Plain').guest;
    const styled = m.authenticate(undefined, 'Styled').guest;
    styled.look = { skin: 1 } as never;
    const away = m.authenticate(undefined, 'Away').guest;
    online.add(away.id);
    now += 8 * DAY;
    m.authenticate(undefined, 'Trigger');
    expect(m.guests.has(plain.id)).toBe(false);
    expect(m.guests.has(styled.id)).toBe(true);
    expect(m.guests.has(away.id)).toBe(true);
    expect(m.authenticate(plain.token, 'Plain').status).toBe('unknown');
    now += 31 * DAY;
    online.clear();
    m.authenticate(undefined, 'Trigger 2');
    expect(m.guests.has(styled.id)).toBe(false);
    expect(m.guests.has(away.id)).toBe(false);
  });
});

describe('wiz-war-nhll.3.5: spectators per match', () => {
  it('are capped, and a spectator who is already in may rejoin', () => {
    const m = new MatchManager({ send: () => {}, store: new MemoryStore(), maxSpectators: 2 });
    const host = m.authenticate(undefined, 'Host').guest;
    const match = m.create(host.id, { maxPlayers: 2, aiFill: 'casual' });
    m.start(host.id, match.id);
    const watchers = [1, 2, 3].map((i) => m.authenticate(undefined, `W${i}`).guest);
    m.join(watchers[0].id, match.id);
    m.join(watchers[1].id, match.id);
    expect(() => m.join(watchers[2].id, match.id)).toThrow(/too many spectators/);
    expect(() => m.join(watchers[0].id, match.id)).not.toThrow();
    expect(match.spectators.size).toBe(2);
  });
});

describe('wiz-war-nhll.3.6: scrubbing hostile text', () => {
  const hostile = ['x'.repeat(200_000), '1'.repeat(200_000), '-'.repeat(200_000), '.'.repeat(200_000), 'http://'.repeat(30_000), 'a1'.repeat(100_000)];
  it('takes milliseconds, not seconds, on long runs (the e-mail pattern was quadratic)', () => {
    for (const text of hostile) {
      const t = performance.now();
      scrub(text);
      expect(performance.now() - t).toBeLessThan(1000);
    }
  });
  it('still removes e-mail addresses, query strings and ids', () => {
    expect(scrub('mail ann.b+x@example.co.uk now')).toBe('mail <email> now');
    expect(scrub('see https://x.test/a/b?token=abc#frag.')).toBe('see https://x.test/a/b');
    expect(scrub('g-0123abcd 0123abcd-0123-0123-0123-0123456789ab')).toBe('<guest> <uuid>');
  });
  it('does not stall the server for a report whose text is megabytes long', async () => {
    const srv = await startServer(0, { reports: new ReportStore(mkdtempSync(join(tmpdir(), 'wz-rep-')), { retentionDays: 1, maxReports: 10, maxBytes: 10 ** 7 }), aiWorkers: 0 });
    try {
      const body = JSON.stringify({ category: 'other', description: 'A'.repeat(3_000_000), logs: [{ t: 1, level: 'INFO', body: 'b'.repeat(100_000) }] });
      const t = Date.now();
      const r = await fetch(`http://127.0.0.1:${srv.port}/api/reports`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      expect(r.status).toBe(201);
      expect(Date.now() - t).toBeLessThan(3000);
    } finally {
      await srv.close();
    }
  });
});

describe('wiz-war-nhll.3.7: the last view sent to a guest', () => {
  it('is dropped when the guest disconnects or leaves, and when the match is forgotten', () => {
    const m = new MatchManager({ send: () => {}, store: new MemoryStore(), aiDelay: 10 ** 9 });
    const views = () => (m as unknown as { sentViews: Map<string, unknown> }).sentViews;
    const host = m.authenticate(undefined, 'Host').guest;
    host.protocol = 5;
    const match = m.create(host.id, { maxPlayers: 2, aiFill: 'casual' });
    m.start(host.id, match.id);
    const [a, b] = [1, 2].map((i) => {
      const g = m.authenticate(undefined, `W${i}`).guest;
      g.protocol = 5;
      m.join(g.id, match.id);
      return g;
    });
    expect([...views().keys()].sort()).toEqual([host.id, a.id, b.id].sort());
    m.disconnect(a.id);
    m.leave(b.id);
    expect([...views().keys()]).toEqual([host.id]);
    m.disconnect(host.id);
    expect(views().size).toBe(0);
  });
});
