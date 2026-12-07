// Gameplay analytics (wiz-war-zkq, docs/architecture/observability.md#gameplay-analytics): aggregates computed from
// stored match records (replayed through the deterministic engine) and from client UX events that arrive as OTel log
// records through the telemetry relay. Raw data (per-match summaries, UX events) is kept in day files for
// ANALYTICS_RETENTION_DAYS, then folded into anonymous aggregates.json and deleted. Raw data is pseudonymous (wiz-war-qvk):
// a stable HMAC player id, a random per-device id, an approximate location (at most country, region and city; never the
// address, postal code or coordinates) and a coarse device class.
import { createHmac, randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingHttpHeaders } from 'node:http';
import { join } from 'node:path';
import { applyActionMut, CARD_DEFS, newGame, TUTORIALS, type GameState } from '@wizwar/engine';
import { matchConfig } from './match.js';
import { metrics } from './metrics.js';
import type { StoredMatch } from './store.js';

/** Counts that add up across matches and events: every leaf is a number. */
export interface Aggregates {
  matches: number;
  /** finished matches by how they ended */
  outcomes: Record<string, number>;
  turns: { total: number; histogram: Record<string, number> };
  minutes: { total: number; count: number; histogram: Record<string, number> };
  /** per card definition: times played (cast or used), player-matches it was played in, and of those won */
  cards: Record<string, { plays: number; players: number; wins: number }>;
  /** per school: plays, player-matches with a card of it played, and of those won */
  schools: Record<string, { plays: number; players: number; wins: number }>;
  /** per AI style (and `human`): seats and wins */
  seats: Record<string, { seats: number; wins: number }>;
  /** what killed a wizard: `cast:<card>`, `item:<card>`, `punch`, `concede`, or the damage source */
  deaths: Record<string, number>;
  treasureCaptures: number;
  /** counter-spells by card */
  counters: Record<string, number>;
  boosts: number;
  /** client UX events: event name -> `attr=value|...` -> count */
  ux: Record<string, Record<string, number>>;
}

export const emptyAggregates = (): Aggregates => ({
  matches: 0,
  outcomes: {},
  turns: { total: 0, histogram: {} },
  minutes: { total: 0, count: 0, histogram: {} },
  cards: {},
  schools: {},
  seats: {},
  deaths: {},
  treasureCaptures: 0,
  counters: {},
  boosts: 0,
  ux: {},
});

/** Add `b` into `a` (every numeric leaf summed). */
export function mergeAggregates<T>(a: T, b: T): T {
  const x = a as Record<string, unknown>;
  for (const [k, v] of Object.entries(b as Record<string, unknown>)) {
    if (typeof v === 'number') x[k] = ((x[k] as number) ?? 0) + v;
    else if (v && typeof v === 'object') x[k] = mergeAggregates((x[k] as object) ?? {}, v);
  }
  return a;
}

const bump = (o: Record<string, number>, k: string, n = 1) => (o[k] = (o[k] ?? 0) + n);
const bucket = (n: number, edges: number[]) => {
  const e = edges.find((x) => n <= x);
  return e === undefined ? `>${edges[edges.length - 1]}` : `<=${e}`;
};
const TURN_EDGES = [10, 20, 30, 40, 60, 80, 120];
const MINUTE_EDGES = [5, 10, 15, 20, 30, 45, 60, 90];

/** treasures lying in a home base other than their owner's (captured) */
function captured(s: GameState) {
  let n = 0;
  for (const p of s.players) {
    const home = s.board.homes[p.id];
    if (home) n += s.treasures.filter((t) => t.ownerId !== p.id && !t.carriedBy && t.pos && t.pos.x === home.x && t.pos.y === home.y).length;
  }
  return n;
}

const msgKey = (ev: { msg?: unknown }) => {
  const k = (ev.msg as { key?: string } | undefined)?.key;
  return typeof k === 'string' ? k.replace(/^log\./, '') : null;
};

/** A human seat in a match summary: the pseudonymous player id and the country (when known). */
export interface SummaryPlayer {
  id: string;
  country?: string;
  region?: string;
  city?: string;
}

export interface MatchSummary {
  id: string;
  /** ms since epoch the match finished (its last save) */
  at: number;
  agg: Aggregates;
  /** human seats (pseudonymous; raw data only, never folded) */
  players?: SummaryPlayer[]; /** played with a custom card pack: its hash (decision 8: kept in the stats, tagged so it can be filtered out) */
  customPack?: string;
}

/** Where a request came from, at most to the city: ISO country, continent, region and city. Never the address,
 * postal code, coordinates or metro code. */
export interface Geo {
  country?: string;
  continent?: string;
  region?: string;
  city?: string;
}

/** The approximate location Cloudflare adds: CF-IPCountry always; CF-IPContinent, CF-Region-Code / CF-Region and
 * CF-IPCity with "Add visitor location headers" on (Managed Transforms). CF-Postal-Code, CF-IPLatitude,
 * CF-IPLongitude, CF-Metro-Code and the address are never read. Unknown (XX) and Tor (T1) give no country. */
export function geoFromHeaders(h: IncomingHttpHeaders): Geo {
  const one = (k: string) => {
    const v = h[k];
    const s = (Array.isArray(v) ? v[0] : v)?.trim();
    return s || undefined;
  };
  // place names: letters, marks, spaces, dots, apostrophes and hyphens only (no digits, so no postal codes)
  const place = (s?: string) => (s && /^[\p{L}\p{M} .'-]{1,64}$/u.test(s) ? s : undefined);
  const geo: Geo = {};
  const c = one('cf-ipcountry')?.toUpperCase();
  if (!c || !/^[A-Z]{2}$/.test(c) || c === 'XX' || c === 'T1') return geo;
  geo.country = c;
  const k = one('cf-ipcontinent')?.toUpperCase();
  if (k && /^[A-Z]{2}$/.test(k)) geo.continent = k;
  const rc = one('cf-region-code')?.toUpperCase();
  const region = rc && /^[A-Z0-9]{1,3}$/.test(rc) ? rc : place(one('cf-region'));
  if (region) geo.region = region;
  const city = place(one('cf-ipcity'));
  if (city) geo.city = city;
  return geo;
}

/** The analytics id secret: ANALYTICS_ID_SECRET, else one generated once into `<dataDir>/analytics-id.secret` (0600).
 * Rotating it (a new value, or deleting the file) breaks linkage with earlier ids on purpose. */
export function analyticsSecret(dataDir: string | null, env: NodeJS.ProcessEnv = process.env): string {
  if (env.ANALYTICS_ID_SECRET) return env.ANALYTICS_ID_SECRET;
  if (!dataDir) return randomBytes(32).toString('hex');
  mkdirSync(dataDir, { recursive: true });
  const f = join(dataDir, 'analytics-id.secret');
  if (!existsSync(f)) {
    try {
      writeFileSync(f, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
  chmodSync(f, 0o600);
  return readFileSync(f, 'utf8').trim();
}

/** The stable pseudonymous player id for a guest: an HMAC with the secret, so it can't be reversed to the guest id
 * (or joined to its token) without the secret. */
export const pseudonymId = (secret: string, guestId: string) => 'p' + createHmac('sha256', secret).update(guestId).digest('hex').slice(0, 24);

/** Replay a finished match and count what happened in it. Throws if the record doesn't replay. */
export function summarizeMatch(rec: StoredMatch): MatchSummary {
  const agg = emptyAggregates();
  const state = newGame(matchConfig(rec.id, rec.settings, rec.seats, rec.seed, rec.customCards));
  const played = new Map<string, Set<string>>();
  let caps = captured(state);
  for (const a of rec.actions) {
    const from = state.log.length;
    const act = a.action;
    let cardDef: string | null = null;
    if ((act.type === 'cast' || act.type === 'useItem') && state.cards[act.cardId]) cardDef = state.cards[act.cardId].defId;
    applyActionMut(state, a);
    if (cardDef) {
      const def = CARD_DEFS[cardDef];
      const c = (agg.cards[cardDef] ??= { plays: 0, players: 0, wins: 0 });
      c.plays++;
      if (def?.school) (agg.schools[def.school] ??= { plays: 0, players: 0, wins: 0 }).plays++;
      if (!played.has(a.playerId)) played.set(a.playerId, new Set());
      played.get(a.playerId)!.add(cardDef);
    }
    let lastDamage: string | null = null;
    for (const ev of state.log.slice(from)) {
      if (ev.type === 'counter') bump(agg.counters, String(ev.data?.defId ?? 'unknown'));
      else if (ev.type === 'boost') agg.boosts++;
      else if (ev.type === 'damage') lastDamage = msgKey(ev);
      else if (ev.type === 'death') {
        const key = msgKey(ev);
        const cause =
          act.type === 'concede'
            ? 'concede'
            : key && key !== 'slain' && key !== 'slainBy'
              ? key
              : cardDef
                ? `${act.type === 'cast' ? 'cast' : 'item'}:${cardDef}`
                : act.type === 'punch'
                  ? 'punch'
                  : (lastDamage ?? act.type);
        bump(agg.deaths, cause);
      }
    }
    const now = captured(state);
    if (now > caps) agg.treasureCaptures += now - caps;
    caps = now;
  }
  const winner = state.winner;
  agg.matches = 1;
  const last = rec.actions[rec.actions.length - 1]?.action;
  bump(agg.outcomes, !winner ? 'none' : last?.type === 'concede' ? 'concede' : 'victory');
  const turns = state.turn.number;
  agg.turns.total = turns;
  bump(agg.turns.histogram, bucket(turns, TURN_EDGES));
  const minutes = Math.max(0, (rec.updatedAt - rec.createdAt) / 60_000);
  agg.minutes = { total: minutes, count: 1, histogram: { [bucket(minutes, MINUTE_EDGES)]: 1 } };
  rec.seats.forEach((seat, i) => {
    if (seat.kind === 'open') return;
    const key = seat.kind === 'ai' ? `ai:${seat.style}` : 'human';
    const s = (agg.seats[key] ??= { seats: 0, wins: 0 });
    s.seats++;
    const pid = `s${i}`;
    const won = winner === pid ? 1 : 0;
    s.wins += won;
    const cards = played.get(pid) ?? new Set();
    const schools = new Set<string>();
    for (const d of cards) {
      agg.cards[d].players++;
      agg.cards[d].wins += won;
      const sc = CARD_DEFS[d]?.school;
      if (sc) schools.add(sc);
    }
    for (const sc of schools) {
      agg.schools[sc].players++;
      agg.schools[sc].wins += won;
    }
  });
  return { id: rec.id, at: rec.updatedAt, agg };
}

/** UX events the server keeps, and the attributes kept for each (anything else is dropped). */
export const UX_EVENTS: Record<string, string[]> = {
  'wizwar.ux.screen': ['wizwar.screen'],
  'wizwar.ux.tutorial': ['wizwar.tutorial.id', 'wizwar.tutorial.step', 'wizwar.tutorial.outcome'],
  'wizwar.ux.camera': ['wizwar.camera.mode'],
  'wizwar.ux.view': ['wizwar.view.mode'],
  'wizwar.ux.viewHint': ['wizwar.viewHint.action'],
  'wizwar.ux.menuTour': ['wizwar.menuTour.action', 'wizwar.menuTour.step'],
  'wizwar.ux.setting': ['wizwar.setting.key', 'wizwar.setting.value'],
};

/** Coarse context the client sends with every UX event (not part of the event's own attributes). */
export const UX_CONTEXT: Record<string, keyof UxContext> = {
  'wizwar.device.class': 'deviceClass',
  'wizwar.browser': 'browser',
  'wizwar.locale': 'locale',
  'wizwar.quality': 'quality',
  'wizwar.view': 'view',
};
export interface UxContext {
  deviceClass?: string;
  browser?: string;
  locale?: string;
  quality?: string;
  view?: string;
}

export interface UxEvent {
  t: number;
  name: string;
  attrs: Record<string, string | number | boolean>;
  /** pseudonymous player id (HMAC of the signed-in guest id); the guest id itself is never kept */
  player?: string;
  /** the random per-device id (localStorage wizwar.analytics.id) */
  device?: string;
  country?: string;
  continent?: string;
  region?: string;
  city?: string;
  ctx?: UxContext;
}

const DEVICE_ID = /^[a-f0-9]{16,32}$/;
const GUEST_ID = /^[\w-]{1,64}$/;

const SAFE = /^[\w.:-]{0,64}$/;
function otlpValue(v: unknown): string | number | boolean | undefined {
  const o = (v ?? {}) as Record<string, unknown>;
  if (typeof o.stringValue === 'string') return SAFE.test(o.stringValue) ? o.stringValue : undefined;
  if (typeof o.boolValue === 'boolean') return o.boolValue;
  if (o.intValue !== undefined && Number.isFinite(Number(o.intValue))) return Number(o.intValue);
  if (typeof o.doubleValue === 'number' && Number.isFinite(o.doubleValue)) return o.doubleValue;
  return undefined;
}

/** The allowlisted UX events in an (already scrubbed) OTLP/JSON logs body, with allowlisted attributes only. With a
 * `secret`, a `wizwar.guest.id` attribute becomes the pseudonymous player id; without one it is dropped. */
export function uxEventsFromOtlp(body: unknown, now = Date.now(), opts: { secret?: string; geo?: Geo } = {}): UxEvent[] {
  const out: UxEvent[] = [];
  const rls = (body as { resourceLogs?: unknown[] })?.resourceLogs;
  if (!Array.isArray(rls)) return out;
  for (const rl of rls)
    for (const sl of ((rl as { scopeLogs?: unknown[] })?.scopeLogs ?? []) as { logRecords?: unknown[] }[])
      for (const r of (sl?.logRecords ?? []) as Record<string, unknown>[]) {
        const attrs = Array.isArray(r?.attributes) ? (r.attributes as { key: string; value: unknown }[]) : [];
        const name = typeof r?.eventName === 'string' ? r.eventName : otlpValue(attrs.find((a) => a.key === 'event.name')?.value);
        const keep = typeof name === 'string' ? UX_EVENTS[name] : undefined;
        if (!keep || out.length >= 500) continue;
        const ev: UxEvent = { t: Math.min(now, Number(BigInt(String(r.timeUnixNano ?? 0)) / 1_000_000n) || now), name: name as string, attrs: {} };
        const ctx: UxContext = {};
        for (const a of attrs) {
          const v = otlpValue(a.value);
          if (v === undefined) continue;
          if (keep.includes(a.key)) ev.attrs[a.key] = v;
          else if (UX_CONTEXT[a.key] && typeof v === 'string' && v.length <= 16) ctx[UX_CONTEXT[a.key]] = v;
          else if (a.key === 'wizwar.analytics.id' && typeof v === 'string' && DEVICE_ID.test(v)) ev.device = v;
          else if (a.key === 'wizwar.guest.id' && opts.secret && typeof v === 'string' && GUEST_ID.test(v)) ev.player = pseudonymId(opts.secret, v);
        }
        if (Object.keys(ctx).length) ev.ctx = ctx;
        const g = opts.geo ?? {};
        for (const k of ['country', 'continent', 'region', 'city'] as const) if (g[k]) ev[k] = g[k];
        out.push(ev);
      }
  return out;
}

export function addUx(agg: Aggregates, ev: UxEvent) {
  const key =
    Object.keys(ev.attrs)
      .sort()
      .map((k) => `${k}=${ev.attrs[k]}`)
      .join('|') || '-';
  bump((agg.ux[ev.name] ??= {}), key);
}

const TUTORIAL_OUTCOMES = new Set(['reached', 'completed', 'skipped', 'left']);

/** Count a finished match on the analytics metrics (wiz-war-s4v.21.7). Every attribute is from a fixed set (seat
 * styles, schools, card definitions), never a player or match id. */
export function countMatch(s: MatchSummary) {
  const m = metrics();
  for (const [style, v] of Object.entries(s.agg.seats)) {
    const st = style.startsWith('ai:') ? style.slice(3) : style;
    if (v.wins) m.seats.add(v.wins, { 'wizwar.seat.style': st, 'wizwar.seat.won': true });
    if (v.seats - v.wins) m.seats.add(v.seats - v.wins, { 'wizwar.seat.style': st, 'wizwar.seat.won': false });
  }
  for (const [school, v] of Object.entries(s.agg.schools)) {
    if (v.wins) m.schoolSeats.add(v.wins, { 'wizwar.card.school': school, 'wizwar.seat.won': true });
    if (v.players - v.wins) m.schoolSeats.add(v.players - v.wins, { 'wizwar.card.school': school, 'wizwar.seat.won': false });
  }
  for (const [def, v] of Object.entries(s.agg.cards)) if (CARD_DEFS[def]) m.cardPlays.add(v.plays, { 'wizwar.card.def': def });
  m.matchTurns.record(s.agg.turns.total);
  m.matchDuration.record(s.agg.minutes.total * 60);
}

/** Count tutorial funnel events on the analytics metrics; ids, steps and outcomes outside the known set are dropped
 * (they come from the browser). */
export function countUx(events: UxEvent[]) {
  for (const e of events) {
    if (e.name !== 'wizwar.ux.tutorial') continue;
    const id = String(e.attrs['wizwar.tutorial.id']);
    const step = String(e.attrs['wizwar.tutorial.step']);
    const outcome = String(e.attrs['wizwar.tutorial.outcome']);
    const t = Object.hasOwn(TUTORIALS, id) ? TUTORIALS[id] : undefined;
    if (!t || !TUTORIAL_OUTCOMES.has(outcome)) continue;
    const i = t.steps.findIndex((x) => x.id === step);
    if (i < 0) continue;
    // the step index sorts the funnel in Grafana
    metrics().tutorialSteps.add(1, { 'wizwar.tutorial.id': id, 'wizwar.tutorial.step': `${String(i + 1).padStart(2, '0')}-${step}`, 'wizwar.tutorial.outcome': outcome });
  }
}

const DAY = 86_400_000;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Anonymous activity counts computed from the pseudonymous ids before the raw data expires (no ids in here). */
export interface Activity {
  /** day -> distinct players (HMAC ids) and devices active that day */
  daily: Record<string, { players: number; devices: number }>;
  /** month -> distinct players and devices (a lower bound once part of the month has been folded) */
  monthly: Record<string, { players: number; devices: number }>;
  /** day -> players active that day, and how many of them came back the next day and 7 days later */
  cohorts: Record<string, { size: number; d1: number; d7: number }>;
  /** country -> player-days (distinct players per day, summed); `unknown` without a country */
  countries: Record<string, number>;
  /** `country/region` and `country/region/city` -> player-days */
  regions: Record<string, number>;
  cities: Record<string, number>;
  /** device class / browser family / 2D-3D view -> device-days */
  deviceClasses: Record<string, number>;
  browsers: Record<string, number>;
  views: Record<string, number>;
}

export const emptyActivity = (): Activity => ({ daily: {}, monthly: {}, cohorts: {}, countries: {}, regions: {}, cities: {}, deviceClasses: {}, browsers: {}, views: {} });

/** Who was active on a day, from its raw files: player id -> country, device id -> context. */
interface DayIds {
  players: Map<string, Geo>;
  devices: Map<string, UxContext>;
}

/** Activity for the given days (raw ids in, anonymous counts out). `all` holds every raw day still kept, for months
 * and returns. */
export function computeActivity(days: string[], all: Map<string, DayIds>): Activity {
  const a = emptyActivity();
  const months = new Set<string>();
  for (const d of days) {
    const ids = all.get(d);
    if (!ids) continue;
    months.add(d.slice(0, 7));
    a.daily[d] = { players: ids.players.size, devices: ids.devices.size };
    for (const g of ids.players.values()) {
      bump(a.countries, g.country ?? 'unknown');
      if (g.country && g.region) bump(a.regions, `${g.country}/${g.region}`);
      if (g.country && g.city) bump(a.cities, `${g.country}/${g.region ?? '-'}/${g.city}`);
    }
    for (const ctx of ids.devices.values()) {
      bump(a.deviceClasses, ctx.deviceClass ?? 'unknown');
      bump(a.browsers, ctx.browser ?? 'unknown');
      bump(a.views, ctx.view ?? 'unknown');
    }
    const later = (n: number) => all.get(day(Date.parse(d) + n * DAY))?.players;
    const back = (n: number) => {
      const s = later(n);
      return s ? [...ids.players.keys()].filter((p) => s.has(p)).length : 0;
    };
    if (ids.players.size) a.cohorts[d] = { size: ids.players.size, d1: back(1), d7: back(7) };
  }
  for (const mo of months) {
    const players = new Set<string>();
    const devices = new Set<string>();
    for (const [d, ids] of all)
      if (d.startsWith(mo)) {
        for (const p of ids.players.keys()) players.add(p);
        for (const v of ids.devices.keys()) devices.add(v);
      }
    a.monthly[mo] = { players: players.size, devices: devices.size };
  }
  return a;
}

/** Folded activity plus newer activity: days and cohorts are taken as they are, months keep the larger count. */
function mergeActivity(a: Activity, b: Activity): Activity {
  Object.assign(a.daily, b.daily);
  Object.assign(a.cohorts, b.cohorts);
  for (const [m, v] of Object.entries(b.monthly)) {
    const o = a.monthly[m];
    a.monthly[m] = o ? { players: Math.max(o.players, v.players), devices: Math.max(o.devices, v.devices) } : v;
  }
  for (const k of ['countries', 'regions', 'cities', 'deviceClasses', 'browsers', 'views'] as const) mergeAggregates(a[k], b[k]);
  return a;
}

interface Folded {
  version: 1;
  /** day files up to and including this day have been folded in */
  through: string | null;
  agg: Aggregates;
  activity?: Activity;
}

/**
 * Raw analytics in `<dir>/analytics/` (matches-YYYY-MM-DD.jsonl, events-YYYY-MM-DD.jsonl), folded into
 * aggregates.json and deleted once older than `retentionDays`.
 */
export class AnalyticsStore {
  readonly dir: string;
  /** the secret behind the pseudonymous player ids (see analyticsSecret) */
  readonly secret: string;
  /** where each connected guest's last connection came from (in memory only, country level) */
  private readonly geo = new Map<string, Geo>();
  constructor(
    dataDir: string,
    readonly retentionDays = 30,
    private readonly now: () => number = Date.now,
    private readonly matchesDir: string | null = join(dataDir, 'matches'),
    secret?: string,
  ) {
    this.dir = join(dataDir, 'analytics');
    mkdirSync(this.dir, { recursive: true });
    this.secret = secret ?? analyticsSecret(dataDir);
  }

  /** Remember a guest's coarse location for the summary of its next finished match. */
  noteGuest(guestId: string, geo: Geo) {
    this.geo.delete(guestId);
    this.geo.set(guestId, geo);
    if (this.geo.size > 10_000) this.geo.delete(this.geo.keys().next().value!);
  }

  /** The pseudonymous player entries for a match's human seats. */
  players(rec: StoredMatch): SummaryPlayer[] {
    const out: SummaryPlayer[] = [];
    for (const s of rec.seats)
      if (s.kind === 'human') {
        const g = this.geo.get(s.guestId) ?? {};
        const p: SummaryPlayer = { id: pseudonymId(this.secret, s.guestId) };
        for (const k of ['country', 'region', 'city'] as const) if (g[k]) p[k] = g[k];
        out.push(p);
      }
    return out;
  }

  private cutoff() {
    return day(this.now() - this.retentionDays * DAY);
  }

  private append(kind: 'matches' | 'events', lines: unknown[]) {
    if (lines.length) appendFileSync(join(this.dir, `${kind}-${day(this.now())}.jsonl`), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  }

  /** Keep client UX events (allowlisted, see uxEventsFromOtlp). */
  ingest(events: UxEvent[]) {
    this.append('events', events);
    countUx(events);
  }

  /** Summarize a finished match into today's file. Returns false when it doesn't replay. */
  recordMatch(rec: StoredMatch): boolean {
    try {
      const s = summarizeMatch(rec);
      this.append('matches', [{ ...s, players: this.players(rec), ...(rec.customCards ? { customPack: rec.customCards.hash ?? 'custom' } : {}) }]);
      countMatch(s);
      return true;
    } catch {
      return false;
    }
  }

  private files() {
    return readdirSync(this.dir)
      .map((f) => f.match(/^(matches|events)-(\d{4}-\d{2}-\d{2})\.jsonl$/))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => ({ file: join(this.dir, m[0]), kind: m[1] as 'matches' | 'events', day: m[2] }));
  }

  private readLines<T>(file: string): T[] {
    const out: T[] = [];
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line) as T);
      } catch {
        // a torn last line: skip
      }
    }
    return out;
  }

  folded(): Folded {
    const f = join(this.dir, 'aggregates.json');
    if (existsSync(f)) {
      try {
        const v = JSON.parse(readFileSync(f, 'utf8')) as Folded;
        if (v?.version === 1 && v.agg) return { ...v, activity: v.activity ?? emptyActivity() };
      } catch {
        // rebuilt below
      }
    }
    return { version: 1, through: null, agg: emptyAggregates(), activity: emptyActivity() };
  }

  private add(agg: Aggregates, kind: 'matches' | 'events', file: string, seen?: Set<string>) {
    if (kind === 'matches')
      for (const s of this.readLines<MatchSummary>(file)) {
        if (seen?.has(s.id)) continue;
        seen?.add(s.id);
        mergeAggregates(agg, s.agg);
      }
    else for (const e of this.readLines<UxEvent>(file)) addUx(agg, e);
  }

  /** Who was active on each raw day still kept. */
  private ids(files = this.files()): Map<string, DayIds> {
    const all = new Map<string, DayIds>();
    const of = (d: string) => {
      let x = all.get(d);
      if (!x) all.set(d, (x = { players: new Map(), devices: new Map() }));
      return x;
    };
    for (const f of files) {
      const ids = of(f.day);
      if (f.kind === 'matches') {
        for (const s of this.readLines<MatchSummary>(f.file))
          for (const p of s.players ?? []) if (!ids.players.get(p.id)?.country) ids.players.set(p.id, { country: p.country, region: p.region, city: p.city });
      } else
        for (const e of this.readLines<UxEvent>(f.file)) {
          if (e.player && !ids.players.get(e.player)?.country) ids.players.set(e.player, { country: e.country, region: e.region, city: e.city });
          if (e.device) ids.devices.set(e.device, { ...ids.devices.get(e.device), ...e.ctx });
        }
    }
    return all;
  }

  /** Fold day files older than the retention period into aggregates.json and delete them. Returns how many. */
  purge(): number {
    const cutoff = this.cutoff();
    const old = this.files().filter((f) => f.day < cutoff);
    if (!old.length) return 0;
    const state = this.folded();
    for (const f of old) this.add(state.agg, f.kind, f.file);
    // unique and returning players need the ids: counted now, from every raw day still here, before they go
    state.activity = mergeActivity(state.activity ?? emptyActivity(), computeActivity([...new Set(old.map((f) => f.day))], this.ids()));
    state.through = old.map((f) => f.day).reduce((a, b) => (a > b ? a : b), state.through ?? '');
    const file = join(this.dir, 'aggregates.json');
    writeFileSync(`${file}.tmp`, JSON.stringify(state));
    renameSync(`${file}.tmp`, file);
    for (const f of old) rmSync(f.file, { force: true });
    return old.length;
  }

  /** Everything: folded aggregates, the raw day files, and finished stored matches not summarized yet. */
  report(): { generatedAt: string; retentionDays: number; foldedThrough: string | null; agg: Aggregates; activity: Activity; unreadable: number } {
    const state = this.folded();
    const agg = state.agg;
    const cutoff = this.cutoff();
    const seen = new Set<string>();
    const recent = this.files().filter((x) => x.day >= cutoff);
    for (const f of recent) this.add(agg, f.kind, f.file, seen);
    const activity = mergeActivity(state.activity ?? emptyActivity(), computeActivity([...new Set(recent.map((f) => f.day))], this.ids(recent)));
    let unreadable = 0;
    if (this.matchesDir && existsSync(this.matchesDir))
      for (const f of readdirSync(this.matchesDir)) {
        if (!f.endsWith('.json')) continue;
        try {
          const rec = JSON.parse(readFileSync(join(this.matchesDir, f), 'utf8')) as StoredMatch;
          if (rec.status !== 'finished' || seen.has(rec.id) || day(rec.updatedAt) < cutoff) continue;
          seen.add(rec.id);
          mergeAggregates(agg, summarizeMatch(rec).agg);
        } catch {
          unreadable++;
        }
      }
    return { generatedAt: new Date(this.now()).toISOString(), retentionDays: this.retentionDays, foldedThrough: state.through, agg, activity, unreadable };
  }
}

const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}%` : '-');

/** The report as plain text (npm run analytics:report). */
export function formatReport(r: ReturnType<AnalyticsStore['report']>): string {
  const a = r.agg;
  const lines: string[] = [];
  const h = (t: string) => lines.push('', `## ${t}`);
  const top = <T>(o: Record<string, T>, by: (v: T) => number, n = 25) =>
    Object.entries(o)
      .sort((x, y) => by(y[1]) - by(x[1]) || (x[0] < y[0] ? -1 : 1))
      .slice(0, n);
  lines.push(`Wiz-War analytics, ${r.generatedAt} (raw data kept ${r.retentionDays} days; folded through ${r.foldedThrough ?? 'never'})`);
  lines.push(`Finished matches: ${a.matches}${r.unreadable ? ` (${r.unreadable} stored match(es) could not be replayed)` : ''}`);
  const act = r.activity;
  h('Active players and devices per day (distinct pseudonymous ids)');
  for (const [d, v] of Object.entries(act.daily).sort().slice(-31)) lines.push(`${d}: players ${v.players}, devices ${v.devices}`);
  h('Active players and devices per month');
  for (const [m, v] of Object.entries(act.monthly).sort()) lines.push(`${m}: players ${v.players}, devices ${v.devices}`);
  h('Returning players (active on the day; back the next day, back 7 days later)');
  for (const [d, v] of Object.entries(act.cohorts).sort().slice(-31)) lines.push(`${d}: ${v.size}; day 1 ${v.d1} (${pct(v.d1, v.size)}); day 7 ${v.d7} (${pct(v.d7, v.size)})`);
  h('Players per country (player-days)');
  for (const [k, v] of top(act.countries, (v) => v, 50)) lines.push(`${k}: ${v}`);
  h('Players per region and city (player-days)');
  for (const [k, v] of top(act.regions, (v) => v, 50)) lines.push(`${k}: ${v}`);
  for (const [k, v] of top(act.cities, (v) => v, 50)) lines.push(`${k}: ${v}`);
  h('Devices (device-days): class, browser, view');
  for (const o of [act.deviceClasses, act.browsers, act.views])
    lines.push(
      top(o, (v) => v)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ') || '-',
    );
  h('Outcomes');
  for (const [k, v] of top(a.outcomes, (v) => v)) lines.push(`${k}: ${v}`);
  h('Game length');
  lines.push(
    `turns: mean ${a.matches ? (a.turns.total / a.matches).toFixed(1) : '-'}; ${Object.entries(a.turns.histogram)
      .map(([k, v]) => `${k}: ${v}`)
      .join(', ')}`,
  );
  lines.push(
    `minutes: mean ${a.minutes.count ? (a.minutes.total / a.minutes.count).toFixed(1) : '-'}; ${Object.entries(a.minutes.histogram)
      .map(([k, v]) => `${k}: ${v}`)
      .join(', ')}`,
  );
  h('Win rate per seat (human, AI style)');
  for (const [k, v] of top(a.seats, (v) => v.seats)) lines.push(`${k}: ${v.wins}/${v.seats} (${pct(v.wins, v.seats)})`);
  h('Win rate per school (players who played a card of it)');
  for (const [k, v] of top(a.schools, (v) => v.players)) lines.push(`${k}: plays ${v.plays}, won ${v.wins}/${v.players} (${pct(v.wins, v.players)})`);
  h('Cards (most played; win rate when played)');
  for (const [k, v] of top(a.cards, (v) => v.plays)) lines.push(`${k}: plays ${v.plays}, won ${v.wins}/${v.players} (${pct(v.wins, v.players)})`);
  h('Causes of death');
  for (const [k, v] of top(a.deaths, (v) => v)) lines.push(`${k}: ${v}`);
  h('Treasure, counters and boosts');
  lines.push(`treasure captures: ${a.treasureCaptures}`, `boosts: ${a.boosts}`, `counters: ${Object.values(a.counters).reduce((x, y) => x + y, 0)}`);
  for (const [k, v] of top(a.counters, (v) => v, 10)) lines.push(`  ${k}: ${v}`);
  h('Tutorial funnel (step reached, completed, skipped, left)');
  for (const [k, v] of top(a.ux['wizwar.ux.tutorial'] ?? {}, (v) => v, 200)) lines.push(`${k}: ${v}`);
  for (const [name, counts] of Object.entries(a.ux).filter(([n]) => n !== 'wizwar.ux.tutorial')) {
    h(name);
    for (const [k, v] of top(counts, (v) => v)) lines.push(`${k}: ${v}`);
  }
  return lines.join('\n') + '\n';
}
