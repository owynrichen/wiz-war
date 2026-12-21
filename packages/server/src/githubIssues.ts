// Problem reports filed as GitHub issues (wiz-war-a6k, docs/architecture/problem-reports.md#github-issues). The repo
// is public, so what goes there is anonymised again here, on top of the report's own scrubbing: no names (the
// reporter's and the seated players'), contact, guest ids, addresses, user agents, tokens, links, e-mail addresses,
// phone numbers or exact times. The player picks how much: a summary with a private viewer link (default), or full
// details (logs, errors, frames, trace ids, settings, and links to the screenshots and the replay, which the server
// serves from unguessable per-report URLs while the report is kept: nothing is committed to the repo).
// The issue is built when the report is saved (names are only known then) and kept on the report; an in-process
// queue posts it with retry and backoff, a rate limit, and dedupe of identical descriptions. Failure never affects
// the saved report.
import { createHash } from 'node:crypto';
import type { ProblemReport } from './reports.js';
import { log } from './telemetry.js';

export type PublishLevel = 'summary' | 'full';

export interface IssueDraft {
  title: string;
  body: string;
  labels: string[];
  /** hash of the anonymised description, for dedupe */
  dedupe: string;
}

/** What a report records about its issue. */
export interface IssueState {
  state: 'pending' | 'filed' | 'duplicate' | 'failed';
  draft: IssueDraft;
  attempts: number;
  /** when to try next (ms) */
  next?: number;
  url?: string;
  number?: number;
  error?: string;
}

const MAX_DESCRIPTION = 1500;

/** Words that look like names, links, contacts or ids, removed from text bound for the public issue. */
export function anonymizeText(text: string, names: readonly string[] = []): string {
  let out = text.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  out = out
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<email>')
    .replace(/\b(?:https?|ftp|wss?):\/\/\S+/gi, '<link>')
    .replace(/\bwww\.\S+/gi, '<link>')
    .replace(/\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|net|org|io|dev|app|gg|co|me|xyz|ly)\b(\/\S*)?/gi, '<link>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\bg-[0-9a-f]{8}\b/gi, '<id>')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>')
    .replace(/\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/gi, '<ip>')
    .replace(/(?:\+|\b)\d[\d ().-]{7,}\d\b/g, '<number>')
    .replace(/\b(?:bearer\s+)?[A-Za-z0-9_-]{24,}\b/g, '<token>');
  // longest first, so "Ann Lee" goes before "Ann"; whole words, any case
  for (const n of [...new Set(names.map((x) => x.trim()).filter((x) => x.length > 1))].sort((a, b) => b.length - a.length))
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'), '<player>');
  return out.replace(/@(?=[\w-])/g, '@\u200b');
}

/** Markdown-safe: the text can't open HTML, mention, link issues or break out of its fence. */
const fence = (text: string) => '```text\n' + text.replace(/`{3,}/g, '``\u200b`') + '\n```';
// no issue references (#1, owner/repo#1, GH-1): they would link, and back-link from other repositories (WS6)
const NO_REFS = [/(#|\bGH-)(?=\d)/gi, '$1\u200b'] as const;
const cell = (v: unknown) =>
  String(v)
    .replace(/[|\n\r]/g, ' ')
    .replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'))
    .replace(/[[\]`]/g, (c) => `\\${c}`)
    .replace(...NO_REFS)
    .slice(0, 120);
// rows the server fills in itself; every other cell is client-supplied and goes through anonymizeText
const SERVER_ROWS = new Set(['Report', 'Received', 'Category', 'Match moves', 'Details', 'View', 'Viewport']);
const minute = (t: number) => new Date(Math.floor(t / 60_000) * 60_000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const rel = (t: number, at: number) => `${Math.round((t - at) / 1000)}s`;
const pick = (c: ProblemReport['client'], k: string) => (c[k] === undefined ? undefined : c[k]);

export interface DraftLinks {
  /** the report's public reference (not its id, which holds the exact time) */
  ref: string;
  /** the private admin viewer, e.g. https://wizwar.example/?reports=r-... */
  viewer: string;
  /** public, unguessable URLs for the images and the replay (full details only) */
  screenshot?: string;
  attachments?: string[];
  replay?: string;
}

/** The public issue for a report: anonymised, without the contact, at the level the player chose. */
export function issueDraft(r: ProblemReport, level: PublishLevel, names: readonly string[], links: DraftLinks): IssueDraft {
  const anon = (s: string) => anonymizeText(s, names);
  const description = anon(r.description).slice(0, MAX_DESCRIPTION);
  const firstLine = description.split('\n')[0].replace(/\s+/g, ' ').trim();
  const c = r.client;
  const device = String(pick(c, 'device.class') ?? 'unknown');
  const rows: [string, unknown][] = [
    ['Report', links.ref],
    ['Received', minute(r.receivedAt)],
    ['Category', r.category],
    ['Version', pick(c, 'version')],
    ['Screen', pick(c, 'screen')],
    ['View', c.view3d === true ? '3D' : c.view3d === false ? '2D' : undefined],
    ['Device', device],
    ['Browser', pick(c, 'browser')],
    ['GPU', pick(c, 'gpu')],
    ['Locale', pick(c, 'locale')],
    ['Viewport', c['display.viewport.width'] ? `${Number(c['display.viewport.width'])}×${Number(c['display.viewport.height'])} @${Number(c['display.dpr'])}x` : undefined],
    ['Orientation', pick(c, 'display.orientation')],
    ['Tutorial', r.tutorial ? `${anon(r.tutorial.id)} / ${anon(r.tutorial.step)}` : undefined],
    ['Match moves', r.step],
    ['Details', level === 'full' ? 'published by the player' : 'private (summary only)'],
  ];
  const parts = [
    '_Filed automatically from an in-game problem report. Anonymised: names, contact details, ids, links and exact times are removed._',
    '### What happened',
    fence(description),
    '### Context',
    '| | |\n|---|---|\n' +
      rows
        .filter(([, v]) => v !== undefined && v !== '')
        .map(([k, v]) => `| ${k} | ${cell(SERVER_ROWS.has(k) ? v : anon(String(v)))} |`)
        .join('\n'),
    `Private report (admin token needed): ${links.viewer}`,
  ];
  if (level === 'full') {
    const at = r.receivedAt;
    const lines = (ls: ProblemReport['logs']) => ls.map((l) => `${rel(l.t, at)} ${l.level}${l.event ? ` [${l.event}]` : ''} ${anon(l.body)}`).join('\n');
    const block = (title: string, text: string) => (text ? `<details><summary>${title}</summary>\n\n${fence(text)}\n\n</details>` : '');
    if (links.screenshot) parts.push('### Screenshot', `![screenshot](${links.screenshot})`);
    if (links.attachments?.length) parts.push('### Attached pictures', links.attachments.map((u, i) => `![picture ${i + 1}](${u})`).join('\n'));
    if (links.replay) parts.push(`Replay (open it in the game's replay viewer): ${links.replay}`);
    parts.push(
      block('Errors', lines(r.errors)),
      block('Client logs (times before the report)', lines(r.logs.slice(-60))),
      block('Long frames', r.frames.map((f) => `${rel(f.t, at)} ${Math.round(f.ms)} ms`).join('\n')),
      block('Trace ids', r.traces.map((x) => `${x.kind} ${x.traceId} ${x.spanId}`).join('\n')),
      block(
        'Settings',
        Object.entries(r.settings)
          .map(([k, v]) => `${k}: ${anon(String(v))}`)
          .join('\n'),
      ),
    );
  }
  const body = parts.filter(Boolean).join('\n\n').slice(0, 60_000);
  return {
    title: `[report] ${r.category}: ${firstLine.slice(0, 80).replace(...NO_REFS) || 'no description'}`,
    body,
    labels: ['problem-report', `category:${r.category}`, `platform:${device.replace(/[^a-z-]/g, '') || 'unknown'}`],
    dedupe: createHash('sha256').update(description.toLowerCase().replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16),
  };
}

export interface IssueQueueOptions {
  token: string;
  /** owner/name */
  repo: string;
  /** the REST API base (a local fake in the e2e suite) */
  api?: string;
  /** issues created per rolling hour; beyond it they wait */
  perHour?: number;
  maxAttempts?: number;
  /** a duplicate within this window becomes a comment on the first issue */
  dedupeMs?: number;
  fetch?: typeof fetch;
  now?: () => number;
  /** reads and writes a report's issue state (the report store) */
  load: (id: string) => IssueState | undefined;
  save: (id: string, s: IssueState) => void;
  /** ids of reports whose issue is still pending (at start) */
  pending?: () => string[];
}

/** Posts report issues one at a time with backoff; restart-safe since the state lives on the report. */
export class IssueQueue {
  private q: string[] = [];
  private created: number[] = [];
  private seen = new Map<string, { at: number; number: number; url: string }>();
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private o: Required<Omit<IssueQueueOptions, 'pending'>>;

  constructor(o: IssueQueueOptions) {
    this.o = { api: 'https://api.github.com', perHour: 20, maxAttempts: 8, dedupeMs: 7 * 86_400_000, fetch: globalThis.fetch, now: Date.now, ...o };
    for (const id of o.pending?.() ?? []) this.add(id);
  }

  add(id: string) {
    if (!this.q.includes(id)) this.q.push(id);
    this.schedule(0);
  }

  get size() {
    return this.q.length;
  }

  /** Egress self-check (GET /api/health?deep=1): GitHub's rate-limit endpoint, which costs no quota, with the token,
   * so a 200 means reachable and the token still works. Only the status is returned, never the token or a body. */
  async probe(timeoutMs = 5000): Promise<{ ok: boolean; status: number; queued: number }> {
    try {
      const r = await this.o.fetch(`${this.o.api}/rate_limit`, {
        headers: { Authorization: `Bearer ${this.o.token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'wizwar-health' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      return { ok: r.ok, status: r.status, queued: this.q.length };
    } catch {
      return { ok: false, status: 0, queued: this.q.length };
    }
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), Math.max(0, ms));
    this.timer.unref?.();
  }

  /** Works through what is due; exposed for tests. */
  async run(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = this.o.now();
      this.created = this.created.filter((t) => t > now - 3_600_000);
      let wait = Infinity;
      for (const id of [...this.q]) {
        const s = this.o.load(id);
        if (!s || s.state !== 'pending') {
          this.q = this.q.filter((x) => x !== id);
          continue;
        }
        if ((s.next ?? 0) > now) {
          wait = Math.min(wait, s.next! - now);
          continue;
        }
        const dup = this.seen.get(s.draft.dedupe);
        if (!dup && this.created.length >= this.o.perHour) {
          wait = Math.min(wait, this.created[0] + 3_600_000 - now);
          continue;
        }
        await this.post(id, s, dup && dup.at > now - this.o.dedupeMs ? dup : undefined);
        const after = this.o.load(id);
        if (after?.state === 'pending') wait = Math.min(wait, (after.next ?? now) - now);
        else this.q = this.q.filter((x) => x !== id);
      }
      if (this.q.length && wait < Infinity) this.schedule(wait);
    } finally {
      this.busy = false;
    }
  }

  private async post(id: string, s: IssueState, dup?: { number: number; url: string }) {
    const now = this.o.now();
    const api = `${this.o.api}/repos/${this.o.repo}/issues${dup ? `/${dup.number}/comments` : ''}`;
    const body = dup
      ? { body: `Another report with the same description: ${s.draft.body.split('\n').find((l) => l.startsWith('Private report')) ?? id}` }
      : { title: s.draft.title, body: s.draft.body, labels: s.draft.labels };
    let res: Response | null = null;
    let error = '';
    try {
      res = await this.o.fetch(api, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.o.token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
          'User-Agent': 'wizwar-server',
        },
        body: JSON.stringify(body),
      });
    } catch (e) {
      error = String((e as Error)?.message ?? e);
    }
    if (res?.ok) {
      const j = (await res.json().catch(() => ({}))) as { number?: number; html_url?: string };
      if (dup) {
        this.o.save(id, { ...s, state: 'duplicate', attempts: s.attempts + 1, url: dup.url, number: dup.number, next: undefined, error: undefined });
      } else {
        this.created.push(now);
        if (j.number && j.html_url) this.seen.set(s.draft.dedupe, { at: now, number: j.number, url: j.html_url });
        this.o.save(id, { ...s, state: 'filed', attempts: s.attempts + 1, url: j.html_url, number: j.number, next: undefined, error: undefined });
      }
      log('INFO', `problem report ${id} filed as ${j.html_url ?? dup?.url}`, { 'wizwar.report.id': id });
      return;
    }
    const status = res?.status ?? 0;
    const limited = status === 429 || (status === 403 && res?.headers.get('x-ratelimit-remaining') === '0') || (status === 403 && !!res?.headers.get('retry-after'));
    const attempts = s.attempts + 1;
    error ||= `HTTP ${status}`;
    // 4xx other than rate limits won't get better by retrying (bad token, no access, invalid labels)
    if ((status >= 400 && status < 500 && !limited) || attempts >= this.o.maxAttempts) {
      this.o.save(id, { ...s, state: 'failed', attempts, next: undefined, error });
      log('WARN', `problem report ${id}: GitHub issue not filed (${error})`, { 'wizwar.report.id': id });
      return;
    }
    const retryAfter = Number(res?.headers.get('retry-after'));
    const reset = Number(res?.headers.get('x-ratelimit-reset'));
    const backoff = Math.min(3_600_000, 30_000 * 2 ** (attempts - 1)) * (0.8 + Math.random() * 0.4);
    const next = now + (retryAfter > 0 ? retryAfter * 1000 : limited && reset > 0 ? Math.max(0, reset * 1000 - now) + 1000 : backoff);
    this.o.save(id, { ...s, attempts, next, error });
  }
}
