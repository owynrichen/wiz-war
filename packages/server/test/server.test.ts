import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { MatchManager, type ServerMessage } from '../src/match.js';
import { cacheControl, startServer } from '../src/server.js';

describe('cache headers', () => {
  it('caches content-hashed build files and rev-tagged art forever, revalidates the rest', () => {
    expect(cacheControl('static/index-Ab12.js', false, false)).toContain('immutable');
    expect(cacheControl('index.html', false, false)).toBe('no-cache');
    expect(cacheControl('ui/frame.webp', true, true)).toContain('immutable');
    expect(cacheControl('static/x.webp', false, true)).toBe('no-cache');
    expect(cacheControl('models/artifacts.glb', false, true)).toBe('no-cache');
    expect(cacheControl('audio/voice/en/guide/a.say-4d4c7b6765.webm', false, true)).toContain('immutable');
    expect(cacheControl('audio/voice/en/guide/a.say-4d4c7b6765.lipsync.json', false, true)).toContain('immutable');
  });
  it('lets crawlers and Cloudflare cache the link-preview art and icons for a day (wiz-war-op7)', () => {
    for (const f of ['og-image.jpg', 'favicon.ico', 'robots.txt', 'site.webmanifest', 'icons/icon-512.png', 'icons/favicon.svg']) expect(cacheControl(f, false, false)).toBe('public, max-age=86400');
    // the service worker is checked on every visit, so an update reaches installed apps (specs/017-offline-play)
    expect(cacheControl('sw.js', false, false)).toBe('no-cache');
    expect(cacheControl('icons/../index.html', false, false)).toBe('no-cache');
  });
});

/** Manager with a manual clock. */
function harness() {
  const inbox = new Map<string, ServerMessage[]>();
  const timers: { fn: () => void; at: number; id: number }[] = [];
  let now = 0;
  let nextId = 1;
  const mgr = new MatchManager({
    send: (g, m) => {
      if (!inbox.has(g)) inbox.set(g, []);
      inbox.get(g)!.push(m);
    },
    aiDelay: 10,
    schedule: (fn, ms) => {
      const id = nextId++;
      timers.push({ fn, at: now + ms, id });
      return id;
    },
    cancel: (h) => {
      const i = timers.findIndex((t) => t.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > end) break;
      timers.shift();
      now = t.at;
      t.fn();
    }
    now = end;
  };
  const last = (g: string, t: string) => [...(inbox.get(g) ?? [])].reverse().find((m) => m.t === t) as any;
  return { mgr, advance, last, inbox };
}

describe('MatchManager', () => {
  it('creates a match, fills with AI and plays to completion', () => {
    const h = harness();
    const g = h.mgr.resolveGuest(undefined, 'Alice');
    h.mgr.greet(g);
    const m = h.mgr.create(g.id, { maxPlayers: 3, aiFill: 'tactical' });
    expect(h.last(g.id, 'match').match.seats[0].kind).toBe('human');
    h.mgr.start(g.id, m.id, 'seed-1');
    expect(m.status).toBe('playing');
    expect(m.state!.players).toHaveLength(3);
    // the human concedes immediately; AIs should finish the game
    h.mgr.action(g.id, m.id, { type: 'concede' });
    for (let i = 0; i < 4000 && m.status === 'playing'; i++) h.advance(50);
    expect(m.status).toBe('finished');
    expect(m.state!.winner).not.toBeNull();
    const st = h.last(g.id, 'state');
    expect(st.view.players[0].hand).not.toBeNull();
  });

  it('two humans can join; hidden hands are redacted', () => {
    const h = harness();
    const a = h.mgr.resolveGuest(undefined, 'A');
    const b = h.mgr.resolveGuest(undefined, 'B');
    const m = h.mgr.create(a.id, { maxPlayers: 2, aiFill: null });
    h.mgr.join(b.id, m.id);
    expect(m.seats.map((s) => s.kind)).toEqual(['human', 'human']);
    expect(() => h.mgr.start(b.id, m.id)).toThrow(/host/);
    h.mgr.start(a.id, m.id, 'x');
    const va = h.last(a.id, 'state').view;
    expect(va.players[0].hand).toHaveLength(5);
    expect(va.players[1].hand).toBeNull();
    expect(va.players[1].handSize).toBe(5);
    expect((va as any).deck).toBeUndefined();
    // only the active player gets actions (once their table is up)
    h.mgr.tableReady(a.id, m.id);
    h.mgr.tableReady(b.id, m.id);
    const active = m.state!.players[m.state!.turn.active].id;
    const activeGuest = active === 's0' ? a.id : b.id;
    const otherGuest = active === 's0' ? b.id : a.id;
    expect(h.last(activeGuest, 'state').actions.length).toBeGreaterThan(0);
    expect(h.last(otherGuest, 'state').actions).toHaveLength(0);
    // illegal action is rejected without changing state
    const seq = m.state!.seq;
    expect(() => h.mgr.action(otherGuest, m.id, { type: 'endMoveCast' })).toThrow();
    expect(m.state!.seq).toBe(seq);
  });

  it('AI takes over after the reconnect window', () => {
    const h = harness();
    const a = h.mgr.resolveGuest(undefined, 'A');
    const b = h.mgr.resolveGuest(undefined, 'B');
    const m = h.mgr.create(a.id, { maxPlayers: 2, aiFill: null, reconnectSeconds: 10 });
    h.mgr.join(b.id, m.id);
    h.mgr.start(a.id, m.id, 'y');
    h.mgr.disconnect(b.id);
    expect((m.seats[1] as any).connected).toBe(false);
    h.advance(11_000);
    expect((m.seats[1] as any).aiTakeover).toBe(true);
    // reconnecting restores control
    h.mgr.greet(h.mgr.resolveGuest(b.token, undefined));
    expect((m.seats[1] as any).aiTakeover).toBe(false);
    expect((m.seats[1] as any).connected).toBe(true);
  });

  it('auto-passes unanswered counter prompts', () => {
    const h = harness();
    const a = h.mgr.resolveGuest(undefined, 'A');
    const b = h.mgr.resolveGuest(undefined, 'B');
    const m = h.mgr.create(a.id, { maxPlayers: 2, aiFill: null, responseSeconds: 5 });
    h.mgr.join(b.id, m.id);
    h.mgr.start(a.id, m.id, 'z');
    h.mgr.tableReady(a.id, m.id);
    h.mgr.tableReady(b.id, m.id);
    const s = m.state!;
    s.pending.push({ kind: 'respond', playerId: 's1', frameId: 'nope' });
    h.mgr.kick(m);
    h.advance(6000);
    expect(s.pending.length === 0 || s.pending[0].playerId !== 's1').toBe(true);
  });
});

describe('WebSocket server', () => {
  it('handles auth, create, start over a socket', async () => {
    const srv = await startServer(0);
    try {
      const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
      const msgs: any[] = [];
      const waitFor = (t: string) =>
        new Promise<any>((ok, bad) => {
          const timer = setTimeout(() => bad(new Error(`timeout waiting for ${t}`)), 5000);
          const check = () => {
            const m = msgs.find((x) => x.t === t);
            if (m) {
              clearTimeout(timer);
              msgs.splice(msgs.indexOf(m), 1);
              ok(m);
            } else setTimeout(check, 10);
          };
          check();
        });
      ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
      await new Promise((ok) => ws.on('open', ok));
      ws.send(JSON.stringify({ t: 'auth', name: 'Tester' }));
      const w = await waitFor('welcome');
      expect(w.name).toBe('Tester');
      ws.send(JSON.stringify({ t: 'create', settings: { maxPlayers: 2 } }));
      const mm = await waitFor('match');
      ws.send(JSON.stringify({ t: 'start', matchId: mm.match.id }));
      const st = await waitFor('state');
      expect(st.view.players).toHaveLength(2);
      ws.send(JSON.stringify({ t: 'action', matchId: mm.match.id, action: { type: 'bogus' } }));
      // assets are served
      const res = await fetch(`http://localhost:${srv.port}/assets/cards/illustrations/fireball.webp`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/webp');
      // untagged art revalidates (ETag, 304); art tagged with its manifest rev is cached forever
      expect(res.headers.get('cache-control')).toBe('no-cache');
      const again = await fetch(`http://localhost:${srv.port}/assets/cards/illustrations/fireball.webp`, { headers: { 'If-None-Match': res.headers.get('etag')! } });
      expect(again.status).toBe(304);
      const tagged = await fetch(`http://localhost:${srv.port}/assets/cards/illustrations/fireball.webp?v=abc`);
      expect(tagged.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
      ws.close();
    } finally {
      await srv.close();
    }
  });

  it('sends state compressed with permessage-deflate (wiz-war-j2g)', async () => {
    const srv = await startServer(0);
    try {
      const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
      const msgs: { t: string; size: number }[] = [];
      ws.on('message', (d) => msgs.push({ t: JSON.parse(String(d)).t, size: String(d).length }));
      await new Promise((ok) => ws.on('open', ok));
      expect(ws.extensions).toContain('permessage-deflate');
      const sock = (ws as unknown as { _socket: { bytesRead: number } })._socket;
      const next = async (t: string) => {
        for (let i = 0; i < 500 && !msgs.some((m) => m.t === t); i++) await new Promise((ok) => setTimeout(ok, 10));
        return msgs.find((m) => m.t === t)!;
      };
      ws.send(JSON.stringify({ t: 'auth', name: 'Tester' }));
      await next('welcome');
      ws.send(JSON.stringify({ t: 'create', settings: { maxPlayers: 2 } }));
      const match = await new Promise<any>((ok) => ws.on('message', (d) => JSON.parse(String(d)).t === 'match' && ok(JSON.parse(String(d)))));
      await new Promise((ok) => setTimeout(ok, 50));
      const before = sock.bytesRead;
      ws.send(JSON.stringify({ t: 'start', matchId: match.match.id }));
      const state = await next('state');
      await new Promise((ok) => setTimeout(ok, 50));
      const wire = sock.bytesRead - before;
      const raw = msgs.filter((x) => msgs.indexOf(x) >= msgs.indexOf(state)).reduce((n, x) => n + x.size, 0);
      expect(state.size).toBeGreaterThan(5000);
      expect(wire).toBeLessThan(raw / 3);
      ws.close();
    } finally {
      await srv.close();
    }
  });
});

describe('offline packs (specs/017-offline-play)', () => {
  it('lists the packs a device downloads, tagged like the client asks for them, for this release', async () => {
    const srv = await startServer(0);
    try {
      const res = await fetch(`http://localhost:${srv.port}/api/offline/packs`);
      expect(res.headers.get('cache-control')).toBe('no-cache');
      const body = (await res.json()) as { release: string; packs: { id: string; bytes: number; files: { url: string; bytes: number; format?: string }[] }[] };
      expect(body.release).toBe(srv.version);
      const ids = body.packs.map((p) => p.id);
      expect(ids).toContain('core');
      expect(ids).toContain('voices');
      const all = body.packs.flatMap((p) => p.files);
      // every file once, in one pack, each a served asset URL with its size
      expect(new Set(all.map((f) => f.url)).size).toBe(all.length);
      expect(all.every((f) => f.url.startsWith('/assets/') && f.bytes > 0)).toBe(true);
      // versioned art keeps its ?v= revision; voices and music are in their own packs
      expect(body.packs.find((p) => p.id === 'core')!.files.some((f) => /\.glb\?v=[0-9a-f]{10}$/.test(f.url))).toBe(true);
      expect(body.packs.find((p) => p.id === 'voices')!.files.every((f) => f.url.startsWith('/assets/audio/voice/'))).toBe(true);
      expect(body.packs.find((p) => p.id === 'core')!.files.some((f) => /music-|\/voice\//.test(f.url))).toBe(false);
      // sounds come in two formats; the client takes one
      expect(all.some((f) => f.format === 'webm') && all.some((f) => f.format === 'm4a')).toBe(true);
    } finally {
      await srv.close();
    }
  });
});
