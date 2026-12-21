import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { anonymizeText, issueDraft, IssueQueue, type IssueState } from '../src/githubIssues.js';
import { ReportStore, type ProblemReport } from '../src/reports.js';
import { startServer } from '../src/server.js';

// wiz-war-a6k: problem reports filed as anonymised GitHub issues (docs/architecture/problem-reports.md#github-issues)

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const T = Date.UTC(2026, 11, 6, 9, 41, 37, 123);
const report: ProblemReport = {
  id: 'r-mxc3rrh7-da7bef9a',
  receivedAt: T,
  category: 'rules',
  description:
    'Alice blocked me with a wall but zoe (alice@example.com, +1 (415) 555-0123) could walk through. See https://evil.example/x?id=1 and www.spam.io, ping @owynrichen #12 <img src=x onerror=alert(1)> ```break``` from 10.0.0.12 guest g-0123abcd token ghp_abcdefghijklmnopqrstuvwxyz0123',
  contact: 'alice@example.com',
  reporter: 'deadbeefdeadbeef',
  client: {
    version: '0.1.0+528',
    screen: 'game',
    view3d: true,
    'device.class': 'phone',
    browser: 'safari',
    gpu: 'Apple GPU',
    locale: 'en',
    'display.viewport.width': 390,
    'display.viewport.height': 844,
    'display.dpr': 3,
    'display.orientation': 'portrait-primary',
  },
  settings: { 'audio.volume': 0.5, 'graphics.quality': 'high' },
  logs: [{ t: T - 5000, level: 'WARN', body: 'Alice left: socket 10.1.2.3 closed' }],
  errors: [{ t: T - 2000, level: 'ERROR', body: 'TypeError: x is undefined at https://wizwar.example/assets/a.js?v=1' }],
  frames: [{ t: T - 1000, ms: 120.4 }],
  traces: [{ t: T - 900, kind: 'ws.action', traceId: 'a'.repeat(32), spanId: 'b'.repeat(16) }],
  matchId: 'm-1',
  step: 12,
  serverLogs: [{ time: T, severity: 'INFO', body: 'server secret', attributes: {} }],
  hasScreenshot: true,
  attachments: [{ type: 'image/jpeg', bytes: 10 }],
  publish: 'summary',
};
const names = ['Alice', 'Zoe', "Alice's match"];
const links = { ref: '0123456789ab', viewer: 'https://wizwar.example/?reports=0123456789ab' };
const pub = 'https://wizwar.example/api/report-files/0123456789abcdef0123456789abcdef';

describe('anonymizeText', () => {
  it('removes names, contacts, links, addresses, ids and tokens, and defuses mentions', () => {
    expect(anonymizeText(report.description, names)).toBe(
      '<player> blocked me with a wall but <player> (<email>, <number>) could walk through. See <link> and <link> ping @\u200bowynrichen #12 <img src=x onerror=alert(1)> ```break``` from <ip> guest <id> token <token>',
    );
    expect(anonymizeText('Annabel met Ann', ['Ann'])).toBe('Annabel met <player>');
    expect(anonymizeText('a\u202eb\u200bc')).toBe('abc');
  });
});

describe('issueDraft context table', () => {
  it('anonymises client-supplied cells', () => {
    const r = {
      ...report,
      client: { ...report.client, gpu: 'see https://evil.example/x @owynrichen alice@example.com', browser: '[click](http://x.io)', locale: 'ghp_abcdefghijklmnopqrstuvwxyz0123' },
    };
    const d = issueDraft(r, 'summary', names, links);
    const table = d.body.split('### Context')[1].split('Private report')[0];
    expect(table).not.toMatch(/evil|@owynrichen|example\.com|ghp_|x\.io|\]\(http/);
    expect(table).toContain('&lt;link&gt;');
  });

  it('defuses issue references in cells and the title (WS6)', () => {
    const r = { ...report, description: 'see torvalds/linux#1 and GH-5', client: { ...report.client, browser: 'facebook/react#1 #2 gh-3' } };
    const d = issueDraft(r, 'summary', names, links);
    const table = d.body.split('### Context')[1].split('Private report')[0];
    expect(table).not.toMatch(/#\d|GH-\d/i);
    expect(d.title).not.toMatch(/#\d|GH-\d/i);
  });
});

describe('issueDraft (golden)', () => {
  const leaks = (body: string) => expect(body).not.toMatch(/Alice|alice|Zoe|zoe|example\.com|555-0123|10\.0\.0\.12|10\.1\.2\.3|g-0123abcd|ghp_|deadbeef|server secret|09:41:37|@owynrichen|r-mxc3rrh7/);

  it('summary: the anonymised description and context, a private link, no contact', async () => {
    const d = issueDraft(report, 'summary', names, links);
    leaks(d.body + d.title);
    expect(d.body).not.toMatch(/Client logs|Settings|screenshot|Exif/);
    expect(d.labels).toEqual(['problem-report', 'category:rules', 'platform:phone']);
    await expect(`${d.title}\n\n${d.body}\n`).toMatchFileSnapshot('__golden__/issue-summary.md');
  });

  it('full details: adds logs, errors, frames, traces, settings and the public image and replay links', async () => {
    const d = issueDraft({ ...report, publish: 'full' }, 'full', names, { ...links, screenshot: `${pub}/screenshot`, attachments: [`${pub}/attachment/0`], replay: `${pub}/replay` });
    leaks(d.body + d.title);
    expect(d.body).toContain('a'.repeat(32));
    expect(d.body).toContain('![screenshot](');
    await expect(`${d.title}\n\n${d.body}\n`).toMatchFileSnapshot('__golden__/issue-full.md');
  });

  it('dedupes on the anonymised description', () => {
    const a = issueDraft(report, 'summary', names, links);
    const b = issueDraft({ ...report, description: report.description.replace('Alice', 'Bob') }, 'summary', ['Bob', 'Zoe'], links);
    expect(a.dedupe).toBe(b.dedupe);
    expect(issueDraft({ ...report, description: 'other' }, 'summary', [], links).dedupe).not.toBe(a.dedupe);
  });
});

/** A fake GitHub issues API: answers in the order given, records calls. */
function github(answers: (number | { status: number; headers?: Record<string, string> })[]) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  let n = 100;
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    const a = answers.shift() ?? 201;
    const { status, headers = {} } = typeof a === 'number' ? { status: a } : a;
    if (status === -1) throw new Error('network down');
    return new Response(JSON.stringify(status < 300 ? { number: ++n, html_url: `https://github.com/o/r/issues/${n}` } : { message: 'no' }), { status, headers });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

function queue(answers: Parameters<typeof github>[0], extra: Partial<ConstructorParameters<typeof IssueQueue>[0]> = {}) {
  const states = new Map<string, IssueState>();
  let now = T;
  const gh = github(answers);
  const q = new IssueQueue({ token: 't', repo: 'o/r', fetch: gh.fetch, now: () => now, load: (id) => states.get(id), save: (id, s) => states.set(id, s), ...extra });
  const add = (id: string, description = id) => {
    states.set(id, { state: 'pending', draft: issueDraft({ ...report, id, description }, 'summary', [], links), attempts: 0 });
    q.add(id);
    q.stop();
  };
  return { q, states, gh, add, tick: (ms: number) => (now += ms) };
}

describe('IssueQueue', () => {
  it('files an issue with labels and stores its URL', async () => {
    const { q, states, gh, add } = queue([201]);
    add('r-1');
    await q.run();
    q.stop();
    expect(states.get('r-1')).toMatchObject({ state: 'filed', url: 'https://github.com/o/r/issues/101', attempts: 1 });
    expect(gh.calls[0].url).toBe('https://api.github.com/repos/o/r/issues');
    expect(gh.calls[0].body.labels).toEqual(['problem-report', 'category:rules', 'platform:phone']);
  });

  it('retries server errors and network failures with backoff, honours Retry-After, gives up on other 4xx', async () => {
    const { q, states, add, tick } = queue([502, -1, { status: 403, headers: { 'retry-after': '120' } }, 201, 401]);
    add('r-1');
    await q.run();
    expect(states.get('r-1')).toMatchObject({ state: 'pending', attempts: 1, error: 'HTTP 502' });
    const first = states.get('r-1')!.next! - T;
    expect(first).toBeGreaterThanOrEqual(24_000);
    expect(first).toBeLessThanOrEqual(36_000);
    await q.run(); // not due yet
    expect(states.get('r-1')!.attempts).toBe(1);
    tick(first);
    await q.run();
    expect(states.get('r-1')).toMatchObject({ state: 'pending', attempts: 2, error: 'network down' });
    let now = T + first;
    tick(states.get('r-1')!.next! - now);
    now = states.get('r-1')!.next!;
    await q.run();
    expect(states.get('r-1')).toMatchObject({ state: 'pending', attempts: 3, next: now + 120_000 });
    tick(120_000);
    await q.run();
    expect(states.get('r-1')).toMatchObject({ state: 'filed', attempts: 4 });
    add('r-2', 'something else');
    await q.run();
    q.stop();
    expect(states.get('r-2')).toMatchObject({ state: 'failed', attempts: 1, error: 'HTTP 401' });
  });

  it('caps new issues per hour and comments on the first issue for a duplicate', async () => {
    const { q, states, gh, add, tick } = queue([], { perHour: 2 });
    add('r-1', 'door stuck');
    add('r-2', 'Door   STUCK');
    add('r-3', 'wall missing');
    add('r-4', 'no sound');
    await q.run();
    expect(states.get('r-1')!.state).toBe('filed');
    expect(states.get('r-2')).toMatchObject({ state: 'duplicate', url: states.get('r-1')!.url });
    expect(gh.calls[1].url).toBe('https://api.github.com/repos/o/r/issues/101/comments');
    expect(states.get('r-3')!.state).toBe('filed');
    expect(states.get('r-4')!.state).toBe('pending');
    tick(3_600_001);
    await q.run();
    q.stop();
    expect(states.get('r-4')!.state).toBe('filed');
  });

  it('gives up after the last attempt', async () => {
    const { q, states, add, tick } = queue([500, 500, 500], { maxAttempts: 3 });
    add('r-1');
    for (let i = 0; i < 3; i++) {
      await q.run();
      tick(3_600_000);
    }
    q.stop();
    expect(states.get('r-1')).toMatchObject({ state: 'failed', attempts: 3 });
  });
});

describe('POST /api/reports with GitHub issues', () => {
  it('queues an anonymised issue, never blocks the report, and serves published images only behind the key', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wizwar-issues-'));
    dirs.push(dir);
    const reports = new ReportStore(dir);
    const gh = github([201, 201]);
    const issues = new IssueQueue({ token: 't', repo: 'o/r', fetch: gh.fetch, load: (id) => reports.get(id)?.issue, save: (id, s) => reports.setIssue(id, s) });
    const srv = await startServer(0, { reports, issues, publicUrl: 'https://wizwar.example', aiWorkers: 0 });
    const url = `http://localhost:${srv.port}`;
    try {
      const a = srv.manager.resolveGuest(undefined, 'Quentin');
      const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64')}`;
      const post = (body: Record<string, unknown>) =>
        fetch(`${url}/api/reports`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${a.token}` }, body: JSON.stringify({ category: 'gameplay', ...body }) });
      const one = (await (await post({ description: 'Quentin here, the door stuck', contact: 'q@example.com', screenshot: jpeg })).json()).id;
      const two = (await (await post({ description: 'all of it please', screenshot: jpeg, publish: 'full' })).json()).id;
      for (let i = 0; i < 50 && gh.calls.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
      const [summary, full] = gh.calls.map((c) => c.body);
      expect(String(summary.body)).toContain('<player> here, the door stuck');
      expect(JSON.stringify(gh.calls)).not.toMatch(/Quentin|q@example\.com/);
      expect(String(summary.body)).toContain(`https://wizwar.example/?reports=${reports.publicKey(one).slice(0, 12)}`);
      expect(JSON.stringify(gh.calls)).not.toContain(one);
      expect(String(summary.body)).not.toContain('/api/report-files/');
      const img = /!\[screenshot\]\((https:\/\/wizwar\.example(\/api\/report-files\/[^)]+))\)/.exec(String(full.body))!;
      expect(img).toBeTruthy();
      expect(reports.get(one)!.issue).toMatchObject({ state: 'filed', url: 'https://github.com/o/r/issues/101' });
      // the published screenshot is public behind its key; the summary-only report's isn't, and a wrong key is 404
      const got = await fetch(`${url}${img[2]}`);
      expect(got.status).toBe(200);
      expect(got.headers.get('content-type')).toBe('image/jpeg');
      expect((await fetch(`${url}${img[2].replace(reports.publicKey(two), reports.publicKey(one))}`)).status).toBe(404);
      expect((await fetch(`${url}${img[2].replace('screenshot', 'replay')}`)).status).toBe(404); // no match: no replay
      expect((await fetch(`${url}${img[2].replace(reports.publicKey(two), '0'.repeat(32))}`)).status).toBe(404);
      expect((await fetch(`${url}/api/reports/${two}/screenshot`)).status).toBe(404);
    } finally {
      issues.stop();
      await srv.close();
    }
  });
});

describe('published report replays (WS6, wiz-war-nhll.6)', () => {
  it('never serves the replay (seed and actions) of a match that is still being played', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wizwar-issues-'));
    dirs.push(dir);
    const reports = new ReportStore(dir);
    const srv = await startServer(0, { reports, publicUrl: 'https://wizwar.example', aiWorkers: 0 });
    const url = `http://localhost:${srv.port}`;
    try {
      const a = srv.manager.resolveGuest(undefined, 'Cheater');
      const b = srv.manager.resolveGuest(undefined, 'Victim');
      const match = srv.manager.create(a.id, { maxPlayers: 2, aiFill: null });
      srv.manager.join(b.id, match.id);
      srv.manager.start(a.id, match.id, 'ws6-live-replay');
      const res = await fetch(`${url}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${a.token}` },
        body: JSON.stringify({ category: 'gameplay', description: 'x', matchId: match.id, publish: 'full' }),
      });
      const id = (await res.json()).id;
      const file = `${url}/api/report-files/${reports.publicKey(id)}/replay`;
      // the key is in the public GitHub issue: while the match runs, the seed would reveal every hand and the deck
      expect((await fetch(file)).status).toBe(404);
      srv.manager.action(b.id, match.id, { type: 'concede' });
      expect((await fetch(file)).status).toBe(200);
    } finally {
      await srv.close();
    }
  });
});
