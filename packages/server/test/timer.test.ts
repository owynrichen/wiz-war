import { describe, expect, it } from 'vitest';
import { listActions } from '@wizwar/engine';
import { MatchManager, MAX_TIMEOUTS, type Match, type ServerMessage } from '../src/match.js';

function harness() {
  const inbox = new Map<string, ServerMessage[]>();
  const timers: { fn: () => void; at: number; id: number }[] = [];
  let now = 1_000_000;
  let id = 1;
  const m = new MatchManager({
    send: (g, msg) => inbox.set(g, [...(inbox.get(g) ?? []), msg]),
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
  return { m, advance, last };
}

/** Human (s0) vs a casual AI; returns once it is the human's own turn with no prompt pending. */
function humanTurn(settings: Record<string, unknown> = {}) {
  const h = harness();
  const g = h.m.resolveGuest(undefined, 'Hu');
  const match = h.m.create(g.id, { maxPlayers: 2, aiFill: 'casual', turnSeconds: 60, responseSeconds: 10, ...settings });
  h.m.start(g.id, match.id, 'timer-seed');
  h.m.tableReady(g.id, match.id);
  waitForHuman(h, match);
  return { ...h, g, match };
}

function waitForHuman(h: ReturnType<typeof harness>, match: Match) {
  for (let i = 0; i < 2000; i++) {
    const s = match.state!;
    if (s.winner) return;
    if (h.m.actor(match) === 's0' && !s.pending.length && s.turn.phase === 'moveCast') return;
    if (h.m.actor(match) === 's0') {
      // answer any prompt quickly so we reach the human's own turn
      const p = s.pending[0];
      if (p?.kind === 'respond') h.m.action(match.seats[0].kind === 'human' ? (match.seats[0] as any).guestId : '', match.id, { type: 'respond', cardId: null });
      else h.advance(20_000);
      continue;
    }
    h.advance(20);
  }
  throw new Error('never reached the human turn');
}

describe('turn timer', () => {
  it('ends an idle human turn after turnSeconds and reports the clock to clients', () => {
    const h = humanTurn();
    const turn = h.match.state!.turn.number;
    const st = h.last(h.g.id, 'state');
    expect(st.timer).toMatchObject({ playerId: 's0', kind: 'turn' });
    expect(st.timer.remainingMs).toBe(60_000);
    h.advance(59_000);
    expect(h.match.state!.turn.number).toBe(turn);
    h.advance(1_500);
    expect(h.match.state!.turn.number).toBeGreaterThan(turn);
    expect(h.match.timeouts!.s0).toBe(1);
  });

  it('does not reset the clock when the player acts during the turn', () => {
    const h = humanTurn();
    const turn = h.match.state!.turn.number;
    h.advance(40_000);
    h.m.action(h.g.id, h.match.id, { type: 'endMoveCast' }); // now in Discard & Draw, same turn
    expect(h.last(h.g.id, 'state').timer.remainingMs).toBe(20_000);
    h.advance(20_500);
    expect(h.match.state!.turn.number).toBeGreaterThan(turn);
    // acting yourself resets the consecutive-timeout count
    expect(h.match.timeouts!.s0).toBe(1);
  });

  it(`hands an away player to the AI after ${MAX_TIMEOUTS} consecutive timeouts`, () => {
    const h = humanTurn({ disconnectPolicy: 'ai' });
    for (let i = 0; i < 30 && !(h.match.seats[0] as any).aiTakeover && !h.match.state!.winner; i++) h.advance(61_000);
    expect((h.match.seats[0] as any).aiTakeover).toBe(true);
    expect(h.match.timeouts!.s0).toBe(MAX_TIMEOUTS);
  });

  it('forfeits an away player when the policy is forfeit', () => {
    const h = humanTurn({ disconnectPolicy: 'forfeit' });
    for (let i = 0; i < 30 && !h.match.state!.winner; i++) h.advance(61_000);
    expect(h.match.state!.winner).toBe('s1');
    expect(h.match.state!.players[0].alive).toBe(false);
  });

  it('ends a match once every human has forfeited and left, instead of letting the AI seats play it out', () => {
    const h = harness();
    const g = h.m.resolveGuest(undefined, 'Hu');
    const match = h.m.create(g.id, { maxPlayers: 3, aiFill: 'casual', turnSeconds: 0, disconnectPolicy: 'forfeit', reconnectSeconds: 5 });
    h.m.start(g.id, match.id, 'abandon-seed');
    h.m.tableReady(g.id, match.id);
    h.advance(100);
    h.m.disconnect(g.id);
    h.advance(6_000);
    expect(match.state!.players[0].alive).toBe(false);
    expect(match.state!.winner).toBeTruthy();
    expect(match.status).toBe('finished');
    const actions = match.actions.length;
    h.advance(60_000);
    expect(match.actions.length).toBe(actions);
  });

  it('keeps playing for a connected human who was eliminated (they are still watching)', () => {
    const h = harness();
    const g = h.m.resolveGuest(undefined, 'Hu');
    const match = h.m.create(g.id, { maxPlayers: 3, aiFill: 'casual', turnSeconds: 0 });
    h.m.start(g.id, match.id, 'abandon-seed');
    h.m.tableReady(g.id, match.id);
    h.advance(100);
    h.m.action(g.id, match.id, { type: 'concede' });
    expect(match.state!.players[0].alive).toBe(false);
    expect(match.status).toBe('playing');
    const actions = match.actions.length;
    h.advance(200);
    expect(match.actions.length).toBeGreaterThan(actions);
  });

  it('acting resets the consecutive timeout count', () => {
    const h = humanTurn();
    h.advance(61_000);
    expect(h.match.timeouts!.s0).toBe(1);
    waitForHuman(h, h.match);
    h.m.action(h.g.id, h.match.id, { type: 'endMoveCast' });
    expect(h.match.timeouts!.s0).toBe(0);
  });

  it('auto-resolves a pending discard after responseSeconds', () => {
    const h = humanTurn();
    const s = h.match.state!;
    const p = s.players[0];
    while (p.hand.length < 9) p.hand.push(s.deck.pop()!);
    h.m.action(h.g.id, h.match.id, { type: 'endMoveCast' });
    h.m.action(h.g.id, h.match.id, { type: 'draw', count: 0 });
    expect(s.pending[0]).toMatchObject({ kind: 'discardToLimit', playerId: 's0' });
    expect(h.last(h.g.id, 'state').timer).toMatchObject({ kind: 'response', remainingMs: 10_000 });
    h.advance(10_500);
    expect(s.pending.some((d) => d.kind === 'discardToLimit' && d.playerId === 's0')).toBe(false);
    expect(s.log.some((l) => l.text === 'Hu discards 2 card(s).')).toBe(true);
    expect(p.hand.length).toBeLessThanOrEqual(7);
  });

  it('drops a prompt answer that arrives after the prompt closed, without an error (wiz-war-8sg)', () => {
    const h = humanTurn();
    const seq = h.match.state!.seq;
    expect(() => h.m.action(h.g.id, h.match.id, { type: 'respond', cardId: null })).not.toThrow();
    expect(() => h.m.action(h.g.id, h.match.id, { type: 'choose', optionIds: [] })).not.toThrow();
    expect(h.match.state!.seq).toBe(seq);
    expect(h.match.actions.at(-1)?.action.type).not.toBe('respond');
  });

  it('can be disabled', () => {
    const h = humanTurn({ turnSeconds: 0 });
    const turn = h.match.state!.turn.number;
    expect(h.last(h.g.id, 'state').timer).toBeNull();
    h.advance(10 * 60_000);
    expect(h.match.state!.turn.number).toBe(turn);
  });

  it('sanitizes turnSeconds', () => {
    const h = harness();
    const g = h.m.resolveGuest(undefined, 'S');
    expect(h.m.create(g.id, { turnSeconds: 5 }).settings.turnSeconds).toBe(30);
    expect(h.m.create(g.id, { turnSeconds: 99999 }).settings.turnSeconds).toBe(900);
    expect(h.m.create(g.id, { turnSeconds: -1 }).settings.turnSeconds).toBe(0);
  });

  describe('waits for loading tables (wiz-war-779)', () => {
    /** Two humans; s0 moves first. Nobody has reported a ready table yet. */
    function twoHumans() {
      const h = harness();
      const a = h.m.resolveGuest(undefined, 'A');
      const b = h.m.resolveGuest(undefined, 'B');
      const match = h.m.create(a.id, { maxPlayers: 2, aiFill: null, turnSeconds: 60, responseSeconds: 10 });
      h.m.join(b.id, match.id);
      h.m.start(a.id, match.id, 'timer-seed');
      return { ...h, a, b, match };
    }

    it('does not start the clock until every seated human is ready', () => {
      const h = twoHumans();
      const turn = h.match.state!.turn.number;
      expect(h.last(h.a.id, 'state')).toMatchObject({ timer: null, loading: true });
      h.advance(30_000);
      expect(h.match.state!.turn.number).toBe(turn);
      h.m.tableReady(h.a.id, h.match.id);
      expect(h.match.timer).toBeNull();
      h.m.tableReady(h.b.id, h.match.id);
      const st = h.last(h.a.id, 'state');
      expect(st.loading).toBeUndefined();
      expect(st.timer).toMatchObject({ kind: 'turn', remainingMs: 60_000 });
    });

    it('starts the clock after the load timeout if a table never reports ready', () => {
      const h = twoHumans();
      h.m.tableReady(h.a.id, h.match.id);
      h.advance(59_000);
      expect(h.match.timer).toBeNull();
      h.advance(1_000);
      expect(h.last(h.a.id, 'state').timer).toMatchObject({ kind: 'turn', remainingMs: 60_000 });
    });

    it('counts computer players as ready straight away', () => {
      const h = harness();
      const g = h.m.resolveGuest(undefined, 'Hu');
      const match = h.m.create(g.id, { maxPlayers: 2, aiFill: 'casual', turnSeconds: 60 });
      h.m.start(g.id, match.id, 'timer-seed');
      h.m.tableReady(g.id, match.id);
      expect(h.m.waitingForLoad(match)).toBe(false);
    });

    it('holds the turn clock while a reconnecting player reloads, keeping the time left', () => {
      const h = twoHumans();
      h.m.tableReady(h.a.id, h.match.id);
      h.m.tableReady(h.b.id, h.match.id);
      h.advance(20_000);
      h.m.greet(h.m.resolveGuest(h.b.token, undefined));
      expect(h.match.timer).toBeNull();
      h.advance(30_000);
      h.m.tableReady(h.b.id, h.match.id);
      expect(h.last(h.a.id, 'state').timer).toMatchObject({ kind: 'turn', remainingMs: 40_000 });
    });
  });
  describe('single player waits for the table (wiz-war-19o)', () => {
    /** One human and a computer player, with a seed where the computer moves first. */
    function aiFirst() {
      for (let i = 0; i < 50; i++) {
        const h = harness();
        const g = h.m.resolveGuest(undefined, 'Hu');
        const match = h.m.create(g.id, { maxPlayers: 2, aiFill: 'casual', turnSeconds: 60 });
        h.m.start(g.id, match.id, `solo-${i}`);
        if (h.m.actor(match) !== 's0') return { ...h, g, match };
      }
      throw new Error('no seed where the computer moves first');
    }

    it('computer players take no turn until the human table is ready', () => {
      const h = aiFirst();
      h.advance(30_000);
      expect(h.match.actions).toHaveLength(0);
      expect(h.last(h.g.id, 'state').loading).toBe(true);
      h.m.tableReady(h.g.id, h.match.id);
      h.advance(1_000);
      expect(h.match.actions.length).toBeGreaterThan(0);
    });

    it('starts anyway after the load timeout', () => {
      const h = aiFirst();
      h.advance(59_000);
      expect(h.match.actions).toHaveLength(0);
      h.advance(2_000);
      expect(h.match.actions.length).toBeGreaterThan(0);
    });

    it('pauses the computer players while a reconnecting human reloads', () => {
      const h = aiFirst();
      h.m.tableReady(h.g.id, h.match.id);
      h.m.disconnect(h.g.id);
      h.m.greet(h.m.resolveGuest(h.g.token, undefined));
      const n = h.match.actions.length;
      h.advance(30_000);
      expect(h.match.actions).toHaveLength(n);
      h.m.tableReady(h.g.id, h.match.id);
      h.advance(1_000);
      expect(h.match.actions.length).toBeGreaterThan(n);
    });
  });

  describe('multiplayer catch-up (wiz-war-19o)', () => {
    function lateJoiner() {
      const h = harness();
      const a = h.m.resolveGuest(undefined, 'A');
      const b = h.m.resolveGuest(undefined, 'B');
      const match = h.m.create(a.id, { maxPlayers: 2, aiFill: null, turnSeconds: 60, responseSeconds: 10 });
      h.m.join(b.id, match.id);
      h.m.start(a.id, match.id, 'timer-seed');
      h.m.tableReady(a.id, match.id);
      // A plays while B's table is still loading, until it is B's turn
      const guest = (pid: string) => (pid === 's0' ? a.id : b.id);
      for (let i = 0; i < 50 && h.m.actor(match) === 's0'; i++) {
        const acts = listActions(match.state!, 's0');
        const pick = acts.find((x) => x.action.type === 'endMoveCast') ?? acts.find((x) => x.action.type === 'draw') ?? acts[0];
        h.m.action(guest('s0'), match.id, pick.action);
      }
      return { ...h, a, b, match };
    }

    it('keeps a loading player on what they last saw, then sends the moves they missed', () => {
      const h = lateJoiner();
      const missed = h.match.actions.length;
      expect(missed).toBeGreaterThan(0);
      expect(h.last(h.b.id, 'state').view.log.length).toBeLessThan(h.match.state!.log.length);
      h.m.tableReady(h.b.id, h.match.id);
      const c = h.last(h.b.id, 'catchup');
      expect(c).toMatchObject({ missed });
      expect(c.views).toHaveLength(missed);
      expect(c.views.at(-1).log.length).toBe(h.match.state!.log.length);
      expect(h.last(h.b.id, 'state').view.log.length).toBe(h.match.state!.log.length);
    });

    it("holds the late player's own clock until the catch-up ends, or its time limit", () => {
      const h = lateJoiner();
      expect(h.m.actor(h.match)).toBe('s1');
      h.m.tableReady(h.b.id, h.match.id);
      expect(h.match.timer).toBeNull();
      h.m.caughtUp(h.b.id, h.match.id);
      expect(h.match.timer).toMatchObject({ playerId: 's1' });
      const h2 = lateJoiner();
      h2.m.tableReady(h2.b.id, h2.match.id);
      h2.advance(29_000);
      expect(h2.match.timer).toBeNull();
      h2.advance(1_000);
      expect(h2.match.timer).toMatchObject({ playerId: 's1' });
    });

    it('replays what a reconnecting player missed', () => {
      const h = lateJoiner();
      h.m.tableReady(h.b.id, h.match.id);
      h.m.caughtUp(h.b.id, h.match.id);
      h.m.disconnect(h.a.id);
      const acts = listActions(h.match.state!, 's1');
      h.m.action(h.b.id, h.match.id, (acts.find((x) => x.action.type === 'endMoveCast') ?? acts[0]).action);
      h.m.greet(h.m.resolveGuest(h.a.token, undefined));
      h.m.tableReady(h.a.id, h.match.id);
      expect(h.last(h.a.id, 'catchup')).toMatchObject({ missed: 1 });
    });
  });
});
