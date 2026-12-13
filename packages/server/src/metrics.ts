// Metric instruments (docs/architecture/observability.md#metrics). Semantic-convention names where they exist,
// `wizwar.*` otherwise. Instruments are recreated whenever initTelemetry installs a new meter provider.
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { Attributes, Counter, Histogram, MeterProvider } from '@opentelemetry/api';
import { AggregationTemporality, DataPointType, MetricReader, type HistogramMetricData, type MetricData } from '@opentelemetry/sdk-metrics';
import { ATTR, getMeterProvider, onSecurityEvent } from './telemetry.js';

/** A snapshot of live server state, read when metrics are collected. */
export interface ServerGauges {
  openSockets: number;
  guestsOnline: number;
  matchesByStatus: Record<string, number>;
  /** AI worker pool: threads, threads running a decision, decisions waiting for a thread */
  aiPool?: { size: number; busy: number; queued: number };
  /** what the startup restore did: matches rebuilt, failed to replay, or quarantined (saved by a newer version) */
  restore?: { restored: number; failed: number; quarantined: number };
  /** the card pack store (specs/012-card-creator phase 5): packs by state, and its size on disk */
  packs?: PackStats;
}

export interface PackStats {
  active: number;
  deleted: number;
  hidden: number;
  promoted: number;
  bytes: number;
}

const observers = new Set<() => ServerGauges>();
/** Report a server's live state on the gauges; returns the unregister function. */
export function observeServer(f: () => ServerGauges) {
  observers.add(f);
  return () => observers.delete(f);
}

// seconds buckets for in-process work (sub-millisecond to a few seconds)
const DURATION_BUCKETS = [0.0005, 0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

export interface Instruments {
  actions: Counter;
  actionDuration: Histogram;
  messageDuration: Histogram;
  messageSize: Histogram;
  aiDecision: Histogram;
  errors: Counter;
  reconnects: Counter;
  rateLimitHits: Counter;
  clientErrors: Counter;
  clientTelemetry: Counter;
  httpDuration: Histogram;
  matchesStarted: Counter;
  matchesEnded: Counter;
  matchFaults: Counter;
  connectionCloses: Counter;
  problemReports: Counter;
  packReports: Counter;
  packsExpired: Counter;
  seats: Counter;
  schoolSeats: Counter;
  cardPlays: Counter;
  matchTurns: Histogram;
  matchDuration: Histogram;
  tutorialSteps: Counter;
}

let eventLoop: ReturnType<typeof monitorEventLoopDelay> | null = null;
const LOOP_WINDOW_MS = 15_000;
let loopWindow = { p50: 0, p99: 0, max: 0 };

function create(provider: MeterProvider): Instruments {
  const meter = provider.getMeter('wizwar-server');
  const sum = (pick: (g: ServerGauges) => number) => [...observers].reduce((n, f) => n + pick(f()), 0);
  meter.createObservableUpDownCounter('wizwar.websocket.open', { description: 'Open WebSocket connections', unit: '{connection}' }).addCallback((r) => r.observe(sum((g) => g.openSockets)));
  meter.createObservableUpDownCounter('wizwar.guests.online', { description: 'Guests with at least one open connection', unit: '{guest}' }).addCallback((r) => r.observe(sum((g) => g.guestsOnline)));
  meter.createObservableUpDownCounter('wizwar.matches', { description: 'Matches held by the server, by status', unit: '{match}' }).addCallback((r) => {
    const by: Record<string, number> = { lobby: 0, playing: 0, finished: 0 };
    for (const f of observers) for (const [k, v] of Object.entries(f().matchesByStatus)) by[k] = (by[k] ?? 0) + v;
    for (const [status, n] of Object.entries(by)) r.observe(n, { [ATTR.matchStatus]: status });
  });
  // Prometheus: wizwar_matches_restore; WizwarMatchRestoreFailed alerts on failed > 0 (G6, wiz-war-czh.6)
  meter.createObservableGauge('wizwar.matches.restore', { description: 'Stored matches handled by the startup restore, by wizwar.restore.outcome', unit: '{match}' }).addCallback((r) => {
    const by = { restored: 0, failed: 0, quarantined: 0 };
    for (const f of observers) for (const [k, v] of Object.entries(f().restore ?? {})) by[k as keyof typeof by] += v;
    for (const [outcome, n] of Object.entries(by)) r.observe(n, { 'wizwar.restore.outcome': outcome });
  });
  // Prometheus: wizwar_packs{wizwar_pack_state}, wizwar_packs_size_bytes; WizwarPackStoreLarge alerts on growth
  meter.createObservableUpDownCounter('wizwar.packs', { description: 'Card packs in the pack store, by wizwar.pack.state', unit: '{pack}' }).addCallback((r) => {
    const by = { active: 0, deleted: 0, hidden: 0, promoted: 0 };
    let seen = false;
    for (const f of observers) {
      const p = f().packs;
      if (!p) continue;
      seen = true;
      for (const k of Object.keys(by) as (keyof typeof by)[]) by[k] += p[k];
    }
    if (seen) for (const [state, n] of Object.entries(by)) r.observe(n, { 'wizwar.pack.state': state });
  });
  meter.createObservableUpDownCounter('wizwar.packs.size', { description: 'Bytes of card packs in the pack store', unit: 'By' }).addCallback((r) => r.observe(sum((g) => g.packs?.bytes ?? 0)));
  meter.createObservableUpDownCounter('wizwar.ai.pool.workers', { description: 'AI worker threads, by wizwar.ai.pool.state (idle or busy)', unit: '{thread}' }).addCallback((r) => {
    let busy = 0;
    let size = 0;
    for (const f of observers) {
      const p = f().aiPool;
      if (!p) continue;
      busy += p.busy;
      size += p.size;
    }
    r.observe(busy, { [ATTR.aiPoolState]: 'busy' });
    r.observe(size - busy, { [ATTR.aiPoolState]: 'idle' });
  });
  meter
    .createObservableUpDownCounter('wizwar.ai.pool.queued', { description: 'AI decisions waiting for a worker thread', unit: '{decision}' })
    .addCallback((r) => r.observe(sum((g) => g.aiPool?.queued ?? 0)));
  if (!eventLoop) {
    eventLoop = monitorEventLoopDelay({ resolution: 20 });
    eventLoop.enable();
    // the histogram is cumulative, so report fixed windows: every scraper sees the last window, never lifetime values
    const el = eventLoop;
    setInterval(() => {
      if (el.count) loopWindow = { p50: el.percentile(50) / 1e9, p99: el.percentile(99) / 1e9, max: el.max / 1e9 };
      el.reset();
    }, LOOP_WINDOW_MS).unref();
  }
  const gauge = (name: string, description: string, read: () => number, unit = 's') => meter.createObservableGauge(name, { description, unit }).addCallback((r) => r.observe(read()));
  gauge('nodejs.eventloop.delay.p50', 'Event loop delay, 50th percentile over the last 15 s window', () => loopWindow.p50);
  gauge('nodejs.eventloop.delay.p99', 'Event loop delay, 99th percentile over the last 15 s window', () => loopWindow.p99);
  gauge('nodejs.eventloop.delay.max', 'Event loop delay, maximum over the last 15 s window', () => loopWindow.max);
  gauge('process.memory.usage', 'Resident set size', () => process.memoryUsage().rss, 'By');
  gauge('v8js.memory.heap.used', 'V8 heap in use', () => process.memoryUsage().heapUsed, 'By');
  // CPU (the AI worker threads included) and uptime, for the staging load test (tools/load-test.ts): a falling uptime
  // is a restart
  gauge('process.uptime', 'Seconds since the process started', () => process.uptime());
  meter.createObservableCounter('process.cpu.time', { description: 'CPU time, user plus system, all threads', unit: 's' }).addCallback((r) => {
    const c = process.cpuUsage();
    r.observe((c.user + c.system) / 1e6);
  });
  const hist = (name: string, description: string) => meter.createHistogram(name, { description, unit: 's', advice: { explicitBucketBoundaries: DURATION_BUCKETS } });
  return {
    actions: meter.createCounter('wizwar.actions', { description: 'Game actions applied', unit: '{action}' }),
    actionDuration: hist('wizwar.action.duration', 'Time to apply an action, persist it and send every recipient its view'),
    messageDuration: hist('wizwar.message.duration', 'Time to handle one WebSocket message, by type'),
    // uncompressed JSON size of each message sent (wiz-war-j2g); the wire carries it permessage-deflate compressed
    messageSize: meter.createHistogram('wizwar.message.sent.size', {
      description: 'Uncompressed size of one WebSocket message sent to a client, by type',
      unit: 'By',
      advice: { explicitBucketBoundaries: [256, 1024, 4096, 8192, 16384, 32768, 65536, 131072] },
    }),
    aiDecision: hist('wizwar.ai.decision.duration', 'Time for the AI to choose an action, by style'),
    errors: meter.createCounter('wizwar.errors', { description: 'Unhandled server errors, by error.type', unit: '{error}' }),
    reconnects: meter.createCounter('wizwar.reconnects', { description: 'Sign-ins with an existing token (returning or reconnecting guests)', unit: '{connection}' }),
    rateLimitHits: meter.createCounter('wizwar.rate_limit.hits', { description: 'Requests refused by an abuse limit, by wizwar.limit', unit: '{request}' }),
    clientErrors: meter.createCounter('wizwar.client.errors', { description: 'Client error reports accepted', unit: '{report}' }),
    clientTelemetry: meter.createCounter('wizwar.client.telemetry', { description: 'Client OTLP batches through the relay, by signal and outcome', unit: '{batch}' }),
    matchesStarted: meter.createCounter('wizwar.matches.started', { description: 'Matches started, by whether any seat is AI', unit: '{match}' }),
    matchesEnded: meter.createCounter('wizwar.matches.ended', { description: 'Matches finished, by wizwar.match.outcome', unit: '{match}' }),
    // Prometheus: wizwar_match_faults_total (WizwarMatchFaults, wiz-war-czh.32)
    matchFaults: meter.createCounter('wizwar.match.faults', { description: 'Timer or AI callbacks that failed in a match (recovered or the match aborted), by wizwar.fault.kind', unit: '{fault}' }),
    // Prometheus: wizwar_problem_reports_total (the new-report alert, wiz-war-s4v.21)
    packReports: meter.createCounter('wizwar.pack.reports', { description: 'Card packs reported by players, by wizwar.pack.reason', unit: '{report}' }),
    packsExpired: meter.createCounter('wizwar.packs.expired', {
      description: 'Card packs soft-deleted by the retention job (expired) or purged after the grace period (purged), by wizwar.pack.outcome',
      unit: '{pack}',
    }),
    problemReports: meter.createCounter('wizwar.problem_reports', { description: 'Problem reports filed by players, by wizwar.report.category', unit: '{report}' }),
    // gameplay analytics (wiz-war-s4v.21.7): low-cardinality counts from each finished match's summary and the
    // tutorial funnel, so Grafana can chart them; the full detail stays in /api/analytics
    seats: meter.createCounter('wizwar.analytics.seats', { description: 'Seats in finished matches, by wizwar.seat.style (human or AI style) and wizwar.seat.won', unit: '{seat}' }),
    schoolSeats: meter.createCounter('wizwar.analytics.school_seats', {
      description: 'Seats in finished matches that played a card of a school, by wizwar.card.school and wizwar.seat.won',
      unit: '{seat}',
    }),
    cardPlays: meter.createCounter('wizwar.analytics.card_plays', { description: 'Cards cast or used in finished matches, by wizwar.card.def', unit: '{play}' }),
    matchTurns: meter.createHistogram('wizwar.analytics.match.turns', {
      description: 'Turns in a finished match',
      unit: '{turn}',
      advice: { explicitBucketBoundaries: [10, 20, 30, 40, 60, 80, 120] },
    }),
    matchDuration: meter.createHistogram('wizwar.analytics.match.duration', {
      description: 'Wall-clock length of a finished match',
      unit: 's',
      advice: { explicitBucketBoundaries: [300, 600, 900, 1200, 1800, 2700, 3600, 5400] },
    }),
    tutorialSteps: meter.createCounter('wizwar.analytics.tutorial', {
      description: 'Tutorial funnel events, by wizwar.tutorial.id, wizwar.tutorial.step and wizwar.tutorial.outcome',
      unit: '{event}',
    }),
    connectionCloses: meter.createCounter('wizwar.connection.closes', { description: 'WebSocket connections closed, by wizwar.close.reason', unit: '{connection}' }),
    httpDuration: meter.createHistogram('http.server.request.duration', {
      description: 'Duration of HTTP server requests',
      unit: 's',
      advice: { explicitBucketBoundaries: [0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10] },
    }),
  };
}

let cache: { provider: MeterProvider; inst: Instruments } | null = null;
/** The instruments on the current meter provider. */
export function metrics(): Instruments {
  const provider = getMeterProvider();
  if (cache?.provider !== provider) cache = { provider, inst: create(provider) };
  return cache.inst;
}

onSecurityEvent((name, a) => {
  if (name === 'rate_limited') metrics().rateLimitHits.add(1, { [ATTR.limit]: String(a[ATTR.limit] ?? 'unknown') });
});

/** Seconds since `start` (a performance.now() value). */
export const since = (start: number) => (performance.now() - start) / 1000;

// --- Prometheus ------------------------------------------------------------------

/** A pull reader for the optional /metrics endpoint (PROMETHEUS_METRICS=1). */
export class PrometheusReader extends MetricReader {
  constructor() {
    super({ aggregationTemporalitySelector: () => AggregationTemporality.CUMULATIVE });
  }
  protected async onShutdown() {}
  protected async onForceFlush() {}
  /** The current metrics in the Prometheus text exposition format. */
  async text() {
    const { resourceMetrics } = await this.collect();
    return toPrometheus(resourceMetrics.scopeMetrics.flatMap((s) => s.metrics));
  }
}

const UNIT_SUFFIX: Record<string, string> = { s: '_seconds', By: '_bytes' };
const promName = (d: MetricData['descriptor']) => d.name.replace(/[^a-zA-Z0-9_:]/g, '_') + (UNIT_SUFFIX[d.unit] ?? '');
const esc = (v: unknown) => String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
const labels = (a: Attributes, extra: Record<string, string> = {}) => {
  const all = { ...Object.fromEntries(Object.entries(a).map(([k, v]) => [k.replace(/[^a-zA-Z0-9_]/g, '_'), v])), ...extra };
  const parts = Object.entries(all).map(([k, v]) => `${k}="${esc(v)}"`);
  return parts.length ? `{${parts.join(',')}}` : '';
};

/** Render metric data in the Prometheus text format (counters get `_total`, units a suffix). */
export function toPrometheus(list: MetricData[]): string {
  const out: string[] = [];
  for (const md of list) {
    let name = promName(md.descriptor);
    const counter = md.dataPointType === DataPointType.SUM && md.isMonotonic;
    if (counter) name += '_total';
    const type = md.dataPointType === DataPointType.HISTOGRAM ? 'histogram' : counter ? 'counter' : 'gauge';
    if (md.descriptor.description) out.push(`# HELP ${name} ${md.descriptor.description.replace(/\n/g, ' ')}`);
    out.push(`# TYPE ${name} ${type}`);
    if (md.dataPointType === DataPointType.HISTOGRAM) {
      for (const dp of (md as HistogramMetricData).dataPoints) {
        const { boundaries, counts } = dp.value.buckets;
        let acc = 0;
        boundaries.forEach((b, i) => {
          acc += counts[i];
          out.push(`${name}_bucket${labels(dp.attributes, { le: String(b) })} ${acc}`);
        });
        out.push(`${name}_bucket${labels(dp.attributes, { le: '+Inf' })} ${dp.value.count}`);
        out.push(`${name}_sum${labels(dp.attributes)} ${dp.value.sum ?? 0}`);
        out.push(`${name}_count${labels(dp.attributes)} ${dp.value.count}`);
      }
    } else for (const dp of md.dataPoints as { attributes: Attributes; value: number }[]) out.push(`${name}${labels(dp.attributes)} ${dp.value}`);
  }
  return out.join('\n') + '\n';
}
