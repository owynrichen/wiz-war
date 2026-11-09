import { describe, expect, it } from 'vitest';
import { isReplayRecord, replayMatch, viewFor } from '@wizwar/engine';
import { MatchManager } from '../src/match.js';
import { startServer } from '../src/server.js';

function finishedMatch(m: MatchManager) {
  const g = m.resolveGuest(undefined, 'Replayer');
  const match = m.create(g.id, { maxPlayers: 3, aiFill: 'tactical', name: 'Replay me' });
  m.start(g.id, match.id, 'replay-seed');
  m.action(g.id, match.id, { type: 'concede' });
  return { g, match };
}

/** Run AI turns synchronously until the match ends. */
function syncManager() {
  const queue: (() => void)[] = [];
  const m = new MatchManager({ send: () => {}, aiDelay: 0, schedule: (fn) => (queue.push(fn), queue.length), cancel: () => {} });
  const drain = () => {
    for (let i = 0; i < 20000 && queue.length; i++) queue.shift()!();
  };
  return { m, drain };
}

describe('replays', () => {
  it('rebuilds exactly the final state of a finished match', () => {
    const { m, drain } = syncManager();
    const { g, match } = finishedMatch(m);
    drain();
    expect(match.status).toBe('finished');
    const rec = m.replayFor(match.id);
    expect(isReplayRecord(rec)).toBe(true);
    expect(rec.actions.length).toBeGreaterThan(5);
    expect(rec.seats.map((s) => s.kind)).toEqual(['human', 'ai', 'ai']);
    expect(JSON.stringify(rec)).not.toContain(g.id);
    expect(JSON.stringify(rec)).not.toContain(g.token);
    const { state, applied, error } = replayMatch(rec);
    expect(error).toBeNull();
    expect(applied).toBe(rec.actions.length);
    expect(state).toEqual(match.state);
    expect(state.winner).toBe(rec.winner);
  });

  it('refuses replays of unfinished matches', () => {
    const { m } = syncManager();
    const g = m.resolveGuest(undefined, 'Live');
    const match = m.create(g.id, { maxPlayers: 2, aiFill: 'casual' });
    expect(() => m.replayFor(match.id)).toThrow(/finished/);
    m.start(g.id, match.id, 'x');
    expect(() => m.replayFor(match.id)).toThrow(/finished/);
  });

  it('reports the step where a corrupted replay diverges', () => {
    const { m, drain } = syncManager();
    const { match } = finishedMatch(m);
    drain();
    const rec = m.replayFor(match.id);
    rec.actions.splice(3, 0, { playerId: 's9', action: { type: 'endMoveCast' } });
    const r = replayMatch(rec);
    expect(r.applied).toBe(3);
    expect(r.error).toMatch(/Action 4/);
    expect(isReplayRecord({ format: 'other' })).toBe(false);
  });

  it('reveal mode shows every hand', () => {
    const { m, drain } = syncManager();
    const { match } = finishedMatch(m);
    drain();
    const { state } = replayMatch(m.replayFor(match.id), 4);
    expect(viewFor(state, null).players.every((p) => p.hand === null)).toBe(true);
    expect(viewFor(state, null, { reveal: true }).players.every((p) => Array.isArray(p.hand))).toBe(true);
  });

  it('is served over HTTP for finished matches only', async () => {
    const srv = await startServer(0);
    try {
      const base = `http://localhost:${srv.port}`;
      expect((await fetch(`${base}/api/matches/nope/replay`)).status).toBe(404);
      const g = srv.manager.resolveGuest(undefined, 'H');
      const match = srv.manager.create(g.id, { maxPlayers: 2, aiFill: null });
      const b = srv.manager.resolveGuest(undefined, 'I');
      srv.manager.join(b.id, match.id);
      srv.manager.start(g.id, match.id, 'http-replay');
      expect((await fetch(`${base}/api/matches/${match.id}/replay`)).status).toBe(409);
      srv.manager.action(b.id, match.id, { type: 'concede' });
      const res = await fetch(`${base}/api/matches/${match.id}/replay`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-disposition')).toContain('wizwar-replay-');
      const rec = await res.json();
      expect(rec.winner).toBe('s0');
      expect(replayMatch(rec).error).toBeNull();
    } finally {
      await srv.close();
    }
  });
});
