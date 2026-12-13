// A creature activation left open when a timer or the AI fires (wiz-war-czh.32): staging crashed when an AI worker
// decision's action and its fallback were both refused with "A creature is acting" inside a promise callback, outside
// any try, so the process exited and every match ended. Now the host records the fault, moves only that match on (or
// ends it) and nothing escapes.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Action, GameState } from '@wizwar/engine';
import { MatchHost, noopObserver, type HostAiPool, type HostObserver, type Match } from '../src/index.js';

function harness(pool?: HostAiPool) {
  const timers: { fn: () => void; at: number; id: number }[] = [];
  let now = 1_000_000;
  let id = 1;
  const counts: { metric: string; attrs: Record<string, unknown> }[] = [];
  const events: { name: string; attrs: Record<string, unknown> }[] = [];
  const observer: HostObserver = {
    ...noopObserver,
    count: (metric, attrs = {}) => void counts.push({ metric, attrs }),
    event: (name, attrs = {}) => void events.push({ name, attrs }),
  };
  const host = new MatchHost({
    send: () => undefined,
    aiDelay: 10,
    now: () => now,
    schedule: (fn, ms) => {
      timers.push({ fn, at: now + ms, id: id++ });
      return id - 1;
    },
    cancel: (h) => {
      const i = timers.findIndex((t) => t.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
    aiPool: pool,
    observer,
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
  return { host, advance, counts, events };
}

/** An activation that outlived its move-and-cast phase: every action the AI, its fallback or the clock tries is refused. */
function strand(s: GameState) {
  s.pending = [];
  s.stack = [];
  s.turn.phase = 'discardDraw';
  s.turn.activation = { creatureId: 'c-gone', movement: 0, attacks: 0, moved: false };
}

const unhandled: unknown[] = [];
const onUnhandled = (e: unknown) => void unhandled.push(e);
beforeEach(() => {
  unhandled.length = 0;
  process.on('unhandledRejection', onUnhandled);
});
afterEach(() => void process.off('unhandledRejection', onUnhandled));

describe('a fault in a timer or AI callback stays in its match (wiz-war-czh.32)', () => {
  it('an AI worker decision refused while a creature is acting: recorded, that match moves on, nothing escapes', async () => {
    let decided: ((a: Action) => void) | undefined;
    const pool: HostAiPool = {
      decide: () => new Promise((ok) => (decided = (action) => ok({ action, where: 'worker' }))),
      cancel: () => undefined,
    };
    const h = harness(pool);
    const g = h.host.resolveGuest(undefined, 'Hu');
    const match: Match = h.host.create(g.id, { maxPlayers: 3, aiFill: 'casual', turnSeconds: 0, responseSeconds: 0 });
    h.host.start(g.id, match.id, 'fault-seed');
    h.host.tableReady(g.id, match.id);
    // an AI's turn with a creature activation stranded outside move-and-cast
    const s = match.state!;
    s.turn.active = 1;
    strand(s);
    h.host.kick(match);
    h.advance(20);
    expect(decided).toBeDefined();
    decided!({ type: 'draw', count: 1 });
    await new Promise((r) => setImmediate(r));

    expect(unhandled).toEqual([]);
    expect(h.counts.filter((c) => c.metric === 'matchFaults')).toEqual([{ metric: 'matchFaults', attrs: { 'wizwar.fault.kind': 'ai', 'error.type': 'Error' } }]);
    expect(h.events.find((e) => e.name === 'wizwar.match.error')?.attrs).toMatchObject({ 'wizwar.match.id': match.id, 'wizwar.creature.acting': true });
    // nothing the stranded seat could do was accepted, so it conceded: the match goes on without it
    expect(match.status).toBe('playing');
    expect(match.state!.players[1].alive).toBe(false);
    expect(match.state!.turn.activation).toBeUndefined();
  });

  it('the turn clock running out while a creature is acting closes the activation and ends the turn', () => {
    const h = harness();
    const g = h.host.resolveGuest(undefined, 'Hu');
    const match = h.host.create(g.id, { maxPlayers: 2, aiFill: 'casual', turnSeconds: 30, responseSeconds: 10 });
    h.host.start(g.id, match.id, 'fault-seed');
    h.host.tableReady(g.id, match.id);
    for (let i = 0; i < 500 && !(h.host.actor(match) === 's0' && !match.state!.pending.length && match.state!.turn.phase === 'moveCast'); i++) h.advance(i % 10 ? 50 : 20_000);
    const s = match.state!;
    expect(h.host.actor(match)).toBe('s0');
    s.turn.activation = { creatureId: 'c-gone', movement: 0, attacks: 0, moved: false };
    const turn = s.turn.number;
    h.advance(31_000);
    expect(h.counts.filter((c) => c.metric === 'matchFaults')).toEqual([]);
    expect(match.state!.turn.activation).toBeUndefined();
    expect(match.state!.turn.number).toBeGreaterThan(turn);
  });

  it('the turn clock firing on a stranded activation: recorded, the stuck seat concedes, the process is untouched', () => {
    const h = harness();
    const g = h.host.resolveGuest(undefined, 'Hu');
    const other = h.host.resolveGuest(undefined, 'Two');
    const match = h.host.create(g.id, { maxPlayers: 3, aiFill: 'casual', turnSeconds: 30, responseSeconds: 10 });
    h.host.join(other.id, match.id);
    h.host.start(g.id, match.id, 'fault-seed');
    h.host.tableReady(g.id, match.id);
    h.host.tableReady(other.id, match.id);
    const s = match.state!;
    const seat = s.players.findIndex((_, i) => match.seats[i].kind === 'human');
    s.turn.active = seat;
    strand(s);
    h.host.kick(match);
    expect(() => h.advance(31_000)).not.toThrow();
    expect(h.counts.some((c) => c.metric === 'matchFaults' && c.attrs['wizwar.fault.kind'] === 'timer')).toBe(true);
    expect(match.state!.players[seat].alive).toBe(false);
    expect(match.state!.turn.activation).toBeUndefined();
  });
});
