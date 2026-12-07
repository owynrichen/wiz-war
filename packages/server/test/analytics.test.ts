import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyActionMut, newGame } from '@wizwar/engine';
import { chooseAction } from '@wizwar/ai';
import { matchConfig, MatchManager } from '../src/match.js';
import { startServer } from '../src/server.js';
import type { StoredMatch } from '../src/store.js';
import { initTelemetry } from '../src/telemetry.js';
import { AggregationTemporality, InMemoryMetricExporter, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import {
  AnalyticsStore,
  analyticsSecret,
  computeActivity,
  emptyAggregates,
  geoFromHeaders,
  pseudonymId,
  formatReport,
  mergeAggregates,
  summarizeMatch,
  uxEventsFromOtlp,
  type UxEvent,
} from '../src/analytics.js';

// wiz-war-zkq: gameplay analytics (docs/architecture/observability.md#gameplay-analytics)

const DAY = 86_400_000;
const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'wizwar-analytics-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** An AI-filled match played to the end synchronously; returns the finished records the manager reported. */
function playMatch(seed: string, concede = false) {
  const queue: (() => void)[] = [];
  const recorded: StoredMatch[] = [];
  const m = new MatchManager({ send: () => {}, aiDelay: 0, schedule: (fn) => (queue.push(fn), queue.length), cancel: () => {}, analytics: { recordMatch: (r) => recorded.push(structuredClone(r)) } });
  const g = m.resolveGuest(undefined, 'Analyst');
  const match = m.create(g.id, { maxPlayers: 2, aiFill: 'tactical', name: 'Stats' });
  m.start(g.id, match.id, seed);
  if (concede) m.action(g.id, match.id, { type: 'concede' });
  // the human seat plays like the AI, until the match ends (or a generous step limit)
  for (let i = 0; i < 20_000 && match.status !== 'finished'; i++) {
    if (queue.length) {
      queue.shift()!();
      continue;
    }
    if (m.actor(match) !== 's0') break;
    const a = chooseAction(match.state!, 's0', { style: 'tactical', seed: i });
    if (!a) break;
    m.action(g.id, match.id, a);
  }
  return { m, match, recorded };
}

const otlpLogs = (records: { eventName?: string; attrs: Record<string, unknown> }[]) => ({
  resourceLogs: [
    {
      resource: { attributes: [] },
      scopeLogs: [
        {
          scope: { name: 'wizwar-client' },
          logRecords: records.map((r) => ({
            timeUnixNano: String(BigInt(Date.now()) * 1_000_000n),
            severityText: 'INFO',
            body: { stringValue: r.eventName ?? 'x' },
            ...(r.eventName ? { eventName: r.eventName } : {}),
            attributes: Object.entries(r.attrs).map(([key, v]) => ({ key, value: typeof v === 'number' ? { intValue: v } : typeof v === 'boolean' ? { boolValue: v } : { stringValue: v } })),
          })),
        },
      ],
    },
  ],
});

describe('match aggregates', () => {
  it('a conceded match: outcome, seats, length and the concede death', () => {
    const { match, recorded } = playMatch('concede-seed', true);
    expect(match.status).toBe('finished');
    expect(recorded).toHaveLength(1);
    const { agg } = summarizeMatch(recorded[0]);
    expect(agg.matches).toBe(1);
    expect(agg.outcomes).toEqual({ concede: 1 });
    expect(agg.seats.human).toEqual({ seats: 1, wins: 0 });
    expect(agg.seats['ai:tactical']).toEqual({ seats: 1, wins: 1 });
    expect(agg.deaths.concede).toBe(1);
    expect(agg.turns.total).toBeGreaterThanOrEqual(1);
    expect(agg.minutes.count).toBe(1);
    // no guest ids, names or tokens
    expect(JSON.stringify(agg)).not.toMatch(/Analyst|(?<![0-9a-z])g-[0-9a-f]{8}/);
  });

  it('counts card plays, counters, boosts, deaths and captures exactly as the replayed log shows', () => {
    const { match, recorded } = playMatch('analytics-full');
    expect(match.status).toBe('finished');
    expect(recorded).toHaveLength(1);
    // count against a plain replay of the same actions
    const rec: StoredMatch = {
      version: 1,
      id: match.id,
      hostId: '',
      status: 'finished',
      settings: match.settings,
      seats: match.seats,
      createdAt: 0,
      updatedAt: 12 * 60_000,
      seed: match.seed!,
      actions: match.actions,
    };
    const { agg } = summarizeMatch(rec);
    const state = newGame(matchConfig(rec.id, rec.settings, rec.seats, rec.seed));
    for (const a of rec.actions) applyActionMut(state, a);
    expect(state.winner).toBeTruthy();
    const byType = (t: string) => state.log.filter((e) => e.type === t).length;
    const casts = match.actions.filter((a) => a.action.type === 'cast' || a.action.type === 'useItem').length;
    expect(Object.values(agg.cards).reduce((n, c) => n + c.plays, 0)).toBe(casts);
    expect(Object.values(agg.schools).reduce((n, c) => n + c.plays, 0)).toBe(casts);
    expect(Object.values(agg.counters).reduce((n, c) => n + c, 0)).toBe(byType('counter'));
    expect(agg.boosts).toBe(byType('boost'));
    expect(Object.values(agg.deaths).reduce((n, c) => n + c, 0)).toBe(byType('death'));
    expect(agg.turns.total).toBe(state.turn.number);
    expect(agg.minutes.total).toBe(12);
    expect(agg.minutes.histogram).toEqual({ '<=15': 1 });
    const wins = Object.values(agg.seats).reduce((n, s) => n + s.wins, 0);
    expect(wins).toBe(state.winner ? 1 : 0);
    for (const c of Object.values(agg.cards)) expect(c.wins).toBeLessThanOrEqual(c.players);
    expect(agg.treasureCaptures).toBeGreaterThanOrEqual(0);
  });

  it('merges by adding every count', () => {
    const a = emptyAggregates();
    const b = { ...emptyAggregates(), matches: 2, cards: { x: { plays: 3, players: 1, wins: 1 } }, ux: { 'wizwar.ux.screen': { 'wizwar.screen=menu': 4 } } };
    mergeAggregates(a, b);
    mergeAggregates(a, b);
    expect(a.matches).toBe(4);
    expect(a.cards.x).toEqual({ plays: 6, players: 2, wins: 2 });
    expect(a.ux['wizwar.ux.screen']['wizwar.screen=menu']).toBe(8);
  });
});

describe('UX events', () => {
  it('keeps allowlisted events and attributes only', () => {
    const evs = uxEventsFromOtlp(
      otlpLogs([
        {
          eventName: 'wizwar.ux.tutorial',
          attrs: { 'wizwar.tutorial.id': 'basic', 'wizwar.tutorial.step': 'move-1', 'wizwar.tutorial.outcome': 'reached', 'wizwar.guest.id': 'g-1a2b3c4d', other: 1 },
        },
        { eventName: 'wizwar.client.asset.failed', attrs: { a: 'b' } },
        { eventName: 'wizwar.ux.setting', attrs: { 'wizwar.setting.key': 'graphics.quality', 'wizwar.setting.value': 'some free text with spaces' } },
        { attrs: { 'event.name': 'wizwar.ux.screen', 'wizwar.screen': 'library' } },
      ]),
    );
    expect(evs.map((e) => e.name)).toEqual(['wizwar.ux.tutorial', 'wizwar.ux.setting', 'wizwar.ux.screen']);
    expect(evs[0].attrs).toEqual({ 'wizwar.tutorial.id': 'basic', 'wizwar.tutorial.step': 'move-1', 'wizwar.tutorial.outcome': 'reached' });
    expect(evs[1].attrs).toEqual({ 'wizwar.setting.key': 'graphics.quality' });
    expect(evs[2].attrs).toEqual({ 'wizwar.screen': 'library' });
  });
});

describe('retention', () => {
  it('folds raw day files into aggregates after N days, deletes them, and keeps the totals', () => {
    const dir = tmp();
    let now = Date.UTC(2026, 0, 1, 12);
    const store = new AnalyticsStore(dir, 7, () => now, null);
    const ev = (outcome: string): UxEvent => ({ t: now, name: 'wizwar.ux.tutorial', attrs: { 'wizwar.tutorial.id': 'basic', 'wizwar.tutorial.step': 'intro', 'wizwar.tutorial.outcome': outcome } });
    store.ingest([ev('reached'), ev('reached'), ev('left')]);
    const { recorded } = playMatch('retained', true);
    expect(store.recordMatch(recorded[0])).toBe(true);
    expect(store.recordMatch({ ...recorded[0], actions: [{ playerId: 's9', action: { type: 'concede' } }] })).toBe(false);
    const before = store.report();
    expect(before.agg.matches).toBe(1);
    expect(before.agg.ux['wizwar.ux.tutorial']['wizwar.tutorial.id=basic|wizwar.tutorial.outcome=reached|wizwar.tutorial.step=intro']).toBe(2);
    expect(store.purge()).toBe(0);
    now += 8 * DAY;
    store.ingest([ev('completed')]);
    expect(store.purge()).toBe(2);
    expect(readdirSync(store.dir).sort()).toEqual(['aggregates.json', `events-2026-01-09.jsonl`]);
    const after = store.report();
    expect(after.foldedThrough).toBe('2026-01-01');
    expect(after.agg.matches).toBe(1);
    expect(after.agg.ux['wizwar.ux.tutorial']).toEqual({
      'wizwar.tutorial.id=basic|wizwar.tutorial.outcome=reached|wizwar.tutorial.step=intro': 2,
      'wizwar.tutorial.id=basic|wizwar.tutorial.outcome=left|wizwar.tutorial.step=intro': 1,
      'wizwar.tutorial.id=basic|wizwar.tutorial.outcome=completed|wizwar.tutorial.step=intro': 1,
    });
    // folding twice never double counts
    expect(store.purge()).toBe(0);
    expect(store.report().agg.matches).toBe(1);
    expect(formatReport(after)).toContain('Tutorial funnel');
  });

  it('backfills finished stored matches inside the window, once', async () => {
    const dir = tmp();
    const { FileStore } = await import('../src/store.js');
    const files = new FileStore(dir);
    const { recorded } = playMatch('backfill', true);
    files.saveMatch({ ...recorded[0], updatedAt: Date.now() });
    files.saveMatch({ ...recorded[0], id: 'old', updatedAt: Date.now() - 60 * DAY });
    const store = new AnalyticsStore(dir, 30);
    expect(store.report().agg.matches).toBe(1);
    store.recordMatch({ ...recorded[0], updatedAt: Date.now() });
    expect(store.report().agg.matches).toBe(1);
  });
});

describe('analytics on the server', () => {
  it('stores UX events from the relay without a collector, drops them on opt-out, and reports behind a token', async () => {
    const dir = tmp();
    const analytics = new AnalyticsStore(dir, 30, Date.now, null);
    const srv = await startServer(0, { env: {}, analytics, analyticsToken: 'sekrit' });
    const post = (body: unknown, headers: Record<string, string> = {}) =>
      fetch(`http://localhost:${srv.port}/api/telemetry/v1/logs`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    try {
      const body = otlpLogs([{ eventName: 'wizwar.ux.screen', attrs: { 'wizwar.screen': 'library' } }]);
      expect((await post(body)).status).toBe(200);
      expect((await post(body, { 'Sec-GPC': '1' })).status).toBe(200);
      expect((await post(body, { 'X-Wizwar-Telemetry': 'off' })).status).toBe(200);
      expect(analytics.report().agg.ux['wizwar.ux.screen']).toEqual({ 'wizwar.screen=library': 1 });
      expect((await fetch(`http://localhost:${srv.port}/api/analytics`)).status).toBe(404);
      expect((await fetch(`http://localhost:${srv.port}/api/analytics`, { headers: { Authorization: 'Bearer nope' } })).status).toBe(404);
      const ok = await fetch(`http://localhost:${srv.port}/api/analytics`, { headers: { Authorization: 'Bearer sekrit' } });
      expect(ok.status).toBe(200);
      expect((await ok.json()).agg.ux['wizwar.ux.screen']['wizwar.screen=library']).toBe(1);
    } finally {
      await srv.close();
    }
  });
});

describe('pseudonymous analytics (wiz-war-qvk)', () => {
  it('keeps one player id across restarts with the same secret, and a different one with another', () => {
    const dir = tmp();
    const a = analyticsSecret(dir, {});
    expect(statSync(join(dir, 'analytics-id.secret')).mode & 0o777).toBe(0o600);
    expect(analyticsSecret(dir, {})).toBe(a);
    expect(new AnalyticsStore(dir, 30, Date.now, null).secret).toBe(a);
    expect(pseudonymId(a, 'g-1234abcd')).toBe(pseudonymId(analyticsSecret(dir, {}), 'g-1234abcd'));
    expect(pseudonymId(a, 'g-1234abcd')).not.toContain('1234abcd');
    expect(pseudonymId('other', 'g-1234abcd')).not.toBe(pseudonymId(a, 'g-1234abcd'));
    expect(analyticsSecret(dir, { ANALYTICS_ID_SECRET: 'env' })).toBe('env');
    expect(analyticsSecret(tmp(), {})).not.toBe(a);
  });

  it('takes country, region and city from the headers, never postal code, coordinates or metro code', () => {
    const h = {
      'cf-ipcountry': 'nz',
      'cf-ipcontinent': 'OC',
      'cf-region-code': 'WGN',
      'cf-region': 'Wellington',
      'cf-ipcity': 'Wellington',
      'cf-postal-code': '6011',
      'cf-iplatitude': '-41.29',
      'cf-iplongitude': '174.78',
      'cf-metro-code': '0',
      'x-forwarded-for': '203.0.113.9',
    };
    expect(geoFromHeaders(h)).toEqual({ country: 'NZ', continent: 'OC', region: 'WGN', city: 'Wellington' });
    expect(geoFromHeaders({ 'cf-ipcountry': 'XX', 'cf-ipcity': 'Somewhere' })).toEqual({});
    expect(geoFromHeaders({ 'cf-ipcountry': 'US', 'cf-ipcity': '90210' })).toEqual({ country: 'US' });
    expect(geoFromHeaders({})).toEqual({});
  });

  it('pseudonymises the guest id and stores the location from the relay request, with no address', async () => {
    const dir = tmp();
    const analytics = new AnalyticsStore(dir, 30, Date.now, null, 'secret-1');
    const srv = await startServer(0, { env: {}, analytics });
    try {
      const body = otlpLogs([
        {
          eventName: 'wizwar.ux.screen',
          attrs: { 'wizwar.screen': 'menu', 'wizwar.guest.id': 'g-1234abcd', 'wizwar.analytics.id': 'ab'.repeat(16), 'wizwar.device.class': 'phone', 'wizwar.browser': 'safari', 'wizwar.view': '3d' },
        },
      ]);
      const res = await fetch(`http://localhost:${srv.port}/api/telemetry/v1/logs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-IPCountry': 'DE', 'CF-IPCity': 'Berlin', 'CF-Postal-Code': '10115', 'CF-IPLatitude': '52.52', 'X-Forwarded-For': '198.51.100.7' },
        body: JSON.stringify(body),
      });
      expect(res.status).toBe(200);
      const raw = readdirSync(analytics.dir)
        .map((f) => readFileSync(join(analytics.dir, f), 'utf8'))
        .join('');
      const ev = JSON.parse(raw.trim()) as UxEvent;
      expect(ev).toMatchObject({ player: pseudonymId('secret-1', 'g-1234abcd'), device: 'ab'.repeat(16), country: 'DE', city: 'Berlin', ctx: { deviceClass: 'phone', browser: 'safari', view: '3d' } });
      for (const bad of ['g-1234abcd', '10115', '52.52', '198.51.100.7', '127.0.0.1', '::1']) expect(raw).not.toContain(bad);
      // opted out: nothing stored
      await fetch(`http://localhost:${srv.port}/api/telemetry/v1/logs`, { method: 'POST', headers: { 'Content-Type': 'application/json', DNT: '1' }, body: JSON.stringify(body) });
      expect(analytics.report().activity.daily[new Date().toISOString().slice(0, 10)]).toEqual({ players: 1, devices: 1 });
    } finally {
      await srv.close();
    }
  });

  it('puts human seats in match summaries as pseudonymous ids with their location', () => {
    const dir = tmp();
    const store = new AnalyticsStore(dir, 30, Date.now, null, 's');
    const { recorded } = playMatch('pseudo', true);
    const seat = recorded[0].seats.find((x) => x.kind === 'human') as { guestId: string };
    store.noteGuest(seat.guestId, { country: 'FR', region: 'IDF', city: 'Paris' });
    store.recordMatch(recorded[0]);
    const raw = readdirSync(store.dir)
      .map((f) => readFileSync(join(store.dir, f), 'utf8'))
      .join('');
    expect(raw).not.toContain(seat.guestId);
    expect(JSON.parse(raw).players).toEqual([{ id: pseudonymId('s', seat.guestId), country: 'FR', region: 'IDF', city: 'Paris' }]);
    const r = store.report();
    expect(r.activity.cities).toEqual({ 'FR/IDF/Paris': 1 });
    expect(formatReport(r)).toContain('FR/IDF/Paris: 1');
  });

  it('reports active players per day and month, returns, countries and devices, and keeps them after folding', () => {
    const dir = tmp();
    let now = Date.UTC(2026, 2, 1, 12);
    const store = new AnalyticsStore(dir, 10, () => now, null, 's');
    const ev = (player: string, device: string, country?: string): UxEvent => ({
      t: now,
      name: 'wizwar.ux.screen',
      attrs: { 'wizwar.screen': 'menu' },
      player,
      device,
      country,
      ctx: { deviceClass: 'desktop', browser: 'firefox' },
    });
    store.ingest([ev('pa', 'a'.repeat(32), 'NZ'), ev('pb', 'b'.repeat(32), 'AU'), ev('pa', 'a'.repeat(32), 'NZ')]);
    now += DAY;
    store.ingest([ev('pa', 'a'.repeat(32), 'NZ')]);
    now += 6 * DAY;
    store.ingest([ev('pb', 'c'.repeat(32))]);
    const r = store.report();
    expect(r.activity.daily['2026-03-01']).toEqual({ players: 2, devices: 2 });
    expect(r.activity.monthly['2026-03']).toEqual({ players: 2, devices: 3 });
    expect(r.activity.cohorts['2026-03-01']).toEqual({ size: 2, d1: 1, d7: 1 });
    expect(r.activity.countries).toEqual({ NZ: 2, AU: 1, unknown: 1 });
    expect(r.activity.deviceClasses).toEqual({ desktop: 4 });
    const text = formatReport(r);
    for (const s of ['2026-03: players 2, devices 3', 'day 1 1 (50.0%)', 'NZ: 2', 'firefox: 4']) expect(text).toContain(s);
    now += 4 * DAY;
    expect(store.purge()).toBe(1);
    const folded = readFileSync(join(store.dir, 'aggregates.json'), 'utf8');
    expect(folded).not.toMatch(/"pa"|"pb"|aaaa/);
    const after = store.report();
    expect(after.activity.cohorts['2026-03-01']).toEqual({ size: 2, d1: 1, d7: 1 });
    expect(after.activity.monthly['2026-03']).toEqual({ players: 2, devices: 3 });
    expect(after.activity.countries).toEqual({ NZ: 2, AU: 1, unknown: 1 });
    expect(computeActivity([], new Map())).toMatchObject({ daily: {} });
  });
});

describe('analytics metrics (wiz-war-s4v.21.7)', () => {
  it('counts seats, schools, cards, length and the tutorial funnel with bounded attributes only', async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 60_000 });
    initTelemetry({ write: () => {}, metricReaders: [reader] });
    const store = new AnalyticsStore(tmp(), 7, Date.now, null);
    const { recorded } = playMatch('metrics');
    expect(store.recordMatch(recorded[0])).toBe(true);
    const ev = (step: string, outcome = 'reached', id = 'basic'): UxEvent => ({
      t: Date.now(),
      name: 'wizwar.ux.tutorial',
      attrs: { 'wizwar.tutorial.id': id, 'wizwar.tutorial.step': step, 'wizwar.tutorial.outcome': outcome },
    });
    store.ingest([ev('welcome'), ev('move'), ev('move', 'left'), ev('made-up'), ev('welcome', 'bogus'), ev('welcome', 'reached', 'nope')]);
    const { resourceMetrics } = await reader.collect();
    const all = resourceMetrics.scopeMetrics.flatMap((s) => s.metrics);
    const pts = (n: string) => (all.find((x) => x.descriptor.name === n)?.dataPoints ?? []) as { attributes: Record<string, unknown>; value: number }[];
    const seats = pts('wizwar.analytics.seats');
    expect(seats.reduce((n, p) => n + p.value, 0)).toBe(2);
    expect(seats.filter((p) => p.attributes['wizwar.seat.won']).reduce((n, p) => n + p.value, 0)).toBe(1);
    expect(new Set(seats.map((p) => p.attributes['wizwar.seat.style']))).toEqual(new Set(['human', 'tactical']));
    expect(pts('wizwar.analytics.card_plays').length).toBeGreaterThan(0);
    expect(pts('wizwar.analytics.match.turns')).toHaveLength(1);
    expect(pts('wizwar.analytics.match.duration')).toHaveLength(1);
    const tut = pts('wizwar.analytics.tutorial');
    expect(tut.map((p) => `${p.attributes['wizwar.tutorial.step']}:${p.attributes['wizwar.tutorial.outcome']}=${p.value}`).sort()).toEqual([
      '01-welcome:reached=1',
      '02-move:left=1',
      '02-move:reached=1',
    ]);
  });
});
