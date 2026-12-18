import { applyActionMut, listActions, newGame } from '@wizwar/engine';
import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { cleanName, originAllowed, TokenBucket, validateAction, validateTarget, WindowCounter } from '../src/security.js';
import { csp } from '../src/security.js';
import { clientIp, DEFAULT_LIMITS, parseProxyTrust, envIndexHtml, startServer } from '../src/server.js';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('validateAction', () => {
  it('accepts every action the engine lists during real games', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = newGame({ seed, side: seed % 2 ? 'A' : 'B', players: [0, 1, 2].map((i) => ({ id: `p${i}`, name: `P${i}` })) });
      let r = seed;
      for (let step = 0; step < 1500 && !s.winner; step++) {
        const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
        const acts = listActions(s, pid);
        for (const a of acts) validateAction(JSON.parse(JSON.stringify(a.action)));
        r = (r * 1103515245 + 12345) & 0x7fffffff;
        const pick = acts[r % acts.length];
        // apply the validated form to be sure it means the same thing
        applyActionMut(s, { playerId: pid, action: validateAction(JSON.parse(JSON.stringify(pick.action))) as any });
      }
    }
  });

  it('rejects malformed actions', () => {
    const bad: unknown[] = [
      null,
      'move',
      [],
      { type: 'nope' },
      { type: 'move', dir: 'NE' },
      { type: 'boost', cardId: '../../etc' },
      { type: 'cast', cardId: 'c1', target: { kind: 'wizard', playerId: { $gt: '' } } },
      { type: 'cast', cardId: 'c1', target: { kind: 'edge', key: 'x:1,1' } },
      { type: 'cast', cardId: 'c1', target: { kind: 'none' }, energyCardIds: ['c2', 'c3', 'c4'] },
      { type: 'cast', cardId: 'c1', target: { kind: 'none' }, params: { a: 'x'.repeat(3000) } },
      { type: 'cast', cardId: 'c1', target: { kind: 'none' }, params: { a: { b: { c: { d: { e: { f: 1 } } } } } } },
      { type: 'cast', cardId: 'c1', target: { kind: 'none' }, modifiers: [{ cardId: 'c2', pos: { x: -1, y: 0 } }] },
      { type: 'cast', cardId: 'c1', target: { kind: 'none' }, modifiers: 'x' },
      { type: 'cast', cardId: 'c1', target: { kind: 'none' }, params: [1] },
      { type: 'draw', count: 1.5 },
      { type: 'draw', count: 99 },
      { type: 'discard', cardIds: 'c1' },
      { type: 'choose', optionIds: [1] },
      { type: 'choose', optionIds: 'a' },
      { type: 'choose', optionIds: ['x'.repeat(65)] },
      { type: 'punch', target: null },
      { type: 'punch', target: { kind: 'sector', index: 9 } },
      { type: 'cast', cardId: 'c1', target: { kind: 'square', pos: null } },
    ];
    for (const b of bad) expect(() => validateAction(b), JSON.stringify(b)).toThrow();
  });

  it('normalises all target kinds', () => {
    for (const t of [
      { kind: 'none' },
      { kind: 'self' },
      { kind: 'wizard', playerId: 's0' },
      { kind: 'square', pos: { x: 1, y: 2 } },
      { kind: 'edge', key: 'h:3,4' },
      { kind: 'object', objectId: 'o1' },
      { kind: 'spell', frameId: 'f1' },
      { kind: 'effect', effectId: 'e1' },
      { kind: 'treasure', treasureId: 't-s0-1' },
      { kind: 'sector', index: 2 },
      { kind: 'card', cardId: 'c3' },
    ])
      expect(validateTarget({ ...t, extra: 'dropped' })).toEqual(t);
  });
});

describe('abuse controls', () => {
  it('cleans names', () => {
    expect(cleanName('  Ann\u0000\u202e  ')).toBe('Ann');
    expect(cleanName('x'.repeat(50))).toHaveLength(24);
    expect(cleanName('\u200b')).toBeUndefined();
    expect(cleanName(42)).toBeUndefined();
  });

  it('token bucket and window counter', () => {
    let t = 0;
    const b = new TokenBucket(2, 3, () => t);
    expect([b.take(), b.take(), b.take(), b.take()]).toEqual([true, true, true, false]);
    t = 1000;
    expect([b.take(), b.take(), b.take()]).toEqual([true, true, false]);
    const w = new WindowCounter(2, 1000, () => t);
    expect([w.hit('ip'), w.hit('ip'), w.hit('ip'), w.hit('other')]).toEqual([true, true, false, true]);
    t = 2500;
    expect(w.hit('ip')).toBe(true);
  });

  it('origin policy', () => {
    expect(originAllowed(undefined, 'h:1', [])).toBe(true);
    expect(originAllowed('http://h:1', 'h:1', [])).toBe(true);
    expect(originAllowed('http://evil.com', 'h:1', [])).toBe(false);
    expect(originAllowed('https://friend.example', 'h:1', ['https://friend.example'])).toBe(true);
    expect(originAllowed('not a url', 'h:1', [])).toBe(false);
  });
});

function open(url: string, headers: Record<string, string> = {}) {
  const ws = new WebSocket(url, { headers });
  const msgs: any[] = [];
  ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
  const ready = new Promise<void>((ok, bad) => {
    ws.on('open', () => ok());
    ws.on('unexpected-response', (_req, res) => bad(new Error(`HTTP ${res.statusCode}`)));
    ws.on('error', bad);
  });
  const closed = new Promise<number>((ok) => ws.on('close', (code) => ok(code)));
  return { ws, msgs, ready, closed };
}
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** resolves once `cond` holds (polled every 5 ms); fails after 5 s instead of guessing how long a reply takes */
async function until(cond: () => boolean, ms = 5000) {
  for (const end = Date.now() + ms; !cond(); await wait(5)) if (Date.now() > end) throw new Error('timed out waiting for a reply');
}

describe('server hardening', () => {
  it('sends security headers', async () => {
    const srv = await startServer(0);
    try {
      const res = await fetch(`http://localhost:${srv.port}/api/health`);
      expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
      // the service worker and module workers come only from this origin (specs/017-offline-play)
      expect(res.headers.get('content-security-policy')).toContain("worker-src 'self'");
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    } finally {
      await srv.close();
    }
  });

  it('marks a staging site: noindex, robots.txt, its own share links, the env meta (wiz-war-czh.2)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wizwar-client-'));
    writeFileSync(join(dir, 'index.html'), '<head><title>Wiz-War</title><meta property="og:title" content="Wiz-War" /><meta property="og:url" content="https://wizwar.owynrichen.com/" /></head>');
    const srv = await startServer(0, { clientDir: dir, env: { SITE_ENV: 'staging', PUBLIC_URL: 'https://wizwar-staging.owynrichen.com' } });
    const prod = await startServer(0, { clientDir: dir, env: {} });
    try {
      const html = await (await fetch(`http://localhost:${srv.port}/some/route`)).text();
      expect(html).toContain('<title>STAGING · Wiz-War</title>');
      expect(html).toContain('content="Wiz-War (staging)"');
      expect(html).toContain('https://wizwar-staging.owynrichen.com/');
      expect(html).not.toContain('https://wizwar.owynrichen.com');
      expect(html).toContain('<meta name="wizwar-env" content="staging" />');
      const robots = await fetch(`http://localhost:${srv.port}/robots.txt`);
      expect(await robots.text()).toContain('Disallow: /');
      expect(robots.headers.get('x-robots-tag')).toBe('noindex, nofollow');
      expect((await fetch(`http://localhost:${srv.port}/api/health`)).headers.get('x-robots-tag')).toBe('noindex, nofollow');
      const p = await fetch(`http://localhost:${prod.port}/`);
      expect(p.headers.get('x-robots-tag')).toBeNull();
      expect(await p.text()).not.toContain('wizwar-env');
      expect(envIndexHtml('<title>x</title></head>', 'staging', '')).toContain('STAGING · x');
    } finally {
      await srv.close();
      await prod.close();
    }
  });

  it('rejects foreign origins and too many connections per IP', async () => {
    const srv = await startServer(0, { limits: { connectionsPerIp: 2 } });
    try {
      const url = `ws://localhost:${srv.port}/ws`;
      await expect(open(url, { Origin: 'http://evil.example' }).ready).rejects.toThrow(/403/);
      const a = open(url, { Origin: `http://localhost:${srv.port}` });
      const b = open(url);
      await Promise.all([a.ready, b.ready]);
      await expect(open(url).ready).rejects.toThrow(/429/);
      a.ws.close();
      await a.closed;
      await wait(50);
      const c = open(url);
      await c.ready;
      b.ws.close();
      c.ws.close();
    } finally {
      await srv.close();
    }
  });

  it('closes connections that send oversized messages', async () => {
    const srv = await startServer(0, { limits: { maxPayload: 1024 } });
    try {
      const c = open(`ws://localhost:${srv.port}/ws`);
      await c.ready;
      c.ws.send('x'.repeat(5000));
      expect(await c.closed).toBe(1009);
    } finally {
      await srv.close();
    }
  });

  it('rate limits floods and limits new guests per IP', async () => {
    const srv = await startServer(0, { limits: { msgRate: 0.001, msgBurst: 12, maxDropped: 10, newGuestsPerMinute: 2 } });
    try {
      const url = `ws://localhost:${srv.port}/ws`;
      const c = open(url);
      await c.ready;
      for (let i = 0; i < 30; i++) c.ws.send(JSON.stringify({ t: 'bogus' }));
      expect(await c.closed).toBe(1008);
      expect(c.msgs.some((m) => m.message === 'Slow down')).toBe(true);

      const d = open(url);
      await d.ready;
      // wait on the replies themselves, not on wall-clock sleeps (they flaked on loaded CI runners, wiz-war-dlv7)
      const welcomes = () => d.msgs.filter((m) => m.t === 'welcome').length;
      d.ws.send(JSON.stringify({ t: 'auth', name: 'one' }));
      await until(() => welcomes() === 1);
      d.ws.send(JSON.stringify({ t: 'auth', name: 'two' }));
      await until(() => welcomes() === 2);
      d.ws.send(JSON.stringify({ t: 'auth', name: 'three' }));
      await until(() => d.msgs.some((m) => /Too many new players/.test(m.message ?? '')));
      expect(welcomes()).toBe(2);
      // returning with a known token is always allowed
      const token = d.msgs.find((m) => m.t === 'welcome').token;
      d.ws.send(JSON.stringify({ t: 'auth', token }));
      await until(() => welcomes() === 3);
      // invalid actions get a validation error, not a crash
      d.ws.send(JSON.stringify({ t: 'action', matchId: 'x', action: { type: 'move', dir: 'UP' } }));
      d.ws.send(JSON.stringify({ t: 'configure', matchId: 'x', patch: 5 }));
      d.ws.send(JSON.stringify(42));
      await until(() => d.msgs.some((m) => m.message === 'Invalid direction') && d.msgs.some((m) => m.message === 'Bad message'));
      d.ws.close();
    } finally {
      await srv.close();
    }
  });

  it('guards seat configuration and caps open matches', async () => {
    const { MatchManager } = await import('../src/match.js');
    const m = new MatchManager({ send: () => {}, maxOpenMatches: 1 });
    const a = m.resolveGuest(undefined, 'A');
    const b = m.resolveGuest(undefined, 'B');
    const match = m.create(a.id, {});
    for (const seats of [[{ index: '__proto__', seat: 'open' }], [{ index: 9, seat: 'open' }], [{ index: 1, seat: 'god' }], 'x']) {
      expect(() => m.configure(a.id, match.id, { seats: seats as any })).toThrow(/Invalid/);
    }
    expect(() => m.configure(a.id, match.id, { settings: 'x' as any })).toThrow(/Invalid/);
    expect(() => m.create(b.id, {})).toThrow(/full/);
  });
});

describe('clientIp', () => {
  const h = { 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': '203.0.113.9, 10.0.0.2' };
  it('prefers Cf-Connecting-Ip, then the first X-Forwarded-For entry, behind a trusted proxy', () => {
    expect(clientIp(h, '10.42.0.5', true)).toBe('198.51.100.7');
    expect(clientIp({ 'x-forwarded-for': '203.0.113.9, 10.0.0.2' }, '10.42.0.5', true)).toBe('203.0.113.9');
    expect(clientIp({}, '10.42.0.5', true)).toBe('10.42.0.5');
  });
  it('trusts Cf-Connecting-Ip only from cloudflared when a CIDR or edge secret is configured', () => {
    const t = { cidrs: ['192.168.1.20', '10.9.0.0/16'] };
    // via cloudflared: the hop Traefik saw is in the CIDRs
    expect(clientIp({ 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': '192.168.1.20' }, '10.42.0.5', true, t)).toBe('198.51.100.7');
    expect(clientIp({ 'cf-connecting-ip': '198.51.100.7' }, '10.9.4.4', true, t)).toBe('198.51.100.7');
    // a LAN client sets the header itself: ignored, its own address wins
    expect(clientIp({ 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '192.168.1.77' }, '10.42.0.5', true, t)).toBe('192.168.1.77');
    // a spoofed first X-Forwarded-For entry doesn't help either: the proxy-appended last entry is the hop
    expect(clientIp({ 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '192.168.1.20, 192.168.1.77' }, '10.42.0.5', true, t)).toBe('192.168.1.77');
    expect(clientIp({ 'cf-connecting-ip': '1.2.3.4' }, '10.42.0.5', true, t)).toBe('10.42.0.5');
    expect(clientIp({ 'cf-connecting-ip': '::ffff:1.2.3.4' }, '::ffff:10.9.1.1', true, t)).not.toBe('10.9.1.1');
    // a garbage header from a trusted hop falls back rather than becoming a key
    expect(clientIp({ 'cf-connecting-ip': 'nope', 'x-forwarded-for': '192.168.1.20' }, '10.42.0.5', true, t)).toBe('192.168.1.20');
    const s = { edgeSecret: 'edge-secret-value' };
    expect(clientIp({ 'cf-connecting-ip': '198.51.100.7', 'x-wizwar-edge': 'edge-secret-value' }, '10.42.0.5', true, s)).toBe('198.51.100.7');
    expect(clientIp({ 'cf-connecting-ip': '1.2.3.4', 'x-wizwar-edge': 'wrong' }, '10.42.0.5', true, s)).toBe('10.42.0.5');
    expect(clientIp({ 'cf-connecting-ip': '1.2.3.4' }, '10.42.0.5', true, s)).toBe('10.42.0.5');
    expect(clientIp({ 'cf-connecting-ip': '1.2.3.4', 'x-wizwar-edge': 'edge-secret-value' }, '10.42.0.5', false, s)).toBe('10.42.0.5');
  });
  it('parses the config from the environment', () => {
    expect(parseProxyTrust({ TRUSTED_PROXY_CIDRS: ' 10.0.0.0/8, ,fd00::/8', CF_EDGE_SECRET: 'x' })).toEqual({ cidrs: ['10.0.0.0/8', 'fd00::/8'], edgeSecret: 'x' });
    expect(parseProxyTrust({})).toEqual({ cidrs: [], edgeSecret: undefined });
  });
  it('ignores forwarding headers without TRUST_PROXY', () => {
    expect(clientIp(h, '10.42.0.5', false)).toBe('10.42.0.5');
    expect(clientIp({}, undefined, false)).toBe('unknown');
  });
});

describe('WebSocket heartbeat', () => {
  it('pings well inside Cloudflare’s ~100 s idle timeout', () => {
    expect(DEFAULT_LIMITS.heartbeatMs).toBeLessThan(100_000);
  });
});

describe('csp connect-src', () => {
  it('is the page origin only, with ws on the same host', () => {
    const c = csp('game.example.com');
    expect(c).toContain("connect-src 'self' blob: wss://game.example.com ws://game.example.com;");
    expect(c).not.toMatch(/connect-src[^;]* (ws:|wss:)[ ;]/);
    expect(csp('evil.com; script-src *')).toContain("connect-src 'self' blob:;");
  });
});

describe('replay endpoint and static paths', () => {
  it('throttles id guessing: misses first, then everything', async () => {
    const srv = await startServer(0, { limits: { replaysPerMinute: 8, replayMissesPerMinute: 3 } });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) codes.push((await fetch(`http://localhost:${srv.port}/api/matches/00000${i}/replay`)).status);
      expect(codes).toEqual([404, 404, 404, 429, 429]);
    } finally {
      await srv.close();
    }
  });

  it('answers 404 for missing build files but keeps the app shell for routes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wizwar-client-'));
    writeFileSync(join(dir, 'index.html'), '<title>Wiz-War</title>');
    const srv = await startServer(0, { clientDir: dir, env: {} });
    try {
      const get = (p: string) => fetch(`http://localhost:${srv.port}${p}`);
      expect((await get('/static/index-abc.js.map')).status).toBe(404);
      expect((await get('/static/missing')).status).toBe(404);
      expect((await get('/whatever.js')).status).toBe(404);
      const route = await get('/some/route');
      expect(route.status).toBe(200);
      expect(await route.text()).toContain('Wiz-War');
      // routes may contain dots (/library/voice/tutorial.basic.counter.say)
      expect((await get('/library/voice/tutorial.basic.counter.say')).status).toBe(200);
      expect((await get('/')).status).toBe(200);
      // the service worker precaches /index.html by that name
      expect((await get('/index.html')).status).toBe(200);
    } finally {
      await srv.close();
    }
  });
});
