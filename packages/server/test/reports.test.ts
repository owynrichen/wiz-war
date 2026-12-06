import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { chooseAction } from '@wizwar/ai';
import { replayMatch } from '@wizwar/engine';
import { startServer } from '../src/server.js';
import { anonymiseReplay, ReportStore, sanitizeReport, serverLogsFor } from '../src/reports.js';
import type { RecentLog } from '../src/telemetry.js';

// wiz-war-3e3.16: player problem reports (docs/architecture/problem-reports.md)

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'wizwar-reports-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const DAY = 86_400_000;
const report = (extra: Record<string, unknown> = {}) => ({ category: 'gameplay', description: 'the door would not open', ...extra });

describe('sanitizeReport', () => {
  it('scrubs ids, e-mail addresses, query strings and drops secret-looking keys', () => {
    const r = sanitizeReport(
      report({
        description: 'mail me at a@b.co, guest g-0123abcd, token 6f1c2d3e-1111-2222-3333-444455556666',
        logs: [{ t: 1, level: 'WARN', body: 'GET https://x.test/api?token=abc failed' }],
        client: { version: '1.0', token: 'secret', playerName: 'Alice', 'display.dpr': 2 },
        settings: { 'graphics.quality': 'high' },
        traces: [
          { t: 1, kind: 'ws.action', traceId: 'a'.repeat(32), spanId: 'b'.repeat(16) },
          { traceId: 'nope', spanId: 'x' },
        ],
        contact: 'me@example.com',
      }),
    )!;
    expect(r.description).not.toMatch(/a@b\.co|g-0123abcd|6f1c2d3e/);
    expect(r.logs[0].body).toBe('GET https://x.test/api failed');
    expect(r.client).toEqual({ version: '1.0', 'display.dpr': 2 });
    expect(r.traces).toHaveLength(1);
    // the player chose to give a contact: kept as given
    expect(r.contact).toBe('me@example.com');
  });

  it('refuses reports without a category or text, and caps fields', () => {
    expect(sanitizeReport(report({ category: 'cheese' }))).toBeNull();
    expect(sanitizeReport(report({ description: '  ' }))).toBeNull();
    expect(sanitizeReport(null)).toBeNull();
    const r = sanitizeReport(report({ description: 'x'.repeat(5000), logs: Array.from({ length: 500 }, (_, i) => ({ t: i, body: 'y'.repeat(900) })), screenshot: 'data:image/png;base64,AAAA' }))!;
    expect(r.description).toHaveLength(2000);
    expect(r.logs).toHaveLength(100);
    expect(r.logs[0].body).toHaveLength(500);
    expect(r.screenshot).toBeUndefined();
  });

  it('keeps only server logs about the match, the guest or its traces, without addresses or guest ids', () => {
    const now = 10 * 60_000;
    const logs: RecentLog[] = [
      { time: now - 1000, severity: 'INFO', body: 'a', attributes: { 'wizwar.match.id': 'm1', 'client.address': '1.2.3.4', 'wizwar.guest.id': 'g' } },
      { time: now - 1000, severity: 'INFO', body: 'b', attributes: { 'wizwar.guest.hash': 'h1' } },
      { time: now - 1000, severity: 'INFO', body: 'c', traceId: 't'.repeat(32), attributes: {} },
      { time: now - 1000, severity: 'INFO', body: 'd', attributes: { 'wizwar.match.id': 'm2' } },
      { time: now - 3_600_000, severity: 'INFO', body: 'old', attributes: { 'wizwar.match.id': 'm1' } },
    ];
    const got = serverLogsFor(logs, { matchId: 'm1', guestHash: 'h1', traceIds: ['t'.repeat(32)] }, now);
    expect(got.map((l) => l.body)).toEqual(['a', 'b', 'c']);
    expect(got[0].attributes).toEqual({ 'wizwar.match.id': 'm1' });
  });
});

describe('ReportStore', () => {
  it('deletes reports past the retention, then the oldest beyond the count and size caps', () => {
    let now = 100 * DAY;
    const s = new ReportStore(tmp(), { retentionDays: 30, maxReports: 3, maxBytes: 1e9, now: () => now });
    const base = { ...sanitizeReport(report())!, serverLogs: [] };
    const old = s.save(base);
    now += 31 * DAY;
    const ids = [1, 2, 3].map(() => ((now += 1000), s.save(base).id));
    expect(s.get(old.id)).toBeNull();
    expect(s.list().map((r) => r.id)).toEqual([...ids].reverse());
    now += 1000;
    s.save(base);
    expect(s.list()).toHaveLength(3);
    expect(s.get(ids[0])).toBeNull();

    const small = new ReportStore(tmp(), { maxBytes: 3000, now: () => (now += 1000) });
    for (let i = 0; i < 5; i++) small.save({ ...base, screenshot: Buffer.alloc(1000) });
    expect(small.list().length).toBeLessThanOrEqual(2);
    expect(small.screenshot(small.list()[0].id)?.length).toBe(1000);
    expect(small.get('../../etc/passwd')).toBeNull();
  });

  it('names the reporter by a stable salted hash, never the guest id', () => {
    const dir = tmp();
    const a = new ReportStore(dir).reporter('g-1');
    expect(new ReportStore(dir).reporter('g-1')).toBe(a);
    expect(a).not.toContain('g-1');
    expect(new ReportStore(tmp()).reporter('g-1')).not.toBe(a);
  });

  it('ignores stray files and survives a clock in the past', () => {
    const dir = tmp();
    const s = new ReportStore(dir);
    writeFileSync(join(dir, 'reports', 'notes.txt'), 'x');
    utimesSync(join(dir, 'reports', 'notes.txt'), 0, 0);
    expect(s.purge()).toBe(0);
    expect(readdirSync(join(dir, 'reports'))).toContain('notes.txt');
  });
});

describe('POST /api/reports', () => {
  it('stores a report with the match replay, rate limits, caps the size, and serves the admin viewer with a token', async () => {
    const dir = tmp();
    const reports = new ReportStore(dir);
    const srv = await startServer(0, { reports, reportsToken: 'admin-token-123456', aiWorkers: 0, limits: { reportsPerHour: 2 } });
    const url = `http://localhost:${srv.port}`;
    try {
      const mgr = srv.manager;
      const a = mgr.resolveGuest(undefined, 'Alice');
      const b = mgr.resolveGuest(undefined, 'Bob');
      const m = mgr.create(a.id, { maxPlayers: 2 });
      mgr.join(b.id, m.id);
      mgr.start(a.id, m.id, 'report-seed');
      const by: Record<string, string> = { s0: a.id, s1: b.id };
      for (let i = 0; i < 25; i++) {
        const who = mgr.actor(m)!;
        const act = chooseAction(m.state!, who, { style: 'tactical', seed: i });
        if (!act) break;
        mgr.action(by[who], m.id, act);
      }
      expect(m.actions.length).toBeGreaterThan(5);
      const post = (body: unknown, token = a.token) =>
        fetch(`${url}/api/reports`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });

      const res = await post(report({ matchId: m.id, screenshot: 'data:image/jpeg;base64,' + Buffer.from('jpeg!').toString('base64') }));
      expect(res.status).toBe(201);
      const { id } = await res.json();
      const saved = reports.get(id)!;
      expect(saved.step).toBe(m.actions.length);
      expect(saved.replay!.seats.map((s) => s.name)).toEqual(['Wizard 1', 'Wizard 2']);
      expect(JSON.stringify(saved)).not.toMatch(/Alice|Bob|g-[0-9a-f]{8}/);
      // reproduce: the stored replay rebuilds exactly the server's state at the moment of the report
      const rebuilt = replayMatch(saved.replay!, saved.step!).state;
      expect(rebuilt).toEqual(replayMatch(anonymiseReplay(mgr.reportReplayFor(m.id, a.id)!), m.actions.length).state);
      expect(rebuilt.turn).toEqual(m.state!.turn);
      expect(rebuilt.players.map((p) => p.position)).toEqual(m.state!.players.map((p) => p.position));

      // a match the reporter isn't in is not attached
      const c = mgr.resolveGuest(undefined, 'Carol');
      const other = await post(report({ matchId: m.id }), c.token);
      expect(reports.get((await other.json()).id)!.replay).toBeUndefined();

      // per-guest/address limit (2 per hour here)
      expect((await post(report())).status).toBe(429);
      expect((await post(report({ category: 'nope' }), 'x')).status).toBe(429);

      // the admin endpoints need the token
      expect((await fetch(`${url}/api/reports`)).status).toBe(404);
      expect((await fetch(`${url}/api/reports`, { headers: { Authorization: 'Bearer wrong' } })).status).toBe(404);
      const auth = { headers: { Authorization: 'Bearer admin-token-123456' } };
      const list = await (await fetch(`${url}/api/reports`, auth)).json();
      expect(list.reports.map((r: { id: string }) => r.id)).toContain(id);
      expect(list.links.tempoUid).toBe('tempo');
      expect((await (await fetch(`${url}/api/reports/${id}`, auth)).json()).id).toBe(id);
      const shot = await fetch(`${url}/api/reports/${id}/screenshot`, auth);
      expect(shot.headers.get('content-type')).toBe('image/jpeg');
      expect(Buffer.from(await shot.arrayBuffer()).toString()).toBe('jpeg!');
    } finally {
      await srv.close();
    }
  });

  it('refuses bodies over the size cap and other origins', async () => {
    const srv = await startServer(0, { reports: new ReportStore(tmp()), aiWorkers: 0 });
    const url = `http://localhost:${srv.port}/api/reports`;
    try {
      const big = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report({ logs: 'x'.repeat(1_100_000) })) }).catch(() => null);
      expect(big === null || big.status === 413).toBe(true);
      const cross = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.test' }, body: JSON.stringify(report()) });
      expect(cross.status).toBe(403);
      expect((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status).toBe(400);
    } finally {
      await srv.close();
    }
  });

  it('is off without a store', async () => {
    const srv = await startServer(0, { aiWorkers: 0 });
    try {
      expect((await fetch(`http://localhost:${srv.port}/api/reports`, { method: 'POST', body: '{}' })).status).toBe(404);
    } finally {
      await srv.close();
    }
  });
});
