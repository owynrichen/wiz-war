// Relay for browser telemetry (POST /api/telemetry/v1/{traces,metrics,logs}): OTLP/JSON from our own client is
// scrubbed of anything identifying and forwarded to the collector, so no collector is exposed to the internet.
import { scrub } from './clientErrors.js';

export type Signal = 'traces' | 'metrics' | 'logs';
export const SIGNALS: Signal[] = ['traces', 'metrics', 'logs'];
export const CLIENT_SERVICE_NAME = 'wizwar-client';

/** Attributes the client must never send (or that would identify a player), dropped wherever they appear. */
const DROP = [
  /^client\./,
  /^user\./,
  /^enduser\./,
  /^session\./,
  /^user_agent\./,
  /^http\.request\.header\./,
  /^http\.response\.header\./,
  /^network\.(peer|local)\./,
  /^host\./,
  /^geo\./,
  /^url\.query$/,
  /^wizwar\.guest\./,
  /^wizwar\.analytics\./,
  /token/i,
  /^browser\.(language|languages)$/,
];

const MAX_DEPTH = 12;

interface KeyValue {
  key: string;
  value?: unknown;
}

function cleanValue(v: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH || v === null || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  if (typeof o.stringValue === 'string') return { ...o, stringValue: scrub(o.stringValue) };
  if (o.arrayValue && typeof o.arrayValue === 'object') {
    const vals = (o.arrayValue as { values?: unknown[] }).values;
    return { arrayValue: { values: Array.isArray(vals) ? vals.map((x) => cleanValue(x, depth + 1)) : [] } };
  }
  if (o.kvlistValue && typeof o.kvlistValue === 'object') return { kvlistValue: { values: cleanAttributes((o.kvlistValue as { values?: unknown }).values, depth + 1) } };
  return o;
}

function cleanAttributes(list: unknown, depth: number): KeyValue[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((kv): kv is KeyValue => !!kv && typeof kv === 'object' && typeof (kv as KeyValue).key === 'string' && !DROP.some((r) => r.test((kv as KeyValue).key)))
    .map((kv) => ({ key: kv.key, value: cleanValue(kv.value, depth) }));
}

/** Walk an OTLP/JSON body: drop identifying attributes and scrub strings in attributes, names and bodies. */
function walk(node: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return undefined;
  if (Array.isArray(node)) return node.map((x) => walk(x, depth + 1));
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === 'attributes') out[k] = cleanAttributes(v, depth + 1);
    else if (k === 'body') out[k] = cleanValue(v, depth + 1);
    else if ((k === 'name' || k === 'message') && typeof v === 'string') out[k] = scrub(v).slice(0, 256);
    else out[k] = walk(v, depth + 1);
  }
  return out;
}

const RESOURCE_KEY: Record<Signal, string> = { traces: 'resourceSpans', metrics: 'resourceMetrics', logs: 'resourceLogs' };

/**
 * A scrubbed copy of an OTLP/JSON export request for `signal`, or null when it isn't one. The resource always says
 * `service.name: wizwar-client` so browser data can't pose as the server; `extra` resource attributes (the server's
 * `deployment.environment`) replace any the browser sent.
 */
export function sanitizeOtlp(signal: Signal, body: unknown, extra: Record<string, string> = {}): Record<string, unknown> | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const list = (body as Record<string, unknown>)[RESOURCE_KEY[signal]];
  if (!Array.isArray(list) || list.length > 16) return null;
  const cleaned = (walk(list, 0) as Record<string, unknown>[]).filter((r) => r && typeof r === 'object');
  for (const r of cleaned) {
    const res = (r.resource && typeof r.resource === 'object' ? r.resource : {}) as { attributes?: KeyValue[] };
    const forced = [['service.name', CLIENT_SERVICE_NAME], ...Object.entries(extra)].map(([key, v]) => ({ key, value: { stringValue: v } }));
    const attrs = (res.attributes ?? []).filter((a) => !forced.some((f) => f.key === a.key));
    r.resource = { ...res, attributes: [...forced, ...attrs] };
  }
  return { [RESOURCE_KEY[signal]]: cleaned };
}

/** The opt-out signals a browser can send: Global Privacy Control, Do Not Track, or our own header. */
export function optedOut(headers: Record<string, string | string[] | undefined>) {
  const h = (k: string) =>
    String(headers[k] ?? '')
      .trim()
      .toLowerCase();
  return h('sec-gpc') === '1' || h('dnt') === '1' || h('x-wizwar-telemetry') === 'off';
}

/** Where to forward a signal: OTEL_EXPORTER_OTLP_<SIGNAL>_ENDPOINT, else OTEL_EXPORTER_OTLP_ENDPOINT + /v1/<signal>. */
export function relayTarget(signal: Signal, env: Record<string, string | undefined>): string | null {
  if (env.CLIENT_TELEMETRY === '0') return null;
  const specific = env[`OTEL_EXPORTER_OTLP_${signal.toUpperCase()}_ENDPOINT`];
  if (specific) return specific;
  const base = env.OTEL_EXPORTER_OTLP_ENDPOINT;
  return base ? `${base.replace(/\/+$/, '')}/v1/${signal}` : null;
}

/** OTEL_EXPORTER_OTLP_HEADERS (`k=v,k2=v2`, URL-encoded values) as a header object. */
export function otlpHeaders(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of (env.OTEL_EXPORTER_OTLP_HEADERS ?? '').split(',')) {
    const i = pair.indexOf('=');
    if (i > 0) out[decodeURIComponent(pair.slice(0, i).trim())] = decodeURIComponent(pair.slice(i + 1).trim());
  }
  return out;
}
