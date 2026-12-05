import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyActionMut, newGame } from '@wizwar/engine';
import { chooseAction } from '@wizwar/ai';
import { matchConfig, MatchManager } from '../src/match.js';
import { startServer } from '../src/server.js';
import type { StoredMatch } from '../src/store.js';
import { AnalyticsStore, emptyAggregates, formatReport, mergeAggregates, summarizeMatch, uxEventsFromOtlp, type UxEvent } from '../src/analytics.js';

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
    expect(JSON.stringify(agg)).not.toMatch(/Analyst|g-[0-9a-f]{8}/);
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
