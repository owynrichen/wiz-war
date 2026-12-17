import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { MatchManager, type ServerMessage } from '../src/match.js';
import { startServer } from '../src/server.js';

function mgr() {
  const inbox = new Map<string, ServerMessage[]>();
  const timers: { fn: () => void; at: number; id: number }[] = [];
  let now = 0;
  let id = 1;
  const m = new MatchManager({
    send: (g, msg) => inbox.set(g, [...(inbox.get(g) ?? []), msg]),
    aiDelay: 10,
    schedule: (fn, ms) => {
      timers.push({ fn, at: now + ms, id: id++ });
      return id - 1;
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
  const last = (g: string, t: string) => [...(inbox.get(g) ?? [])].reverse().find((x) => x.t === t) as any;
  return { m, advance, last, inbox };
}

describe('MatchManager lobby management', () => {
  it('lets the host configure seats and settings; others cannot', () => {
    const { m } = mgr();
    const a = m.resolveGuest(undefined, 'A');
    const b = m.resolveGuest(undefined, 'B');
    const match = m.create(a.id, { maxPlayers: 4, aiFill: null });
    m.join(b.id, match.id);
    expect(() => m.configure(b.id, match.id, { settings: { side: 'B' } })).toThrow(/host/);
    m.configure(a.id, match.id, { settings: { side: 'B', victoryPoints: 3, name: 'Duel' }, seats: [{ index: 2, seat: 'competitive' }] });
    expect(match.settings.side).toBe('B');
    expect(match.settings.victoryPoints).toBe(3);
    expect(match.seats[2]).toMatchObject({ kind: 'ai', style: 'competitive' });
    expect(() => m.configure(a.id, match.id, { seats: [{ index: 0, seat: 'casual' }] })).toThrow(/taken/);
    m.configure(a.id, match.id, { seats: [{ index: 2, seat: 'open' }] });
    expect(match.seats[2].kind).toBe('open');
    // shrinking keeps humans first
    m.configure(a.id, match.id, { settings: { maxPlayers: 2 } });
    expect(match.seats.map((s) => s.kind)).toEqual(['human', 'human']);
    expect(() => m.configure(a.id, match.id, { settings: { maxPlayers: 2 } })).not.toThrow();
  });

  it('sanitizes settings', () => {
    const { m } = mgr();
    const a = m.resolveGuest(undefined, 'A');
    const match = m.create(a.id, {
      maxPlayers: 9,
      victoryPoints: 1,
      reconnectSeconds: 99999,
      responseSeconds: -5,
      schools: ['Alchemy'],
      side: 'Z' as any,
      name: 'x'.repeat(100),
    });
    expect(match.settings.maxPlayers).toBe(4);
    expect(match.settings.victoryPoints).toBe(2);
    expect(match.settings.reconnectSeconds).toBe(600);
    expect(match.settings.responseSeconds).toBe(0);
    expect(match.settings.schools).toBeNull();
    expect(match.settings.side).toBe('A');
    expect(match.settings.name).toHaveLength(40);
  });

  it('cannot start with fewer than 2 players or twice', () => {
    const { m } = mgr();
    const a = m.resolveGuest(undefined, 'A');
    const match = m.create(a.id, { maxPlayers: 2, aiFill: null });
    expect(() => m.start(a.id, match.id)).toThrow(/2 players/);
    m.configure(a.id, match.id, { seats: [{ index: 1, seat: 'casual' }] });
    m.start(a.id, match.id, 's');
    expect(() => m.start(a.id, match.id)).toThrow(/started/);
    expect(() => m.configure(a.id, match.id, { settings: {} })).toThrow(/started/);
  });

  it('host leaving the lobby hands over hosting; last human leaving deletes the match', () => {
    const { m } = mgr();
    const a = m.resolveGuest(undefined, 'A');
    const b = m.resolveGuest(undefined, 'B');
    const match = m.create(a.id, { aiFill: null });
    m.join(b.id, match.id);
    m.leave(a.id);
    expect(match.hostId).toBe(b.id);
    m.leave(b.id);
    expect(m.matches.has(match.id)).toBe(false);
    m.leave(b.id); // no-op when not in a match
  });

  it('disconnecting in the lobby frees the seat', () => {
    const { m } = mgr();
    const a = m.resolveGuest(undefined, 'A');
    const b = m.resolveGuest(undefined, 'B');
    const match = m.create(a.id, { aiFill: null });
    m.join(b.id, match.id);
    m.disconnect(b.id);
    expect(match.seats[1].kind).toBe('open');
    m.disconnect(a.id);
    expect(m.matches.has(match.id)).toBe(false);
  });

  it('joining a running match makes you a spectator with a public view', () => {
    const { m, last } = mgr();
    const a = m.resolveGuest(undefined, 'A');
    const c = m.resolveGuest(undefined, 'C');
    const match = m.create(a.id, { maxPlayers: 2, aiFill: 'casual' });
    m.start(a.id, match.id, 'spec');
    m.join(c.id, match.id);
    expect(match.spectators.has(c.id)).toBe(true);
    const st = last(c.id, 'state');
    expect(st.seat).toBeNull();
    expect(st.actions).toEqual([]);
    expect(st.view.players.every((p: any) => p.hand === null)).toBe(true);
    expect(() => m.action(c.id, match.id, { type: 'endMoveCast' })).toThrow(/not seated/);
    m.disconnect(c.id);
    expect(match.spectators.has(c.id)).toBe(false);
  });

  it('leaving a running match concedes', () => {
    const { m } = mgr();
    const a = m.resolveGuest(undefined, 'A');
    const b = m.resolveGuest(undefined, 'B');
    const match = m.create(a.id, { maxPlayers: 2, aiFill: null });
    m.join(b.id, match.id);
    m.start(a.id, match.id, 'leave');
    m.leave(b.id);
    expect(match.state!.winner).toBe('s0');
    expect(match.status).toBe('finished');
    expect(() => m.action(a.id, match.id, { type: 'endMoveCast' })).toThrow(/not in progress/);
  });

  it('one Back to lobby is enough after a game ends (wiz-war-3e3.7)', () => {
    const { m, inbox, last } = mgr();
    const a = m.resolveGuest(undefined, 'A');
    const b = m.resolveGuest(undefined, 'B');
    const match = m.create(a.id, { maxPlayers: 2, aiFill: null });
    m.join(b.id, match.id);
    m.start(a.id, match.id, 'leave');
    m.leave(b.id); // b concedes: the game is over
    expect(match.status).toBe('finished');
    inbox.set(a.id, []);
    m.leave(a.id); // the winner goes back to the lobby once
    const after = inbox.get(a.id) ?? [];
    expect(after.some((x) => x.t === 'state' || x.t === 'match')).toBe(false);
    expect(last(a.id, 'lobby')).toBeDefined();
  });

  it('forfeit policy concedes after the reconnect window', () => {
    const { m, advance } = mgr();
    const a = m.resolveGuest(undefined, 'A');
    const b = m.resolveGuest(undefined, 'B');
    const match = m.create(a.id, { maxPlayers: 2, aiFill: null, disconnectPolicy: 'forfeit', reconnectSeconds: 5 });
    m.join(b.id, match.id);
    m.start(a.id, match.id, 'ff');
    m.disconnect(b.id);
    advance(6000);
    expect(match.state!.winner).toBe('s0');
  });

  it('greets returning guests, renames, and rejects unknown ids', () => {
    const { m, last } = mgr();
    const a = m.resolveGuest(undefined, 'A');
    const again = m.resolveGuest(a.token, 'Alice');
    expect(again.id).toBe(a.id);
    expect(again.name).toBe('Alice');
    m.rename(a.id, 'Al');
    expect(last(a.id, 'welcome').name).toBe('Al');
    a.matchId = 'gone';
    m.greet(a);
    expect(a.matchId).toBeNull();
    expect(() => m.join('nobody', 'x')).toThrow(/guest/);
    expect(() => m.join(a.id, 'x')).toThrow(/match/);
    expect(m.list()).toEqual([]);
  });

  it('rejoining your own running match reconnects instead of spectating', () => {
    const { m } = mgr();
    const a = m.resolveGuest(undefined, 'A');
    const match = m.create(a.id, { maxPlayers: 2, aiFill: 'casual' });
    m.start(a.id, match.id, 'rj');
    m.disconnect(a.id);
    m.join(a.id, match.id);
    expect((match.seats[0] as any).connected).toBe(true);
    expect(match.spectators.has(a.id)).toBe(false);
  });
});

describe('HTTP & WebSocket edge cases', () => {
  it('serves health, match list, SPA fallback, 404 assets, and rejects path traversal', async () => {
    const srv = await startServer(0);
    try {
      const base = `http://localhost:${srv.port}`;
      expect((await (await fetch(`${base}/api/health`)).json()).ok).toBe(true);
      expect(await (await fetch(`${base}/api/matches`)).json()).toEqual([]);
      expect((await fetch(`${base}/assets/nope.png`)).status).toBe(404);
      expect((await fetch(`${base}/assets/..%2F..%2Fpackage.json`)).status).toBe(404);
      const root = await fetch(`${base}/some/route`);
      expect(root.status).toBe(200);
    } finally {
      await srv.close();
    }
  });

  it('rejects unauthenticated and malformed messages', async () => {
    const srv = await startServer(0);
    try {
      const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
      const msgs: any[] = [];
      ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
      await new Promise((ok) => ws.on('open', ok));
      ws.send('not json');
      ws.send(JSON.stringify({ t: 'create' }));
      ws.send(JSON.stringify({ t: 'auth', name: 'X' }));
      ws.send(JSON.stringify({ t: 'bogus' }));
      ws.send(JSON.stringify({ t: 'join', matchId: 'missing' }));
      ws.send(JSON.stringify({ t: 'rename', name: 'Y' }));
      await new Promise((ok) => setTimeout(ok, 300));
      const errors = msgs.filter((m) => m.t === 'error').map((m) => m.message);
      expect(errors).toContain('Bad message');
      expect(errors).toContain('Authenticate first');
      expect(errors.some((e) => /Unknown message/.test(e))).toBe(true);
      expect(errors.some((e) => /No such match/.test(e))).toBe(true);
      expect(msgs.filter((m) => m.t === 'welcome').map((m) => m.name)).toContain('Y');
      ws.close();
      await new Promise((ok) => setTimeout(ok, 100));
    } finally {
      await srv.close();
    }
  });
});

describe('optional rules settings', () => {
  it('sanitizes optional rules and school lists and passes them to the game', () => {
    const { m } = mgr();
    const a = m.resolveGuest(undefined, 'Opt');
    const match = m.create(a.id, {
      maxPlayers: 2,
      aiFill: 'casual',
      optionalRules: { heavyItems: true, treasureHunters: true, refillHand: true, treasuresOnLair: true, reattackAfterCounter: true, bogus: true, deadlyTreasures: 'yes' } as any,
      schools: ['Alchemy', 'Conjuring', 'Elemental', 'Mentalism', 'Mutation', 'Thaumaturgy'],
    });
    expect(match.settings.optionalRules).toEqual({ heavyItems: true, treasureHunters: true, refillHand: true, treasuresOnLair: true, reattackAfterCounter: true });
    expect(match.settings.schools).toHaveLength(6);
    expect(m.create(a.id, { schools: ['Alchemy', 'Nope', 'Elemental'] }).settings.schools).toBeNull();
    const m2 = m.create(a.id, { maxPlayers: 2, aiFill: 'casual', optionalRules: { heavyItems: true }, schools: ['Alchemy', 'Conjuring', 'Elemental', 'Mentalism', 'Mutation', 'Thaumaturgy'] });
    m.start(a.id, m2.id, 'opts');
    expect(m2.state!.options).toEqual({ heavyItems: true });
    expect(m2.state!.schools).toHaveLength(7);
  });
});

describe('lobby broadcasts (security review 2026-12-17)', () => {
  it('go only to online guests, coalesced, so a join/leave flood is not a CPU amplifier', () => {
    const sent: string[] = [];
    const timers: (() => void)[] = [];
    const online = new Set<string>();
    const mgr = new MatchManager({
      send: (id, msg) => msg.t === 'lobby' && sent.push(id),
      isOnline: (id) => online.has(id),
      lobbyCoalesceMs: 100,
      schedule: (fn, ms) => (ms === 100 ? timers.push(fn) : 0),
      cancel: () => {},
    });
    const ids = Array.from({ length: 50 }, (_, i) => mgr.authenticate(undefined, `G${i}`).guest.id);
    online.add(ids[1]);
    online.add(ids[2]);
    const host = ids[0];
    const m = mgr.create(host, {});
    for (const t of timers.splice(0)) t();
    sent.length = 0;
    for (let i = 0; i < 20; i++) {
      mgr.join(ids[1], m.id);
      mgr.leave(ids[1]);
    }
    // one pending flush for the whole flood, nothing sent yet beyond the leaver's own list
    expect(timers.length).toBe(1);
    sent.length = 0;
    timers[0]();
    expect(sent.sort()).toEqual([ids[1], ids[2]].sort());
  });
});
