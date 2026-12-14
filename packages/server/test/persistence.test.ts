import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MatchManager, type ServerMessage } from '../src/match.js';
import { FileStore, MemoryStore, type StoredMatch } from '../src/store.js';

function manager(store: MemoryStore | FileStore) {
  const inbox = new Map<string, ServerMessage[]>();
  const timers: { fn: () => void; at: number; id: number }[] = [];
  let now = 0;
  let id = 1;
  const m = new MatchManager({
    send: (g, msg) => inbox.set(g, [...(inbox.get(g) ?? []), msg]),
    aiDelay: 10,
    store,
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
  return { m, advance, inbox };
}

const comparable = (s: any) => {
  const { log: _l, ...rest } = s;
  return rest;
};

describe('match persistence', () => {
  it('restores a running match with identical state after a restart', () => {
    const store = new MemoryStore();
    const a = manager(store);
    const g = a.m.resolveGuest(undefined, 'Alice');
    const match = a.m.create(g.id, { maxPlayers: 3, aiFill: 'tactical', reconnectSeconds: 60 });
    a.m.start(g.id, match.id, 'persist-seed');
    a.m.tableReady(g.id, match.id);
    // let the AIs play until it's the human's decision a few times; the human just ends turns
    for (let i = 0; i < 400 && match.status === 'playing'; i++) {
      a.advance(20);
      if (a.m.actor(match) === 's0') {
        const pend = match.state!.pending[0];
        if (pend?.kind === 'respond') a.m.action(g.id, match.id, { type: 'respond', cardId: null });
        else if (pend?.kind === 'discardToLimit') a.m.action(g.id, match.id, { type: 'discard', cardIds: match.state!.players[0].hand.slice(0, pend.count) });
        else if (pend?.kind === 'choice') a.m.action(g.id, match.id, { type: 'choose', optionIds: pend.options.slice(0, pend.min ?? pend.pick ?? 1).map((o) => o.id) });
        else if (match.state!.turn.phase === 'moveCast') a.m.action(g.id, match.id, { type: 'endMoveCast' });
        else a.m.action(g.id, match.id, { type: 'draw', count: 0 });
      }
      if (match.actions.length > 40) break;
    }
    expect(match.actions.length).toBeGreaterThan(0);
    const before = structuredClone(match.state!);

    // "restart": a new manager on the same store
    const b = manager(store);
    const restored = b.m.matches.get(match.id)!;
    expect(restored).toBeDefined();
    expect(comparable(restored.state)).toEqual(comparable(before));
    expect(restored.state!.log.length).toBe(before.log.length);
    expect((restored.seats[0] as any).connected).toBe(false);

    // the guest reconnects with the same token and regains the seat
    const again = b.m.resolveGuest(g.token, undefined);
    expect(again.id).toBe(g.id);
    b.m.greet(again);
    expect((restored.seats[0] as any).connected).toBe(true);
  });

  it('keeps Refill to 7 through each setup path and a restart (wiz-war-qwx6)', () => {
    // the waiting room's "9th edition feel" preset patch (WaitingRoom.tsx), as sent by configure
    const preset = { heavyItems: true, permanentCreations: true, refillHand: true, treasuresOnLair: true, reattackAfterCounter: true };
    const paths: [string, (m: MatchManager, gid: string) => string][] = [
      ['create (vs AI)', (m, gid) => m.create(gid, { maxPlayers: 2, aiFill: 'casual', optionalRules: { refillHand: true } }).id],
      [
        'configure preset (waiting room, vs AI)',
        (m, gid) => {
          const id = m.create(gid, { maxPlayers: 2, aiFill: 'casual' }).id;
          m.configure(gid, id, { settings: { optionalRules: preset } });
          return id;
        },
      ],
      [
        'configure single box (pass-and-play / online seats)',
        (m, gid) => {
          const id = m.create(gid, { maxPlayers: 2, aiFill: null }).id;
          m.configure(gid, id, { settings: { optionalRules: { refillHand: true } } });
          m.configure(gid, id, { seats: [{ index: 1, seat: 'casual' }] });
          return id;
        },
      ],
    ];
    for (const [name, make] of paths) {
      const store = new MemoryStore();
      const a = manager(store);
      const g = a.m.resolveGuest(undefined, 'Refill');
      const id = make(a.m, g.id);
      a.m.start(g.id, id, 'refill-seed');
      const match = a.m.matches.get(id)!;
      expect(match.state!.options.refillHand, name).toBe(true);
      expect(
        match.state!.players.map((p) => p.hand.length),
        name,
      ).toEqual([7, 7]);
      const restored = manager(store).m.matches.get(id)!;
      expect(restored.settings.optionalRules.refillHand, name).toBe(true);
      expect(restored.state!.options.refillHand, name).toBe(true);
    }
  });

  it('applies the disconnect policy to players who do not return after a restart', () => {
    const store = new MemoryStore();
    const a = manager(store);
    const g = a.m.resolveGuest(undefined, 'Bob');
    const match = a.m.create(g.id, { maxPlayers: 2, aiFill: 'casual', reconnectSeconds: 5, disconnectPolicy: 'ai' });
    a.m.start(g.id, match.id, 'dc-seed');
    const b = manager(store);
    const restored = b.m.matches.get(match.id)!;
    b.advance(6000);
    expect((restored.seats[0] as any).aiTakeover).toBe(true);
  });

  it('does not persist lobbies and skips unrestorable records', () => {
    const store = new MemoryStore();
    const a = manager(store);
    const g = a.m.resolveGuest(undefined, 'C');
    a.m.create(g.id, {});
    expect(store.matches.size).toBe(0);
    store.saveMatch({
      version: 1,
      id: 'bad',
      hostId: g.id,
      status: 'playing',
      settings: { ...(a.m as any).matches.values().next().value.settings, maxPlayers: 2 },
      seats: [
        { kind: 'ai', style: 'casual', name: 'X' },
        { kind: 'ai', style: 'casual', name: 'Y' },
      ],
      createdAt: 0,
      updatedAt: 0,
      seed: 1,
      actions: [{ playerId: 's9', action: { type: 'endMoveCast' } }],
    });
    const b = manager(store);
    expect(b.m.matches.has('bad')).toBe(false);
  });
});

describe('FileStore', () => {
  const rec = (id: string, status: 'playing' | 'finished', updatedAt: number): StoredMatch =>
    ({ version: 1, id, hostId: 'g', status, settings: {} as any, seats: [], createdAt: 0, updatedAt, seed: 1, actions: [] }) as StoredMatch;

  it('round-trips matches and guests, purging old finished matches and stale guests', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wizwar-store-'));
    const fs1 = new FileStore(dir, 30);
    const old = Date.now() - 40 * 86_400_000;
    fs1.saveMatch(rec('live', 'playing', old));
    fs1.saveMatch(rec('recent', 'finished', Date.now()));
    fs1.saveMatch(rec('ancient', 'finished', old));
    fs1.saveGuests([
      { id: 'g1', token: 't1', name: 'A', matchId: 'live', lastSeen: old },
      { id: 'g2', token: 't2', name: 'B', matchId: null, lastSeen: old },
      { id: 'g3', token: 't3', name: 'C', matchId: 'ancient', lastSeen: Date.now() },
    ]);
    writeFileSync(join(dir, 'matches', 'junk.json.tmp'), '{');
    writeFileSync(join(dir, 'matches', 'corrupt.json'), '{not json');
    const { matches, guests } = new FileStore(dir, 30).load();
    expect(matches.map((m) => m.id).sort()).toEqual(['live', 'recent']);
    expect(guests.map((g) => g.id).sort()).toEqual(['g1', 'g3']);
    expect(guests.find((g) => g.id === 'g3')!.matchId).toBeNull();
    const files = readdirSync(join(dir, 'matches'));
    expect(files).not.toContain('ancient.json');
    expect(files).not.toContain('junk.json.tmp');
  });

  it('rejects unsafe ids', () => {
    const fs1 = new FileStore(mkdtempSync(join(tmpdir(), 'wizwar-store-')));
    expect(() => fs1.saveMatch(rec('../evil', 'playing', 0))).toThrow(/Invalid/);
  });

  it('tolerates a corrupt guests file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wizwar-store-'));
    writeFileSync(join(dir, 'guests.json'), 'nope');
    expect(new FileStore(dir).load().guests).toEqual([]);
  });
});
