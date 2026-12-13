// The browser OpenTelemetry SDK (loaded lazily by telemetry.ts, only with telemetry on): traces, metrics and logs
// exported as OTLP/JSON to the server's relay, plus the document-load and fetch instrumentations and web vitals.
import { context, propagation, ROOT_CONTEXT, SeverityNumber, SpanKind, SpanStatusCode, trace, type Histogram, type Counter, type Span as OtelSpan } from '@opentelemetry/api';
import { ExportResultCode, W3CTraceContextPropagator, type ExportResult } from '@opentelemetry/core';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { DocumentLoadInstrumentation } from '@opentelemetry/instrumentation-document-load';
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch';
import { noteTrace, where } from './diagnostics';
import { deviceContext } from './telemetry';
import { JsonLogsSerializer, JsonMetricsSerializer, JsonTraceSerializer } from '@opentelemetry/otlp-transformer';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchLogRecordProcessor, LoggerProvider, type ReadableLogRecord } from '@opentelemetry/sdk-logs';
import { MeterProvider, PeriodicExportingMetricReader, type ResourceMetrics } from '@opentelemetry/sdk-metrics';
import { BatchSpanProcessor, ParentBasedSampler, StackContextManager, TraceIdRatioBasedSampler, TracerProvider, type ReadableSpan } from '@opentelemetry/sdk-trace';
import { onCLS, onLCP } from 'web-vitals';
import { onINP } from 'web-vitals/attribution';
import { postJson } from './errorReporting';
import {
  cappedEvents,
  cappedLog,
  ConnectionTelemetry,
  hiddenPeriods,
  INP_LOG_MS,
  inpAttributes,
  Interactions,
  metricContext,
  telemetryConfig,
  type Attrs,
  type ImplSpan,
  type Severity,
  type TelemetryConfig,
  type TelemetryImpl,
  type WsData,
  type WsEvent,
} from './telemetryCore';
import { CLIENT_VERSION } from './version';

const SCOPE = 'wizwar-client';
/** the relay refuses bodies over 64 KiB */
const MAX_BODY = 60 * 1024;
const RELAY = '/api/telemetry/v1/';

type Post = (path: string, body: Uint8Array) => Promise<boolean>;

/** An OTLP/JSON exporter to the relay (fetch with keepalive; sendBeacon once the page is hidden). */
class RelayExporter<T> {
  constructor(
    private readonly signal: 'traces' | 'metrics' | 'logs',
    private readonly serialize: (items: T) => Uint8Array | undefined,
    private readonly post: Post,
  ) {}
  export(items: T, done: (r: ExportResult) => void): void {
    const body = this.serialize(items);
    // a batch over the relay's limit (many resource timings, say) goes in halves rather than being dropped
    if (body && body.length > MAX_BODY && Array.isArray(items) && items.length > 1) {
      const half = Math.ceil(items.length / 2);
      return this.export(items.slice(0, half) as T, (a) =>
        this.export(items.slice(half) as T, (b) => done({ code: a.code === ExportResultCode.SUCCESS && b.code === ExportResultCode.SUCCESS ? ExportResultCode.SUCCESS : ExportResultCode.FAILED })),
      );
    }
    if (!body || body.length > MAX_BODY) return done({ code: ExportResultCode.FAILED });
    void this.post(RELAY + this.signal, body).then((ok) => done({ code: ok ? ExportResultCode.SUCCESS : ExportResultCode.FAILED }));
  }
  forceFlush() {
    return Promise.resolve();
  }
  shutdown() {
    return Promise.resolve();
  }
}

const s = 1;
/** Instruments (semantic-convention style names, `wizwar.client.*`), with bucket boundaries for histograms. */
export const INSTRUMENTS: Record<string, { unit: string; description: string; buckets?: number[] }> = {
  'wizwar.client.load.duration': { unit: 's', description: 'Navigation start to the end of the load event', buckets: [0.25, 0.5, 1, 2, 3, 5, 8, 13, 20] },
  'wizwar.client.lcp': { unit: 's', description: 'Largest Contentful Paint', buckets: [0.5, 1, 1.5, 2, 2.5, 3, 4, 6, 10] },
  'wizwar.client.inp': { unit: 's', description: 'Interaction to Next Paint', buckets: [0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2] },
  'wizwar.client.cls': { unit: '1', description: 'Cumulative Layout Shift', buckets: [0.01, 0.05, 0.1, 0.15, 0.25, 0.5, 1] },
  'wizwar.client.frame.duration': { unit: 's', description: '3D board frame time, by quality tier', buckets: [s / 120, s / 60, s / 45, s / 30, s / 20, s / 15, s / 10, 0.25, 0.5] },
  'wizwar.client.fps': { unit: '{frame}/s', description: '3D board frames per second (one value a second), by quality tier', buckets: [5, 10, 15, 20, 30, 45, 55, 60, 90, 120] },
  'wizwar.client.action.duration': { unit: 's', description: 'Click to board updated (action sent, state received, frame painted)', buckets: [0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 1, 2, 5, 10] },
  'wizwar.client.action.reply': { unit: 's', description: 'Action sent to its reply received (network round trip and server)', buckets: [0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 1, 2, 5, 10] },
  'wizwar.client.action.render': {
    unit: 's',
    description: 'State received to the next painted frame (message handling, React and the board)',
    buckets: [0.016, 0.033, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2, 5],
  },
  'wizwar.client.connect.duration': { unit: 's', description: 'WebSocket opened to welcome received', buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10] },
  'wizwar.client.models.duration': { unit: 's', description: "A match's essential models fetched", buckets: [0.25, 0.5, 1, 2, 3, 5, 8, 13] },
  'wizwar.client.webgl.context_lost': { unit: '{event}', description: 'WebGL contexts lost (the board falls back to 2D), by wizwar.device.class' },
  'wizwar.client.webgl.context_restored': { unit: '{event}', description: 'WebGL contexts restored (the board returns to 3D)' },
  'wizwar.client.reconnects': { unit: '{attempt}', description: 'WebSocket reconnect attempts, by outcome' },
  'wizwar.client.hangs': { unit: '{event}', description: 'Hangs detected (no reply in 15 s, or a frozen page), by wizwar.hang.kind' },
  'wizwar.client.quality.downgrades': { unit: '{event}', description: '3D quality tier dropped to low' },
};

const SEVERITY: Record<Severity, SeverityNumber> = { DEBUG: SeverityNumber.DEBUG, INFO: SeverityNumber.INFO, WARN: SeverityNumber.WARN };
const epoch = (t: number) => performance.timeOrigin + t;

export interface SdkOptions {
  post?: Post;
  /** default true; off in unit tests (no DOM) */
  instrument?: boolean;
  metricIntervalMs?: number;
}

/** 16 hex characters: not a UUID or guest id, so the relay's scrubber keeps it. */
export function instanceId(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export function createTelemetry(cfg: TelemetryConfig = telemetryConfig(), opts: SdkOptions = {}): TelemetryImpl & { flush(): Promise<void> } {
  const post = opts.post ?? postJson;
  // Metrics are cumulative per page load: without an instance id every open tab writes the same Prometheus series
  // and each one's lower count reads as a counter reset, inflating increase() (wiz-war-d4z). Random per page, not stored.
  const resource = resourceFromAttributes({
    'service.name': SCOPE,
    'service.version': CLIENT_VERSION,
    'service.instance.id': instanceId(),
    'telemetry.sdk.language': 'webjs',
  });
  const propagator = new W3CTraceContextPropagator();

  const tracerProvider = new TracerProvider({
    resource,
    sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(cfg.sampleRatio) }),
    spanProcessors: [
      new BatchSpanProcessor({
        exporter: new RelayExporter<ReadableSpan[]>('traces', (x) => JsonTraceSerializer.serializeRequest(x), post),
        maxExportBatchSize: 64,
        scheduledDelayMillis: 10_000,
        maxQueueSize: 512,
      }),
    ],
  });
  const reader = new PeriodicExportingMetricReader({
    exporter: new RelayExporter<ResourceMetrics>('metrics', (x) => JsonMetricsSerializer.serializeRequest(x), post),
    exportIntervalMillis: opts.metricIntervalMs ?? 60_000,
  });
  const meterProvider = new MeterProvider({ resource, readers: [reader] });
  const loggerProvider = new LoggerProvider({
    resource,
    processors: [
      new BatchLogRecordProcessor({
        exporter: new RelayExporter<ReadableLogRecord[]>('logs', (x) => JsonLogsSerializer.serializeRequest(x), post),
        scheduledDelayMillis: 10_000,
        maxExportBatchSize: 50,
      }),
    ],
  });
  const tracer = tracerProvider.getTracer(SCOPE, CLIENT_VERSION);
  const meter = meterProvider.getMeter(SCOPE, CLIENT_VERSION);
  const logger = loggerProvider.getLogger(SCOPE, CLIENT_VERSION);

  const instruments = new Map<string, Histogram | Counter>();
  const instrument = (kind: 'histogram' | 'counter', name: string) => {
    let i = instruments.get(name);
    if (!i) {
      const d = INSTRUMENTS[name] ?? { unit: '1', description: name };
      i =
        kind === 'histogram'
          ? meter.createHistogram(name, { unit: d.unit, description: d.description, ...(d.buckets ? { advice: { explicitBucketBoundaries: d.buckets } } : {}) })
          : meter.createCounter(name, { unit: d.unit, description: d.description });
      instruments.set(name, i);
    }
    return i;
  };

  const wrap = (sp: OtelSpan): ImplSpan & { otel: OtelSpan } => ({
    otel: sp,
    event: (name, attrs, time) => sp.addEvent(name, attrs, time),
    set: (attrs) => sp.setAttributes(attrs),
    fail: (errorType, message) => {
      sp.setAttribute('error.type', errorType);
      sp.setStatus({ code: SpanStatusCode.ERROR, message });
    },
    end: (time) => sp.end(time),
    context: () => {
      const carrier: Record<string, string> = {};
      propagator.inject(trace.setSpan(ROOT_CONTEXT, sp), carrier, { set: (c, k, v) => (c[k] = v) });
      return carrier.traceparent ? { traceparent: carrier.traceparent, ...(carrier.tracestate ? { tracestate: carrier.tracestate } : {}) } : null;
    },
  });

  const startSpan = (name: string, attrs: Attrs, start: number, kind: 'client' | 'internal') =>
    wrap(tracer.startSpan(name, { attributes: attrs, startTime: start, kind: kind === 'client' ? SpanKind.CLIENT : SpanKind.INTERNAL }, ROOT_CONTEXT));
  let device: { cls: string; browser: string } | undefined;
  const deviceOnce = () => {
    if (device) return device;
    try {
      const d = deviceContext();
      device = { cls: String(d['wizwar.device.class']), browser: String(d['wizwar.browser']) };
    } catch {
      device = { cls: 'unknown', browser: 'other' };
    }
    return device;
  };
  const record = (kind: 'histogram' | 'counter', name: string, value: number, attrs: Attrs) => {
    attrs = { ...metricContext(name, deviceOnce(), where.screen), ...attrs };
    const i = instrument(kind, name);
    if (kind === 'histogram') (i as Histogram).record(value, attrs);
    else (i as Counter).add(value, attrs);
  };
  const interactions = new Interactions({ span: startSpan, histogram: (name, value, attrs) => record('histogram', name, value, attrs) });
  const impl = {
    span: startSpan,
    record,
    send: <M extends { t: string }>(msg: M) => interactions.send(msg),
    ws: (kind: WsEvent, data: WsData, time: number) => connection.on(kind, data, time),
    log: cappedLog(
      (severity: Severity, event: string, body: string, attrs: Attrs, sp: ImplSpan | null, time: number) =>
        logger.emit({
          severityNumber: SEVERITY[severity],
          severityText: severity,
          body,
          eventName: event,
          attributes: attrs,
          timestamp: epoch(time),
          // only a sampled span's trace reaches Tempo; an unsampled id would be a dead link in Loki
          context: sp && (sp as ImplSpan & { otel: OtelSpan }).otel.spanContext().traceFlags & 1 ? trace.setSpan(ROOT_CONTEXT, (sp as ImplSpan & { otel: OtelSpan }).otel) : ROOT_CONTEXT,
        }),
      cfg,
    ),
    event: cappedEvents((name: string, attrs: Attrs, time: number) =>
      logger.emit({ severityNumber: SeverityNumber.INFO, severityText: 'INFO', body: name, eventName: name, attributes: attrs, timestamp: epoch(time), context: ROOT_CONTEXT }),
    ),
    flush: async () => {
      await Promise.all([tracerProvider.forceFlush(), meterProvider.forceFlush(), loggerProvider.forceFlush()]).catch(() => {});
    },
  };
  const connection = new ConnectionTelemetry({ span: startSpan, record, log: impl.log, interactions });

  if (opts.instrument !== false) {
    context.setGlobalContextManager(new StackContextManager().enable());
    propagation.setGlobalPropagator(propagator);
    trace.setGlobalTracerProvider(tracerProvider);
    registerInstrumentations({
      tracerProvider,
      instrumentations: [
        new DocumentLoadInstrumentation({ ignoreNetworkEvents: true }),
        // never trace our own reports (they would trace themselves forever)
        new FetchInstrumentation({
          ignoreUrls: [/\/api\/telemetry\//, /\/api\/client-errors/, /\/api\/reports/],
          clearTimingResources: true,
          // problem reports list the trace ids of recent requests (wiz-war-3e3.16)
          applyCustomAttributesOnSpan: (span) => {
            const c = span.spanContext();
            noteTrace('fetch', `00-${c.traceId}-${c.spanId}-0${c.traceFlags & 1}`);
          },
        }),
      ],
    });
    const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav?.loadEventEnd) impl.record('histogram', 'wizwar.client.load.duration', nav.loadEventEnd / 1000, {});
    onLCP((m) => impl.record('histogram', 'wizwar.client.lcp', m.value / 1000, { 'wizwar.vital.rating': m.rating }));
    // a page hidden during the interaction (or the long frame before it) measures the paused tab, not jank: it is
    // logged with page_hidden but kept out of the INP histogram (wiz-war-d4z)
    const visibility = hiddenPeriods(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', () => visibility.change(document.visibilityState === 'hidden'));
    onINP((m) => {
      const at = m.attribution.interactionTime ?? performance.now() - m.value;
      const from = Math.min(at, ...(m.attribution.longAnimationFrameEntries ?? []).map((f) => f.startTime));
      const hidden = visibility.hiddenDuring(from, at + m.value);
      if (!hidden) impl.record('histogram', 'wizwar.client.inp', m.value / 1000, { 'wizwar.vital.rating': m.rating });
      if (m.value < INP_LOG_MS) return;
      // a span over the interaction, so the log has a trace id and lines up with the fetch and message spans
      const sp = startSpan('wizwar.inp', { 'wizwar.vital.rating': m.rating }, at, 'internal');
      impl.log('WARN', 'wizwar.client.inp.slow', 'Slow interaction to next paint', inpAttributes(m.value, m.attribution, hidden), sp, at + m.value);
      sp.end(at + m.value);
    });
    onCLS((m) => impl.record('histogram', 'wizwar.client.cls', m.value, { 'wizwar.vital.rating': m.rating }));
    // after the web-vitals listeners (registered first, so their final values are in): send what's batched with
    // sendBeacon (postJson switches once the page is hidden)
    const flush = () => void impl.flush();
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
    window.addEventListener('pagehide', flush);
  }
  return impl;
}
