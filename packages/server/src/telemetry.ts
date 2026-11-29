// Structured logs in the OpenTelemetry log data model (docs/architecture/observability.md).
// Records go through the OTel Logs SDK: to an OTLP collector when OTEL_EXPORTER_OTLP_ENDPOINT (or
// OTEL_EXPORTER_OTLP_LOGS_ENDPOINT) is set, otherwise as one JSON line per record on stdout.
import { context, SeverityNumber, trace, type AnyValue, type Attributes } from '@opentelemetry/api';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchLogRecordProcessor, LoggerProvider, SimpleLogRecordProcessor, type LogRecordExporter, type ReadableLogRecord } from '@opentelemetry/sdk-logs';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';

export { SeverityNumber };
export type Severity = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
const SEVERITY: Record<Severity, SeverityNumber> = { DEBUG: SeverityNumber.DEBUG, INFO: SeverityNumber.INFO, WARN: SeverityNumber.WARN, ERROR: SeverityNumber.ERROR };

/** Attribute names outside the OTel semantic conventions use the `wizwar.` namespace. */
export const ATTR = {
  guestId: 'wizwar.guest.id',
  matchId: 'wizwar.match.id',
  messageType: 'wizwar.message.type',
  limit: 'wizwar.limit',
  reason: 'wizwar.reason',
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

const iso = ([s, ns]: [number, number]) => new Date(s * 1000 + Math.floor(ns / 1e6)).toISOString();

export function toJson(r: ReadableLogRecord): JsonLogRecord {
  const span = r.spanContext && trace.isSpanContextValid(r.spanContext) ? r.spanContext : undefined;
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

export interface TelemetryOptions {
  version?: string;
  /** replace the console output (tests) */
  write?: (line: string) => void;
  /** env to read OTEL_* settings from (default process.env) */
  env?: Record<string, string | undefined>;
}

let provider: LoggerProvider | null = null;
let otlp = false;

/** Set up the logger provider. Called by main.ts; tests may call it with `write` to capture records. */
export function initTelemetry(opts: TelemetryOptions = {}) {
  const env = opts.env ?? process.env;
  void provider?.shutdown();
  const resource = resourceFromAttributes({
    [ATTR_SERVICE_NAME]: env.OTEL_SERVICE_NAME || 'wizwar-server',
    [ATTR_SERVICE_VERSION]: opts.version ?? 'unknown',
  });
  otlp = !!(env.OTEL_EXPORTER_OTLP_ENDPOINT || env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT);
  // a test that captures output keeps the console exporter even if the environment names a collector
  const processor = otlp && !opts.write ? new BatchLogRecordProcessor({ exporter: new OTLPLogExporter() }) : new SimpleLogRecordProcessor({ exporter: new JsonLineExporter(opts.write) });
  if (opts.write) otlp = false;
  provider = new LoggerProvider({ resource, processors: [processor] });
  return { otlp, shutdown: () => provider?.shutdown() ?? Promise.resolve() };
}

function logger() {
  // Under vitest nothing is written unless a test captures it.
  if (!provider) initTelemetry({ write: process.env.VITEST ? () => {} : undefined });
  return provider!.getLogger('wizwar-server');
}

/** Emit a log record. `attributes` use semantic-convention names (or `wizwar.*`); never tokens. */
export function log(severity: Severity, body: string, attributes: Attributes = {}, eventName?: string) {
  logger().emit({
    severityNumber: SEVERITY[severity],
    severityText: severity,
    body,
    attributes,
    ...(eventName ? { eventName } : {}),
    context: context.active(),
  });
}

/** Security events (auth failures, rate limits, rejected input, connection closures): `wizwar.security.<name>`. */
export function securityEvent(name: string, attributes: Attributes = {}, severity: Severity = 'WARN') {
  log(severity, `security: ${name}`, attributes, `wizwar.security.${name}`);
}

export function flushTelemetry() {
  return provider?.forceFlush() ?? Promise.resolve();
}

