// OpenTelemetry for the server (docs/architecture/observability.md): logs, traces and metrics share one resource.
// Logs go to an OTLP collector when OTEL_EXPORTER_OTLP_ENDPOINT (or OTEL_EXPORTER_OTLP_LOGS_ENDPOINT) is set, otherwise
// one JSON line per record on stdout. Traces and metrics are exported only when an endpoint is set (the OTLP exporters
// are loaded on first use, so nothing is imported without one); spans are still created so logs carry trace ids.
import {
  context,
  propagation,
  ROOT_CONTEXT,
  SeverityNumber,
  SpanKind,
  SpanStatusCode,
  trace,
  TraceFlags,
  type AnyValue,
  type Attributes,
  type Context,
  type Link,
  type Span,
  type SpanContext,
  type TextMapGetter,
} from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchLogRecordProcessor, LoggerProvider, SimpleLogRecordProcessor, type LogRecordExporter, type ReadableLogRecord } from '@opentelemetry/sdk-logs';
import { MeterProvider, PeriodicExportingMetricReader, type MetricReader, type PushMetricExporter } from '@opentelemetry/sdk-metrics';
import {
  AlwaysOffSampler,
  AlwaysOnSampler,
  BatchSpanProcessor,
  ParentBasedSampler,
  SimpleSpanProcessor,
  TraceIdRatioBasedSampler,
  TracerProvider,
  type Sampler,
  type SpanExporter,
} from '@opentelemetry/sdk-trace';
import { ATTR_ERROR_TYPE, ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';

export { SeverityNumber, SpanKind };
export type Severity = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
const SEVERITY: Record<Severity, SeverityNumber> = { DEBUG: SeverityNumber.DEBUG, INFO: SeverityNumber.INFO, WARN: SeverityNumber.WARN, ERROR: SeverityNumber.ERROR };
const SCOPE = 'wizwar-server';

/** Attribute names outside the OTel semantic conventions use the `wizwar.` namespace. */
export const ATTR = {
  guestId: 'wizwar.guest.id',
  matchId: 'wizwar.match.id',
  messageType: 'wizwar.message.type',
  limit: 'wizwar.limit',
  reason: 'wizwar.reason',
  actionType: 'wizwar.action.type',
  actionSource: 'wizwar.action.source',
  aiStyle: 'wizwar.ai.style',
  matchStatus: 'wizwar.match.status',
  aiPoolState: 'wizwar.ai.pool.state',
} as const;

/** One log record as written to the console: the OTel log data model with JSON field names. */
export interface JsonLogRecord {
  timestamp: string;
  observedTimestamp: string;
  severityText?: string;
  severityNumber?: number;
  body?: AnyValue;
  eventName?: string;
  attributes: Attributes;
  resource: Attributes;
  scope: { name: string; version?: string };
  trace_id?: string;
  span_id?: string;
  trace_flags?: number;
}

/** A valid span context whose trace is exported: only these trace ids may go into logs and reports (wiz-war-e8u). */
export const isSampled = (sc: SpanContext | undefined): sc is SpanContext => !!sc && trace.isSpanContextValid(sc) && (sc.traceFlags & TraceFlags.SAMPLED) === TraceFlags.SAMPLED;

/** The active span's context when its trace is sampled (exported to Tempo), else undefined. */
export const sampledSpanContext = (ctx: Context = context.active()): SpanContext | undefined => {
  const sc = trace.getSpanContext(ctx);
  return isSampled(sc) ? sc : undefined;
};

const iso = ([s, ns]: [number, number]) => new Date(s * 1000 + Math.floor(ns / 1e6)).toISOString();

export function toJson(r: ReadableLogRecord): JsonLogRecord {
  const span = r.spanContext && isSampled(r.spanContext) ? r.spanContext : undefined;
  return {
    timestamp: iso(r.hrTime),
    observedTimestamp: iso(r.hrTimeObserved),
    ...(r.severityText ? { severityText: r.severityText } : {}),
    ...(r.severityNumber ? { severityNumber: r.severityNumber } : {}),
    ...(r.body !== undefined ? { body: r.body } : {}),
    ...(r.eventName ? { eventName: r.eventName } : {}),
    attributes: r.attributes,
    resource: r.resource.attributes as Attributes,
    scope: { name: r.instrumentationScope.name, ...(r.instrumentationScope.version ? { version: r.instrumentationScope.version } : {}) },
    ...(span ? { trace_id: span.traceId, span_id: span.spanId, trace_flags: span.traceFlags } : {}),
  };
}

/** Writes each record as a JSON line (stdout by default). */
export class JsonLineExporter implements LogRecordExporter {
  constructor(private write: (line: string) => void = (l) => process.stdout.write(l + '\n')) {}
  export(records: ReadableLogRecord[], done: (r: { code: number }) => void) {
    for (const r of records) this.write(JSON.stringify(toJson(r)));
    done({ code: 0 });
  }
  async shutdown() {}
  async forceFlush() {}
}

/** An exporter whose implementation is imported on first use, so idle servers never load the OTLP code. */
class LazyExporter<T extends { export: (items: any, done: (r: any) => void) => void; shutdown(): Promise<void>; forceFlush?(): Promise<void> }> {
  private p: Promise<T> | null = null;
  constructor(private load: () => Promise<T>) {}
  private get() {
    return (this.p ??= this.load());
  }
  export(items: unknown, done: (r: { code: number; error?: Error }) => void) {
    this.get().then(
      (e) => e.export(items, done),
      (error) => done({ code: 1, error }),
    );
  }
  async shutdown() {
    if (this.p) await (await this.p).shutdown();
  }
  async forceFlush() {
    if (this.p) await (await this.p).forceFlush?.();
  }
}

/** The sampler named by OTEL_TRACES_SAMPLER / OTEL_TRACES_SAMPLER_ARG (default parentbased_always_on). */
export function samplerFromEnv(env: Record<string, string | undefined>): Sampler {
  const arg = Number(env.OTEL_TRACES_SAMPLER_ARG);
  const ratio = Number.isFinite(arg) && arg >= 0 && arg <= 1 && env.OTEL_TRACES_SAMPLER_ARG !== '' && env.OTEL_TRACES_SAMPLER_ARG !== undefined ? arg : 1;
  switch ((env.OTEL_TRACES_SAMPLER ?? '').trim().toLowerCase()) {
    case 'always_on':
      return new AlwaysOnSampler();
    case 'always_off':
      return new AlwaysOffSampler();
    case 'traceidratio':
      return new TraceIdRatioBasedSampler(ratio);
    case 'parentbased_always_off':
      return new ParentBasedSampler({ root: new AlwaysOffSampler() });
    case 'parentbased_traceidratio':
      return new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(ratio) });
    default:
      return new ParentBasedSampler({ root: new AlwaysOnSampler() });
  }
}

export interface TelemetryOptions {
  version?: string;
  /** replace the console output (tests) */
  write?: (line: string) => void;
  /** env to read OTEL_* settings from (default process.env) */
  env?: Record<string, string | undefined>;
  /** export spans here instead of OTLP (tests) */
  spanExporter?: SpanExporter;
  /** extra metric readers, e.g. the Prometheus reader or an in-memory one in tests */
  metricReaders?: MetricReader[];
}

let loggerProvider: LoggerProvider | null = null;
let tracerProvider: TracerProvider | null = null;
let meterProvider: MeterProvider | null = null;
let serviceVersion = 'unknown';
let contextReady = false;
const propagator = new W3CTraceContextPropagator();

/**
 * OTEL_RESOURCE_ATTRIBUTES (`key=value,key=value`, values percent-encoded) as resource attributes, e.g.
 * `deployment.environment=staging` to tell staging telemetry from prod's. Malformed pairs are skipped.
 */
export function envResourceAttributes(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of (env.OTEL_RESOURCE_ATTRIBUTES ?? '').split(',')) {
    const i = pair.indexOf('=');
    if (i <= 0) continue;
    try {
      out[decodeURIComponent(pair.slice(0, i).trim())] = decodeURIComponent(pair.slice(i + 1).trim());
    } catch {
      // not valid percent-encoding: skip the pair
    }
  }
  return out;
}

/** Set up the logger, tracer and meter providers. Called by main.ts; tests may call it with `write`/`spanExporter`. */
export function initTelemetry(opts: TelemetryOptions = {}) {
  const env = opts.env ?? process.env;
  void loggerProvider?.shutdown();
  void tracerProvider?.shutdown();
  void meterProvider?.shutdown();
  if (!contextReady) {
    // trace context follows async work (timers, promises), so AI moves and store writes join the message's trace
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    propagation.setGlobalPropagator(propagator);
    contextReady = true;
  }
  serviceVersion = opts.version ?? 'unknown';
  const resource = resourceFromAttributes({
    ...envResourceAttributes(env),
    [ATTR_SERVICE_NAME]: env.OTEL_SERVICE_NAME || SCOPE,
    [ATTR_SERVICE_VERSION]: serviceVersion,
  });
  const endpoint = !!env.OTEL_EXPORTER_OTLP_ENDPOINT;
  // a test that captures output keeps the console exporter even if the environment names a collector
  const otlp = (endpoint || !!env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT) && !opts.write;
  const logExporter = otlp ? new LazyExporter(async () => new (await import('@opentelemetry/exporter-logs-otlp-http')).OTLPLogExporter()) : new JsonLineExporter(opts.write);
  loggerProvider = new LoggerProvider({
    resource,
    processors: [otlp ? new BatchLogRecordProcessor({ exporter: logExporter as LogRecordExporter }) : new SimpleLogRecordProcessor({ exporter: logExporter as LogRecordExporter })],
  });

  const tracesOtlp = (endpoint || !!env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) && !opts.write;
  const spanProcessors = opts.spanExporter
    ? [new SimpleSpanProcessor({ exporter: opts.spanExporter })]
    : tracesOtlp
      ? [new BatchSpanProcessor({ exporter: new LazyExporter(async () => new (await import('@opentelemetry/exporter-trace-otlp-http')).OTLPTraceExporter()) as unknown as SpanExporter })]
      : [];
  tracerProvider = new TracerProvider({ resource, sampler: samplerFromEnv(env), spanProcessors });

  // OTEL_METRICS_EXPORTER=none keeps metrics off OTLP when Prometheus scrapes /metrics instead (no double counting)
  const metricsOtlp = (endpoint || !!env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT) && env.OTEL_METRICS_EXPORTER !== 'none' && !opts.write;
  const readers: MetricReader[] = [...(opts.metricReaders ?? [])];
  if (metricsOtlp)
    readers.push(
      new PeriodicExportingMetricReader({
        exporter: new LazyExporter(async () => new (await import('@opentelemetry/exporter-metrics-otlp-http')).OTLPMetricExporter()) as unknown as PushMetricExporter,
        exportIntervalMillis: Number(env.OTEL_METRIC_EXPORT_INTERVAL) || 60_000,
      }),
    );
  meterProvider = new MeterProvider({ resource, readers });
  const exporting = { logs: otlp, traces: tracesOtlp, metrics: metricsOtlp };
  return {
    otlp,
    exporting,
    shutdown: () => Promise.all([loggerProvider?.shutdown(), tracerProvider?.shutdown(), meterProvider?.shutdown()]).then(() => {}),
  };
}

function ensure() {
  // Under vitest nothing is written unless a test captures it.
  if (!loggerProvider) initTelemetry({ write: process.env.VITEST ? () => {} : undefined });
}

function logger() {
  ensure();
  return loggerProvider!.getLogger(SCOPE);
}

/** The current meter provider (instruments in metrics.ts are recreated when it changes). */
export function getMeterProvider() {
  ensure();
  return meterProvider!;
}

export function tracer() {
  ensure();
  return tracerProvider!.getTracer(SCOPE, serviceVersion);
}

/** Emit a log record. `attributes` use semantic-convention names (or `wizwar.*`); never tokens. */
/** One recent log record, kept in memory for problem reports (wiz-war-3e3.16). */
export interface RecentLog {
  time: number;
  severity: Severity;
  body: string;
  event?: string;
  traceId?: string;
  attributes: Attributes;
}
const RECENT_MAX = 2000;
const recent: RecentLog[] = [];
/** The last RECENT_MAX log records (oldest first); problem reports pick the ones about the reporter's match. */
export const recentLogs = (): readonly RecentLog[] => recent;

export function log(severity: Severity, body: string, attributes: Attributes = {}, eventName?: string) {
  const sc = sampledSpanContext();
  recent.push({
    time: Date.now(),
    severity,
    body,
    ...(eventName ? { event: eventName } : {}),
    ...(sc ? { traceId: sc.traceId } : {}),
    attributes,
  });
  if (recent.length > RECENT_MAX) recent.splice(0, recent.length - RECENT_MAX);
  logger().emit({
    severityNumber: SEVERITY[severity],
    severityText: severity,
    body,
    attributes,
    ...(eventName ? { eventName } : {}),
    // an unsampled trace never reaches Tempo, so its id would be a dead link in Loki
    context: sc ? context.active() : ROOT_CONTEXT,
  });
}

const securityHooks = new Set<(name: string, attributes: Attributes) => void>();
/** Observe security events (metrics count rate-limit hits this way). */
export function onSecurityEvent(f: (name: string, attributes: Attributes) => void) {
  securityHooks.add(f);
  return () => securityHooks.delete(f);
}

/** Security events (auth failures, rate limits, rejected input, connection closures): `wizwar.security.<name>`. */
export function securityEvent(name: string, attributes: Attributes = {}, severity: Severity = 'WARN') {
  log(severity, `security: ${name}`, attributes, `wizwar.security.${name}`);
  for (const f of securityHooks) f(name, attributes);
}

export function flushTelemetry() {
  return Promise.all([loggerProvider?.forceFlush(), tracerProvider?.forceFlush(), meterProvider?.forceFlush()]).then(() => {});
}

// --- traces --------------------------------------------------------------------

const getter: TextMapGetter<Record<string, unknown>> = {
  keys: (c) => Object.keys(c),
  get: (c, k) => {
    const v = c[k];
    return typeof v === 'string' && v.length <= 512 ? v : undefined;
  },
};

/**
 * The parent context named by a W3C `traceparent` (and optional `tracestate`) in a carrier: HTTP headers or the
 * WebSocket message envelope. Missing or malformed values give the root context.
 */
export function extractContext(carrier: Record<string, unknown> | undefined | null): Context {
  if (!carrier || typeof carrier !== 'object') return ROOT_CONTEXT;
  return propagator.extract(ROOT_CONTEXT, { traceparent: carrier.traceparent, tracestate: carrier.tracestate }, getter);
}

export interface SpanOptions {
  kind?: SpanKind;
  /** parent context (default: the active one) */
  parent?: Context;
  links?: Link[];
  /** errors that are the caller's fault (rule errors, bad input): recorded as error.type but not as span errors */
  expected?: (e: unknown) => boolean;
}

/** Run `fn` in a span that is active for its duration (and for any async work it starts). */
export function withSpan<T>(name: string, attributes: Attributes, fn: (span: Span) => T, opts: SpanOptions = {}): T {
  const span = tracer().startSpan(name, { kind: opts.kind ?? SpanKind.INTERNAL, attributes, links: opts.links }, opts.parent ?? context.active());
  return context.with(trace.setSpan(opts.parent ?? context.active(), span), () => {
    try {
      const r = fn(span);
      span.end();
      return r;
    } catch (e) {
      failSpan(span, e, opts.expected?.(e) ?? false);
      span.end();
      throw e;
    }
  });
}

/** error.type for an exception: its class name (e.g. RuleError), else its `name`. */
export function errorType(e: unknown): string {
  const err = e as Error | undefined;
  const name = err?.name && err.name !== 'Error' ? err.name : err?.constructor?.name;
  return name && name !== 'Object' ? name : 'Error';
}

/** Mark a span as failed by `e` (or, for expected errors, just note the error type). */
export function failSpan(span: Span, e: unknown, expected = false) {
  const err = e as Error;
  const type = errorType(e);
  span.setAttribute(ATTR_ERROR_TYPE, type);
  if (expected) return;
  span.recordException({ name: type, message: String(err?.message ?? e) });
  span.setStatus({ code: SpanStatusCode.ERROR, message: String(err?.message ?? e).slice(0, 200) });
}
