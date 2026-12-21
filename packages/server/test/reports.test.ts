import { PackStore } from '../src/packs.js';
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { chooseAction } from '@wizwar/ai';
import { replayMatch } from '@wizwar/engine';
import { startServer } from '../src/server.js';
import { anonymiseReplay, decodeImage, imageSize, imageType, MAX_ATTACHMENT_BYTES, ReportStore, sanitizeReport, serverLogsFor, stripJpegMetadata } from '../src/reports.js';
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
// a minimal JPEG: SOI, APP0 (JFIF), APP1 (EXIF with a GPS-looking payload), COM, SOS and data, EOI
const seg = (marker: number, body: string) => Buffer.concat([Buffer.from([0xff, marker]), Buffer.from([(body.length + 2) >> 8, (body.length + 2) & 255]), Buffer.from(body, 'latin1')]);
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  seg(0xe0, 'JFIF\0'),
  seg(0xe1, 'Exif\0\0GPSLatitude 51.5'),
  seg(0xfe, 'by Alice'),
  seg(0xda, 'scan'),
  Buffer.from('pixels'),
  Buffer.from([0xff, 0xd9]),
]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 data')]);
const dataUrl = (type: string, b: Buffer) => `data:${type};base64,${b.toString('base64')}`;

const report = (extra: Record<string, unknown> = {}) => ({ category: 'gameplay', description: 'the door would not open', ...extra });

describe('report images (wiz-war-l49)', () => {
  it('refuses images that declare huge dimensions (WS6 decompression bomb)', () => {
    const jpeg = (w: number, h: number) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0, 0xff, 0xd9]);
    const url = (b: Buffer) => `data:image/jpeg;base64,${b.toString('base64')}`;
    expect(imageSize(jpeg(640, 480))).toEqual({ w: 640, h: 480 });
    expect(decodeImage(url(jpeg(640, 480)), 1000)).not.toBeNull();
    expect(decodeImage(url(jpeg(65000, 65000)), 1000)).toBeNull();
    const vp8x = Buffer.alloc(30);
    vp8x.write('RIFF', 0, 'latin1');
    vp8x.write('WEBPVP8X', 8, 'latin1');
    vp8x.writeUIntLE(59999, 24, 3);
    vp8x.writeUIntLE(9, 27, 3);
    expect(imageSize(vp8x)).toEqual({ w: 60000, h: 10 });
    expect(decodeImage(`data:image/webp;base64,${vp8x.toString('base64')}`, 1000)).toBeNull();
  });

  it('knows images by magic bytes, not by the declared type', () => {
    expect(imageType(JPEG)).toBe('image/jpeg');
    expect(imageType(WEBP)).toBe('image/webp');
    expect(imageType(Buffer.from('<svg onload=alert(1)>'))).toBeNull();
    expect(decodeImage(dataUrl('image/jpeg', Buffer.from('GIF89a not a jpeg')), MAX_ATTACHMENT_BYTES)).toBeNull();
    expect(decodeImage(dataUrl('image/png', JPEG), MAX_ATTACHMENT_BYTES)).toBeNull();
    expect(decodeImage(dataUrl('image/webp', WEBP), MAX_ATTACHMENT_BYTES)?.type).toBe('image/webp');
  });

  it('strips EXIF, GPS and comments from JPEGs and caps their size', () => {
    const clean = stripJpegMetadata(JPEG);
    expect(clean.toString('latin1')).not.toMatch(/Exif|GPS|Alice/);
    expect(clean.toString('latin1')).toContain('JFIF');
    expect(clean.toString('latin1')).toContain('pixels');
    expect(decodeImage(dataUrl('image/jpeg', JPEG), MAX_ATTACHMENT_BYTES)!.data.equals(clean)).toBe(true);
    const big = Buffer.concat([JPEG, Buffer.alloc(MAX_ATTACHMENT_BYTES)]);
    expect(decodeImage(dataUrl('image/jpeg', big), MAX_ATTACHMENT_BYTES)).toBeNull();
  });

  it('rejects a report with a non-image or too many attachments', () => {
    expect(sanitizeReport(report({ attachments: [dataUrl('image/jpeg', Buffer.from('MZ executable'))] }))).toBeNull();
    expect(sanitizeReport(report({ attachments: [JPEG, JPEG, JPEG].map((b) => dataUrl('image/jpeg', b)) }))).toBeNull();
    expect(sanitizeReport(report({ attachments: 'x' }))).toBeNull();
    expect(sanitizeReport(report({ attachments: [dataUrl('image/jpeg', JPEG), dataUrl('image/webp', WEBP)] }))!.images!.map((i) => i.type)).toEqual(['image/jpeg', 'image/webp']);
  });
});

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
  it('stores attachments beside the report and deletes them with it', () => {
    let now = 100 * DAY;
    const dir = tmp();
    const s = new ReportStore(dir, { retentionDays: 1, now: () => now });
    const r = s.save({ ...sanitizeReport(report({ attachments: [dataUrl('image/jpeg', JPEG)] }))!, serverLogs: [] });
    expect(r.attachments).toEqual([{ type: 'image/jpeg', bytes: stripJpegMetadata(JPEG).length }]);
    expect(s.attachment(r.id, 0)?.data.toString('latin1')).not.toContain('Exif');
    expect(s.attachment(r.id, 1)).toBeNull();
    now += 2 * DAY;
    s.purge();
    expect(readdirSync(join(dir, 'reports')).filter((f) => f.startsWith(r.id))).toEqual([]);
  });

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

      const res = await post(report({ matchId: m.id, screenshot: dataUrl('image/jpeg', JPEG), attachments: [dataUrl('image/webp', WEBP)] }));
      expect(res.status).toBe(201);
      const { id } = await res.json();
      const saved = reports.get(id)!;
      expect(saved.step).toBe(m.actions.length);
      expect(saved.replay!.seats.map((s) => s.name)).toEqual(['Wizard 1', 'Wizard 2']);
      expect(JSON.stringify(saved).replaceAll(saved.id, '<id>')).not.toMatch(/Alice|Bob|g-[0-9a-f]{8}/); // a base36 id can end in g-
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
      expect(Buffer.from(await shot.arrayBuffer()).equals(stripJpegMetadata(JPEG))).toBe(true);
      expect(list.reports.find((r: { id: string }) => r.id === id).attachments).toBe(1);
      const att = await fetch(`${url}/api/reports/${id}/attachment/0`, auth);
      expect(att.headers.get('content-type')).toBe('image/webp');
      expect(Buffer.from(await att.arrayBuffer()).equals(WEBP)).toBe(true);
      expect((await fetch(`${url}/api/reports/${id}/attachment/1`, auth)).status).toBe(404);
      expect((await fetch(`${url}/api/reports/${id}/attachment/0`)).status).toBe(404);
    } finally {
      await srv.close();
    }
  });

  it('refuses bodies over the size cap and other origins', async () => {
    const srv = await startServer(0, { reports: new ReportStore(tmp()), aiWorkers: 0 });
    const url = `http://localhost:${srv.port}/api/reports`;
    try {
      const big = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report({ logs: 'x'.repeat(4_300_000) })) }).catch(() => null);
      expect(big === null || big.status === 413).toBe(true);
      const cross = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.test' }, body: JSON.stringify(report()) });
      expect(cross.status).toBe(403);
      expect((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status).toBe(400);
      const notImage = JSON.stringify(report({ attachments: [dataUrl('image/jpeg', Buffer.from('<html>not an image</html>'))] }));
      expect((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: notImage })).status).toBe(400);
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

describe('moderator session cookie (wiz-war-atjk)', () => {
  it('trades the token for an HttpOnly SameSite=Strict cookie scoped to the reports endpoints', async () => {
    const reports = new ReportStore(tmp());
    const srv = await startServer(0, { reports, packs: new PackStore(null), reportsToken: 'admin-token-123456', aiWorkers: 0 });
    const url = `http://localhost:${srv.port}`;
    const login = (token: string, origin = url) =>
      fetch(`${url}/api/reports/session`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
    try {
      expect((await fetch(`${url}/api/reports`)).status).toBe(404);
      expect((await login('wrong-token-123456')).status).toBe(404);
      expect((await login('admin-token-123456', 'https://evil.example')).status).toBe(404);
      const ok = await login('admin-token-123456');
      expect(ok.status).toBe(204);
      const set = ok.headers.getSetCookie();
      expect(set).toHaveLength(2);
      for (const c of set) expect(c).toMatch(/^wz_mod=[\w-]{40,}; Path=\/api\/(reports|admin\/packs); HttpOnly; SameSite=Strict; Max-Age=28800/);
      expect(set.join()).not.toContain('admin-token');
      const cookie = set[0].split(';')[0];
      expect((await fetch(`${url}/api/reports`, { headers: { Cookie: cookie } })).status).toBe(200);
      expect((await fetch(`${url}/api/reports`, { headers: { Cookie: 'wz_mod=forged' } })).status).toBe(404);
      // a state-changing request with the cookie needs an allowed origin
      const post = (origin?: string) => fetch(`${url}/api/admin/packs/WW-AAAA-AAAA/hide`, { method: 'POST', headers: { Cookie: cookie, ...(origin ? { Origin: origin } : {}) }, body: '{}' });
      expect([403, 404]).toContain((await post('https://evil.example')).status);
      expect([403, 404]).toContain((await post()).status);
      expect((await fetch(`${url}/api/reports/session`, { method: 'DELETE', headers: { Cookie: cookie } })).status).toBe(204);
      expect((await fetch(`${url}/api/reports`, { headers: { Cookie: cookie } })).status).toBe(404);
      // the bearer token still works for scripts
      expect((await fetch(`${url}/api/reports`, { headers: { Authorization: 'Bearer admin-token-123456' } })).status).toBe(200);
    } finally {
      await srv.close();
    }
  });

  it('throttles bearer-token guesses per address like logins (WS6)', async () => {
    const srv = await startServer(0, { reports: new ReportStore(tmp()), reportsToken: 'admin-token-123456', aiWorkers: 0 });
    const url = `http://localhost:${srv.port}`;
    const get = (token: string) => fetch(`${url}/api/reports`, { headers: { Authorization: `Bearer ${token}` } });
    try {
      for (let i = 0; i < 10; i++) expect((await get(`guess-${i}`)).status).toBe(404);
      // the eleventh try in the minute fails even with the right token
      expect((await get('admin-token-123456')).status).toBe(404);
    } finally {
      await srv.close();
    }
  });
});
