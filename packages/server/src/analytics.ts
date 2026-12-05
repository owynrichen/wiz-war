// Gameplay analytics (wiz-war-zkq, docs/architecture/observability.md#gameplay-analytics): aggregates computed from
// stored match records (replayed through the deterministic engine) and from client UX events that arrive as OTel log
// records through the telemetry relay. Raw data (per-match summaries, UX events) is kept in day files for
// ANALYTICS_RETENTION_DAYS, then folded into aggregates.json and deleted. No guest ids, names or addresses are kept.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyActionMut, CARD_DEFS, newGame, type GameState } from '@wizwar/engine';
import { matchConfig } from './match.js';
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

export interface MatchSummary {
  id: string;
  /** ms since epoch the match finished (its last save) */
  at: number;
  agg: Aggregates;
}

/** Replay a finished match and count what happened in it. Throws if the record doesn't replay. */
export function summarizeMatch(rec: StoredMatch): MatchSummary {
  const agg = emptyAggregates();
  const state = newGame(matchConfig(rec.id, rec.settings, rec.seats, rec.seed));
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
  'wizwar.ux.setting': ['wizwar.setting.key', 'wizwar.setting.value'],
};

export interface UxEvent {
  t: number;
  name: string;
  attrs: Record<string, string | number | boolean>;
}

const SAFE = /^[\w.:-]{0,64}$/;
function otlpValue(v: unknown): string | number | boolean | undefined {
  const o = (v ?? {}) as Record<string, unknown>;
  if (typeof o.stringValue === 'string') return SAFE.test(o.stringValue) ? o.stringValue : undefined;
  if (typeof o.boolValue === 'boolean') return o.boolValue;
  if (o.intValue !== undefined && Number.isFinite(Number(o.intValue))) return Number(o.intValue);
  if (typeof o.doubleValue === 'number' && Number.isFinite(o.doubleValue)) return o.doubleValue;
  return undefined;
}

/** The allowlisted UX events in an (already scrubbed) OTLP/JSON logs body, with allowlisted attributes only. */
export function uxEventsFromOtlp(body: unknown, now = Date.now()): UxEvent[] {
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
        for (const a of attrs) {
          if (!keep.includes(a.key)) continue;
          const v = otlpValue(a.value);
          if (v !== undefined) ev.attrs[a.key] = v;
        }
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

const DAY = 86_400_000;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

interface Folded {
  version: 1;
  /** day files up to and including this day have been folded in */
  through: string | null;
  agg: Aggregates;
}

/**
 * Raw analytics in `<dir>/analytics/` (matches-YYYY-MM-DD.jsonl, events-YYYY-MM-DD.jsonl), folded into
 * aggregates.json and deleted once older than `retentionDays`.
 */
export class AnalyticsStore {
  readonly dir: string;
  constructor(
    dataDir: string,
    readonly retentionDays = 30,
    private readonly now: () => number = Date.now,
    private readonly matchesDir: string | null = join(dataDir, 'matches'),
  ) {
    this.dir = join(dataDir, 'analytics');
    mkdirSync(this.dir, { recursive: true });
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
  }

  /** Summarize a finished match into today's file. Returns false when it doesn't replay. */
  recordMatch(rec: StoredMatch): boolean {
    try {
      this.append('matches', [summarizeMatch(rec)]);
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
        if (v?.version === 1 && v.agg) return v;
      } catch {
        // rebuilt below
      }
    }
    return { version: 1, through: null, agg: emptyAggregates() };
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

  /** Fold day files older than the retention period into aggregates.json and delete them. Returns how many. */
  purge(): number {
    const cutoff = this.cutoff();
    const old = this.files().filter((f) => f.day < cutoff);
    if (!old.length) return 0;
    const state = this.folded();
    for (const f of old) this.add(state.agg, f.kind, f.file);
    state.through = old.map((f) => f.day).reduce((a, b) => (a > b ? a : b), state.through ?? '');
    const file = join(this.dir, 'aggregates.json');
    writeFileSync(`${file}.tmp`, JSON.stringify(state));
    renameSync(`${file}.tmp`, file);
    for (const f of old) rmSync(f.file, { force: true });
    return old.length;
  }

  /** Everything: folded aggregates, the raw day files, and finished stored matches not summarized yet. */
  report(): { generatedAt: string; retentionDays: number; foldedThrough: string | null; agg: Aggregates; unreadable: number } {
    const state = this.folded();
    const agg = state.agg;
    const cutoff = this.cutoff();
    const seen = new Set<string>();
    for (const f of this.files().filter((x) => x.day >= cutoff)) this.add(agg, f.kind, f.file, seen);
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
    return { generatedAt: new Date(this.now()).toISOString(), retentionDays: this.retentionDays, foldedThrough: state.through, agg, unreadable };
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
