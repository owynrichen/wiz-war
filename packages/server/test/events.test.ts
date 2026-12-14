import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { InMemoryMetricExporter, AggregationTemporality, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { closeCategory, guestHash } from '../src/events.js';
import { MatchManager, type ServerMessage } from '../src/match.js';
import { startServer } from '../src/server.js';
import { MemoryStore } from '../src/store.js';
import { initTelemetry, tracer, type JsonLogRecord } from '../src/telemetry.js';
import { context, trace } from '@opentelemetry/api';

function capture() {
  const lines: JsonLogRecord[] = [];
  initTelemetry({ version: '9.9.9', write: (l) => lines.push(JSON.parse(l)) });
  return lines;
}
const named = (lines: JsonLogRecord[], name: string) => lines.filter((l) => l.eventName === name);

function harness(store?: MemoryStore) {
  const timers: { fn: () => void; at: number; id: number }[] = [];
  let now = 1_000_000;
  let id = 1;
  const m = new MatchManager({
    send: (_g: string, _msg: ServerMessage) => {},
    store,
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
  return { m, advance };
}

/** Nothing in the records names a guest: no ids, tokens or display names. */
function expectNoPii(lines: JsonLogRecord[], secrets: string[]) {
  const text = JSON.stringify(lines);
  for (const s of secrets) expect(text).not.toContain(s);
  for (const l of lines) expect(l.attributes['wizwar.guest.id']).toBeUndefined();
}

describe('match lifecycle events (wiz-war-4wk)', () => {
  it('logs created, joined, started, left and ended with outcome, turns and length, carrying trace ids', () => {
    const lines = capture();
    const { m, advance } = harness();
    const a = m.authenticate(undefined, 'Annabel').guest;
    const b = m.authenticate(undefined, 'Bartholomew').guest;
    const span = tracer().startSpan('test');
    const match = context.with(trace.setSpan(context.active(), span), () => m.create(a.id, { maxPlayers: 3, aiFill: 'casual', optionalRules: { treasureHunt: true } as any }));
    span.end();
    m.join(b.id, match.id);
    // options changed in the lobby: the started event carries the final ones (wiz-war-wu30)
    m.configure(a.id, match.id, { settings: { optionalRules: { refillHand: true, heavyItems: true } } });
    m.start(a.id, match.id, 'seed-1');
    advance(5000);
    m.leave(b.id);
    m.leave(a.id);

    const created = named(lines, 'wizwar.match.created')[0];
    expect(created.severityText).toBe('INFO');
    expect(created.body).toBe('wizwar.match.created');
    expect(created.trace_id).toBe(span.spanContext().traceId);
    expect(created.span_id).toBe(span.spanContext().spanId);
    expect(created.attributes).toMatchObject({ 'wizwar.match.id': match.id, 'wizwar.match.seats': 3, 'wizwar.match.ai_fill': 'casual', 'wizwar.guest.hash': guestHash(a.id) });

    expect(named(lines, 'wizwar.match.player_joined')[0].attributes).toMatchObject({ 'wizwar.seat.index': 1, 'wizwar.guest.hash': guestHash(b.id) });
    expect(named(lines, 'wizwar.match.started')[0].attributes).toMatchObject({
      'wizwar.match.players': 3,
      'wizwar.match.ai_seats': 1,
      'wizwar.match.human_seats': 2,
      'wizwar.match.optional_rules': ['heavyItems', 'refillHand'],
      'wizwar.match.expansions': [],
      'wizwar.match.deck': 'schools',
      'wizwar.match.custom_spellbook': 'off',
    });
    expect(named(lines, 'wizwar.match.player_left')[0].attributes).toMatchObject({ 'wizwar.reason': 'left', 'wizwar.match.status': 'playing' });

    const ended = named(lines, 'wizwar.match.ended');
    if (match.status === 'finished') {
      expect(ended).toHaveLength(1);
      expect(ended[0].attributes['wizwar.match.outcome']).toMatch(/^(human_won|ai_won|none)$/);
      expect(ended[0].attributes['wizwar.reason']).toBe('forfeit');
      expect(typeof ended[0].attributes['wizwar.match.turns']).toBe('number');
      expect(typeof ended[0].attributes['wizwar.match.duration']).toBe('number');
    }
    expectNoPii(lines, [a.id, b.id, a.token, b.token, 'Annabel', 'Bartholomew']);
  });

  it('ends a two-player match with the winner as outcome', () => {
    const lines = capture();
    const { m } = harness();
    const a = m.authenticate(undefined, 'Ann').guest;
    const b = m.authenticate(undefined, 'Bob').guest;
    const match = m.create(a.id, { maxPlayers: 2 });
    m.join(b.id, match.id);
    m.start(a.id, match.id, 'seed-2');
    m.leave(b.id);
    const ended = named(lines, 'wizwar.match.ended');
    expect(ended).toHaveLength(1);
    expect(ended[0].attributes).toMatchObject({ 'wizwar.match.outcome': 'human_won', 'wizwar.reason': 'forfeit', 'wizwar.match.players': 2 });
  });

  it('warns when a lobby is abandoned', () => {
    const lines = capture();
    const { m } = harness();
    const a = m.authenticate(undefined, 'Ann').guest;
    const match = m.create(a.id, {});
    m.leave(a.id);
    const ab = named(lines, 'wizwar.match.abandoned')[0];
    expect(ab.severityText).toBe('WARN');
    expect(ab.attributes['wizwar.match.id']).toBe(match.id);
  });

  it('warns on timeouts and logs the AI taking over after a disconnect', () => {
    const lines = capture();
    const { m, advance } = harness();
    const a = m.authenticate(undefined, 'Ann').guest;
    const b = m.authenticate(undefined, 'Bob').guest;
    const match = m.create(a.id, { maxPlayers: 2, reconnectSeconds: 30, disconnectPolicy: 'ai', turnSeconds: 60, responseSeconds: 10 });
    m.join(b.id, match.id);
    m.start(a.id, match.id, 'seed-3');
    m.disconnect(b.id);
    expect(named(lines, 'wizwar.match.player_disconnected')[0].attributes).toMatchObject({ 'wizwar.seat.index': 1, 'wizwar.guest.hash': guestHash(b.id) });
    advance(31_000);
    const dcTimeout = named(lines, 'wizwar.match.timed_out').find((l) => l.attributes['wizwar.reason'] === 'reconnect_window')!;
    expect(dcTimeout.severityText).toBe('WARN');
    expect(named(lines, 'wizwar.match.ai_takeover')[0].attributes).toMatchObject({ 'wizwar.seat.index': 1, 'wizwar.reason': 'disconnected' });
    advance(200_000); // the human (s0) runs out of time too
    const turn = named(lines, 'wizwar.match.timed_out').find((l) => l.attributes['wizwar.reason'] === 'turn' || l.attributes['wizwar.reason'] === 'response');
    expect(turn?.severityText).toBe('WARN');
    m.join(b.id, match.id);
    expect(named(lines, 'wizwar.match.player_reconnected')[0].attributes['wizwar.ai.took_over']).toBe(true);
    expectNoPii(lines, [a.id, b.id, a.token, b.token]);
  });

  it('logs matches restored after a restart', () => {
    const store = new MemoryStore();
    const { m } = harness(store);
    const a = m.authenticate(undefined, 'Ann').guest;
    const match = m.create(a.id, { maxPlayers: 2, aiFill: 'casual' });
    m.start(a.id, match.id, 'seed-4');
    m.shutdown?.();
    const lines = capture();
    harness(store);
    expect(named(lines, 'wizwar.match.restored')[0].attributes).toMatchObject({ 'wizwar.match.id': match.id, 'wizwar.match.status': 'playing' });
  });

  it('counts matches started and ended', async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 60_000 });
    initTelemetry({ write: () => {}, metricReaders: [reader] });
    const { m } = harness();
    const a = m.authenticate(undefined, 'Ann').guest;
    const b = m.authenticate(undefined, 'Bob').guest;
    const match = m.create(a.id, { maxPlayers: 2 });
    m.join(b.id, match.id);
    m.start(a.id, match.id, 'seed-5');
    m.leave(b.id);
    const { resourceMetrics } = await reader.collect();
    const all = resourceMetrics.scopeMetrics.flatMap((s) => s.metrics);
    const pts = (n: string) => all.find((x) => x.descriptor.name === n)?.dataPoints as { attributes: Record<string, unknown>; value: number }[];
    expect(pts('wizwar.matches.started')[0]).toMatchObject({ value: 1, attributes: { 'wizwar.match.has_ai': false } });
    expect(pts('wizwar.matches.ended')[0]).toMatchObject({ value: 1, attributes: { 'wizwar.match.outcome': 'human_won', 'wizwar.reason': 'forfeit' } });
  });

  it('maps close codes to categories', () => {
    expect(closeCategory(1000)).toBe('normal');
    expect(closeCategory(1006)).toBe('abnormal');
    expect(closeCategory(1008)).toBe('policy');
    expect(closeCategory(4001)).toBe('application');
    expect(closeCategory(1234)).toBe('other');
  });
});

describe('connection events (wiz-war-4wk)', () => {
  it('logs open, authenticated, reconnect, closed and replay downloads without identifying anyone', async () => {
    const lines = capture();
    const srv = await startServer(0);
    try {
      const connect = async () => {
        const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
        const msgs: any[] = [];
        ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
        await new Promise((ok) => ws.on('open', ok));
        return { ws, msgs };
      };
      const until = async (f: () => boolean) => {
        for (let i = 0; i < 200 && !f(); i++) await new Promise((ok) => setTimeout(ok, 10));
      };
      const a = await connect();
      a.ws.send(JSON.stringify({ t: 'auth', name: 'Zebedee' }));
      await until(() => a.msgs.some((x) => x.t === 'welcome'));
      const w = a.msgs.find((x) => x.t === 'welcome');
      a.ws.close(1000);
      await until(() => named(lines, 'wizwar.connection.closed').length > 0);
      const b = await connect();
      b.ws.send(JSON.stringify({ t: 'auth', token: w.token }));
      await until(() => named(lines, 'wizwar.connection.reconnect').length > 0);
      b.ws.close();
      await until(() => named(lines, 'wizwar.connection.closed').length > 1);

      expect(named(lines, 'wizwar.connection.open').length).toBe(2);
      expect(named(lines, 'wizwar.connection.authenticated')[0].attributes).toMatchObject({ 'wizwar.auth.status': 'new', 'wizwar.guest.hash': guestHash(w.guestId) });
      expect(named(lines, 'wizwar.connection.reconnect')[0].attributes['wizwar.auth.status']).toBe('ok');
      const closed = named(lines, 'wizwar.connection.closed')[0];
      expect(closed.attributes).toMatchObject({ 'websocket.close.code': 1000, 'wizwar.close.reason': 'normal', 'wizwar.authenticated': true });
      expectNoPii(lines, [w.guestId, w.token, 'Zebedee']);
    } finally {
      await srv.close();
    }
  });

  it('logs a replay download', async () => {
    const lines = capture();
    const srv = await startServer(0);
    try {
      const m = srv.manager;
      const a = m.authenticate(undefined, 'Ann').guest;
      const b = m.authenticate(undefined, 'Bob').guest;
      const match = m.create(a.id, { maxPlayers: 2 });
      m.join(b.id, match.id);
      m.start(a.id, match.id, 'seed-6');
      m.leave(b.id);
      const res = await fetch(`http://localhost:${srv.port}/api/matches/${match.id}/replay`);
      expect(res.status).toBe(200);
      expect(named(lines, 'wizwar.match.replay_downloaded')[0].attributes['wizwar.match.id']).toBe(match.id);
    } finally {
      await srv.close();
    }
  });
});
