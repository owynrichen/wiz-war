import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { clientErrorAttributes, scrub } from '../src/clientErrors.js';
import { MatchManager } from '../src/match.js';
import { startServer } from '../src/server.js';
import { MemoryStore } from '../src/store.js';
import { initTelemetry, securityEvent, type JsonLogRecord } from '../src/telemetry.js';

function capture() {
  const lines: JsonLogRecord[] = [];
  initTelemetry({ version: '9.9.9', write: (l) => lines.push(JSON.parse(l)) });
  return lines;
}

function open(url: string) {
  const ws = new WebSocket(url);
  const msgs: any[] = [];
  ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
  const ready = new Promise<void>((ok, bad) => {
    ws.on('open', () => ok());
    ws.on('error', bad);
  });
  return { ws, msgs, ready };
}
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const until = async (f: () => boolean) => {
  for (let i = 0; i < 100 && !f(); i++) await wait(10);
};

describe('guest tokens (wiz-war-aiv)', () => {
  const clock = () => {
    let t = 1_000_000;
    return { now: () => t, advance: (ms: number) => (t += ms) };
  };

  it('rotates old tokens, keeps the previous one for a grace period, then drops it', () => {
    const c = clock();
    const m = new MatchManager({ send: () => {}, now: c.now, tokenRotateMs: 1000, tokenGraceMs: 100 });
    const { guest, status } = m.authenticate(undefined, 'Ann');
    expect(status).toBe('new');
    const first = guest.token;
    c.advance(500);
    expect(m.authenticate(first, undefined).status).toBe('ok');
    c.advance(1001);
    const r = m.authenticate(first, undefined);
    expect(r.status).toBe('rotated');
    expect(r.guest.id).toBe(guest.id);
    expect(r.guest.token).not.toBe(first);
    expect(m.hasToken(first)).toBe(true); // grace: another tab still holding it
    c.advance(101);
    expect(m.hasToken(first)).toBe(false);
    const again = m.authenticate(first, 'Ann');
    expect(again.status).toBe('expired');
    expect(again.guest.id).not.toBe(guest.id);
    expect(m.authenticate(r.guest.token, undefined).guest.id).toBe(guest.id);
  });

  it('expires tokens that have not been used for the TTL and signs in a fresh guest', () => {
    const c = clock();
    const m = new MatchManager({ send: () => {}, now: c.now, tokenTtlMs: 1000 });
    const g = m.authenticate(undefined, 'Bo').guest;
    const token = g.token;
    c.advance(999);
    expect(m.authenticate(token, undefined).guest.id).toBe(g.id); // sliding: use renews it
    c.advance(999);
    expect(m.authenticate(token, undefined).guest.id).toBe(g.id);
    c.advance(1001);
    const r = m.authenticate(token, 'Bo');
    expect(r.status).toBe('expired');
    expect(r.guest.id).not.toBe(g.id);
    expect(r.guest.name).toBe('Bo');
    expect(m.hasToken(token)).toBe(false);
  });

  it('revokes a guest’s tokens at once', () => {
    const m = new MatchManager({ send: () => {} });
    const g = m.authenticate(undefined, 'Cy').guest;
    const token = g.token;
    m.revoke(g.id);
    expect(m.hasToken(token)).toBe(false);
    expect(m.authenticate(token, undefined).status).toBe('unknown');
  });

  it('persists when the token was issued', () => {
    const store = new MemoryStore();
    const m = new MatchManager({ send: () => {}, store });
    m.authenticate(undefined, 'Di');
    expect(typeof store.guests[0].tokenIssuedAt).toBe('number');
  });

  it('a client signing in with a rotated token receives and keeps the new one', async () => {
    const srv = await startServer(0);
    try {
      const a = open(`ws://localhost:${srv.port}/ws`);
      await a.ready;
      a.ws.send(JSON.stringify({ t: 'auth', name: 'Eve' }));
      await until(() => a.msgs.some((x) => x.t === 'welcome'));
      const w = a.msgs.find((x) => x.t === 'welcome');
      const g = srv.manager.guests.get(w.guestId)!;
      g.tokenIssuedAt = 0; // pretend it's old
      a.ws.close();
      const b = open(`ws://localhost:${srv.port}/ws`);
      await b.ready;
      b.ws.send(JSON.stringify({ t: 'auth', token: w.token }));
      await until(() => b.msgs.some((x) => x.t === 'welcome'));
      const w2 = b.msgs.find((x) => x.t === 'welcome');
      expect(w2.guestId).toBe(w.guestId);
      expect(w2.token).not.toBe(w.token);
      b.ws.close();
    } finally {
      await srv.close();
    }
  });
});

describe('lobby privacy (wiz-war-qw5)', () => {
  it('shows guest ids and the host only to players seated in the match', async () => {
    const m = new MatchManager({ send: () => {} });
    const host = m.authenticate(undefined, 'Host').guest;
    const other = m.authenticate(undefined, 'Other').guest;
    const match = m.create(host.id, {});
    const anon = m.list()[0];
    expect(anon.hostId).toBeUndefined();
    expect(JSON.stringify(anon)).not.toContain(host.id);
    expect(anon.seats[0]).toMatchObject({ kind: 'human', name: 'Host' });
    expect(JSON.stringify(m.list(other.id))).not.toContain(host.id);
    expect(m.list(host.id)[0].hostId).toBe(host.id);
    m.join(other.id, match.id);
    const seen = m.summary(match, other.id);
    expect(seen.hostId).toBe(host.id);
    const srv = await startServer(0);
    try {
      const host2 = srv.manager.authenticate(undefined, 'H').guest;
      srv.manager.create(host2.id, {});
      const body = await (await fetch(`http://localhost:${srv.port}/api/matches`)).text();
      expect(body).not.toContain(host2.id);
      expect(body).not.toContain('hostId');
    } finally {
      await srv.close();
    }
  });
});

describe('AI match limits (wiz-war-39c)', () => {
  it('caps concurrent AI matches per guest and per address', () => {
    const m = new MatchManager({ send: () => {}, aiMatchesPerGuest: 1, aiMatchesPerIp: 2, aiDelay: 1e9 });
    const a = m.authenticate(undefined, 'A').guest;
    const b = m.authenticate(undefined, 'B').guest;
    const c = m.authenticate(undefined, 'C').guest;
    m.start(a.id, m.create(a.id, {}, '1.2.3.4').id);
    // creating another match leaves (concedes) the first, but its AIs play on and still count
    expect(() => m.start(a.id, m.create(a.id, {}, '1.2.3.4').id)).toThrow(/against AI running/);
    expect(m.aiMatchCounts(a.id, '1.2.3.4')).toEqual({ guest: 1, ip: 1 });
    m.start(b.id, m.create(b.id, {}, '1.2.3.4').id);
    expect(() => m.start(c.id, m.create(c.id, {}, '1.2.3.4').id)).toThrow(/from your address/);
    m.start(c.id, m.create(c.id, {}, '5.6.7.8').id);
    m.shutdown();
  });

  it('limits how fast one connection creates matches, with a localized error and a security event', async () => {
    const lines = capture();
    const srv = await startServer(0, { limits: { matchCreatesPerMinute: 2 } });
    try {
      const a = open(`ws://localhost:${srv.port}/ws`);
      await a.ready;
      a.ws.send(JSON.stringify({ t: 'auth', name: 'Fay' }));
      for (let i = 0; i < 3; i++) a.ws.send(JSON.stringify({ t: 'create', settings: { aiFill: null } }));
      await until(() => a.msgs.some((x) => x.t === 'error'));
      expect(a.msgs.find((x) => x.t === 'error').msg.key).toBe('server.creating-matches-too-fast');
      expect(lines.some((l) => l.eventName === 'wizwar.security.rate_limited' && l.attributes['wizwar.limit'] === 'match_creates')).toBe(true);
      a.ws.close();
    } finally {
      await srv.close();
      initTelemetry({ write: () => {} });
    }
  });
});

describe('security events and OTel logs (wiz-war-269, wiz-war-5uj)', () => {
  it('writes records in the OTel log data model', () => {
    const lines = capture();
    securityEvent('auth_failed', { 'client.address': '10.0.0.1', 'wizwar.reason': 'token_unknown' });
    const r = lines[0];
    expect(r.eventName).toBe('wizwar.security.auth_failed');
    expect(r.severityText).toBe('WARN');
    expect(r.severityNumber).toBe(13);
    expect(r.body).toBe('security: auth_failed');
    expect(r.resource['service.name']).toBe('wizwar-server');
    expect(r.resource['service.version']).toBe('9.9.9');
    expect(r.attributes['client.address']).toBe('10.0.0.1');
    expect(new Date(r.timestamp).getTime()).toBeGreaterThan(0);
    initTelemetry({ write: () => {} });
  });

  it('logs rejected input and unauthenticated messages without tokens', async () => {
    const lines = capture();
    const srv = await startServer(0);
    try {
      const a = open(`ws://localhost:${srv.port}/ws`);
      await a.ready;
      a.ws.send('{not json');
      a.ws.send(JSON.stringify({ t: 'create' }));
      a.ws.send(JSON.stringify({ t: 'auth', token: 'not-a-real-token-1234' }));
      await until(() => a.msgs.some((x) => x.t === 'welcome'));
      a.ws.send(JSON.stringify({ t: 'action', matchId: 'x', action: { type: 'move', dir: 'NE' } }));
      await until(() => lines.filter((l) => l.eventName === 'wizwar.security.input_rejected').length >= 2);
      const names = lines.map((l) => l.eventName);
      expect(names).toContain('wizwar.security.auth_failed');
      expect(lines.filter((l) => l.eventName === 'wizwar.security.input_rejected').map((l) => l.attributes['wizwar.reason'])).toEqual(['bad_json', 'Invalid direction']);
      expect(JSON.stringify(lines)).not.toContain('not-a-real-token-1234');
      a.ws.close();
    } finally {
      await srv.close();
      initTelemetry({ write: () => {} });
    }
  });
});

describe('client error reports (wiz-war-lmu)', () => {
  it('scrubs identifiers and maps reports to exception.* attributes', () => {
    expect(scrub('token 123e4567-e89b-12d3-a456-426614174000 for g-1a2b3c4d at https://x.io/p?token=abc mail a@b.co')).toBe('token <uuid> for <guest> at https://x.io/p mail <email>');
    const a = clientErrorAttributes({ kind: 'error', type: 'TypeError', message: 'x is undefined', stack: 'at f (https://h/a.js?v=1:1:2)', path: '/m/abc?q=1', version: '1.0', name: 'Ann' })!;
    expect(a['exception.type']).toBe('TypeError');
    expect(a['exception.message']).toBe('x is undefined');
    expect(a['exception.stacktrace']).toBe('at f (https://h/a.js:1:2)');
    expect(a['url.path']).toBe('/m/abc');
    expect(JSON.stringify(a)).not.toContain('Ann');
    expect(clientErrorAttributes({ kind: 'nope', message: 'x' })).toBeNull();
    expect(clientErrorAttributes({ kind: 'error' })).toBeNull();
    expect(clientErrorAttributes([])).toBeNull();
  });

  it('records reports as OTel logs and rate limits them', async () => {
    const lines = capture();
    const srv = await startServer(0, { limits: { clientErrorsPerMinute: 2 } });
    const post = (body: string) => fetch(`http://localhost:${srv.port}/api/client-errors`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    try {
      const ok = JSON.stringify({ kind: 'react', type: 'Error', message: 'boom', componentStack: 'in App' });
      expect((await post(ok)).status).toBe(204);
      expect((await post('nope')).status).toBe(400);
      expect((await post(ok)).status).toBe(429);
      expect((await fetch(`http://localhost:${srv.port}/api/client-errors`)).status).toBe(405);
      const r = lines.find((l) => l.eventName === 'wizwar.client.error')!;
      expect(r.severityText).toBe('ERROR');
      expect(r.attributes['exception.message']).toBe('boom');
      expect(lines.some((l) => l.eventName === 'wizwar.security.rate_limited' && l.attributes['wizwar.limit'] === 'client_errors')).toBe(true);
      const big = await post(JSON.stringify({ kind: 'error', message: 'x'.repeat(20_000) })).catch(() => null);
      expect(big === null || big.status === 413 || big.status === 429).toBe(true);
    } finally {
      await srv.close();
      initTelemetry({ write: () => {} });
    }
  });
});
