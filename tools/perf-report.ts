// npm run perf:report [-- --days 7] [--json]: the weekly real-user performance report (wiz-war-3ot, docs/perf/).
// Reads the observability Prometheus, Tempo and Loki, either directly (port-forward, the defaults below) or through
// the Grafana API (GRAFANA_URL and GRAFANA_TOKEN, a viewer service-account token: the data sources' proxy).
//   kubectl -n observability port-forward svc/prometheus 9090 & kubectl -n observability port-forward svc/tempo 3200 &
//   kubectl -n observability port-forward svc/loki 3100 &
// Only aggregates and trace ids are printed: the telemetry holds no player names or ids.

export interface Sources {
  prom: string;
  tempo: string;
  loki: string;
  headers: Record<string, string>;
}

export function sources(env: NodeJS.ProcessEnv = process.env): Sources {
  const g = env.GRAFANA_URL?.replace(/\/$/, '');
  if (g) {
    const p = (uid: string | undefined, d: string) => `${g}/api/datasources/proxy/uid/${uid || d}`;
    return {
      prom: p(env.GRAFANA_PROMETHEUS_UID, 'prometheus'),
      tempo: p(env.GRAFANA_TEMPO_UID, 'tempo'),
      loki: p(env.GRAFANA_LOGS_UID, 'loki'),
      headers: env.GRAFANA_TOKEN ? { Authorization: `Bearer ${env.GRAFANA_TOKEN}` } : {},
    };
  }
  return { prom: env.PROMETHEUS_URL ?? 'http://localhost:9090', tempo: env.TEMPO_URL ?? 'http://localhost:3200', loki: env.LOKI_URL ?? 'http://localhost:3100', headers: {} };
}

const q = (p: number, metric: string, by: string, range: string) => `histogram_quantile(${p}, sum by (le${by ? ', ' + by : ''}) (rate(${metric}_bucket[${range}])))`;
const share = (metric: string, le: string, by: string, range: string) => `1 - sum by (${by}) (rate(${metric}_bucket{le="${le}"}[${range}])) / sum by (${by}) (rate(${metric}_count[${range}]))`;

/** The report's Prometheus queries: [section, label, PromQL, unit]. */
export function promQueries(days: number): [string, string, string, 's' | '%' | 'n'][] {
  const r = `${days}d`;
  const ft = 'wizwar_client_frame_duration_seconds';
  const ctx = 'wizwar_quality_tier, wizwar_device_class, wizwar_phase';
  return [
    ['Frames', 'frame time p95 by tier / device / phase', q(0.95, ft, ctx, r), 's'],
    ['Frames', 'long frames (> 50 ms) share by tier / device / phase', share(ft, '0.05', ctx, r), '%'],
    ['Frames', 'frame time p95 by browser', q(0.95, ft, 'wizwar_browser', r), 's'],
    ['Page', 'LCP p75 by version', q(0.75, 'wizwar_client_lcp_seconds', 'service_version', r), 's'],
    ['Page', 'INP p75 by version', q(0.75, 'wizwar_client_inp_seconds', 'service_version', r), 's'],
    ['Page', 'load p75 by version', q(0.75, 'wizwar_client_load_duration_seconds', 'service_version', r), 's'],
    ['Page', 'essential models p95 by device', q(0.95, 'wizwar_client_models_duration_seconds', 'wizwar_device_class', r), 's'],
    ['Actions', 'click to board p95 by action', q(0.95, 'wizwar_client_action_duration_seconds', 'wizwar_action_type', r), 's'],
    ['Actions', 'reply p95 by device', q(0.95, 'wizwar_client_action_reply_seconds', 'wizwar_device_class', r), 's'],
    ['Actions', 'render p95 by device', q(0.95, 'wizwar_client_action_render_seconds', 'wizwar_device_class', r), 's'],
    ['Server', 'AI decision p95 by style', q(0.95, 'wizwar_ai_decision_duration_seconds', 'wizwar_ai_style', r), 's'],
    ['Server', 'action p99', q(0.99, 'wizwar_action_duration_seconds', '', r), 's'],
    ['Server', 'message p99 by type', q(0.99, 'wizwar_message_duration_seconds', 'wizwar_message_type', r), 's'],
    ['Server', 'message size p95 by type (bytes, before deflate)', q(0.95, 'wizwar_message_sent_size_bytes', 'wizwar_message_type', r), 'n'],
    ['Problems', 'client error reports', `sum(increase(wizwar_client_errors_total[${r}]))`, 'n'],
    ['Problems', 'reconnects by outcome', `sum by (wizwar_outcome) (increase(wizwar_client_reconnects_total[${r}]))`, 'n'],
    ['Problems', 'WebGL contexts lost', `sum(increase(wizwar_client_webgl_context_lost_total[${r}]))`, 'n'],
    ['Problems', 'quality downgrades by reason', `sum by (wizwar_reason) (increase(wizwar_client_quality_downgrades_total[${r}]))`, 'n'],
    ['Problems', 'problem reports by category', `sum by (wizwar_report_category) (increase(wizwar_problem_reports_total[${r}]))`, 'n'],
  ];
}

/** Tempo searches (TraceQL): the slowest client fetches and server spans. */
export const TRACE_QUERIES: [string, string][] = [
  ['slowest client fetches', '{ resource.service.name = "wizwar-client" && name = "GET" } | select(span.url.full)'],
  ['slowest server spans', '{ resource.service.name = "wizwar-server" && duration > 50ms }'],
];
/** Loki: warn and error records by event, client and server. */
export const LOG_QUERY = (days: number) => `sum by (service_name, event_name) (count_over_time({service_name=~"wizwar.*"} | severity_text=~"WARN|ERROR|FATAL" [${days}d]))`;

type Row = { labels: Record<string, string>; value: number };
export interface Report {
  days: number;
  prom: { section: string; label: string; unit: string; rows: Row[]; error?: string }[];
  traces: { label: string; rows: { traceId: string; name: string; service: string; ms: number }[]; error?: string }[];
  logs: { rows: Row[]; error?: string };
}

const fmt = (v: number, unit: string) => (!Number.isFinite(v) ? '-' : unit === 's' ? `${Math.round(v * 1000)} ms` : unit === '%' ? `${(v * 100).toFixed(1)}%` : String(Math.round(v)));
const name = (l: Record<string, string>) =>
  Object.values(l)
    .filter((x) => x !== '')
    .join(' / ') || 'all';

export function formatReport(r: Report): string {
  const out = [`# Real-user performance, last ${r.days} days`, ''];
  let section = '';
  for (const p of r.prom) {
    if (p.section !== section) out.push(...(section ? [''] : []), `## ${(section = p.section)}`, '');
    out.push(`${p.label}:${p.error ? ` (unavailable: ${p.error})` : p.rows.length ? '' : ' no data'}`);
    for (const row of [...p.rows].sort((a, b) => (Number.isFinite(b.value) ? b.value : -1) - (Number.isFinite(a.value) ? a.value : -1)).slice(0, 12))
      out.push(`  ${name(row.labels).padEnd(44)} ${fmt(row.value, p.unit)}`);
  }
  out.push('', '## Traces', '');
  for (const t of r.traces) {
    out.push(`${t.label}:${t.error ? ` (unavailable: ${t.error})` : t.rows.length ? '' : ' none'}`);
    for (const x of t.rows) out.push(`  ${String(x.ms).padStart(6)} ms  ${x.name.slice(0, 50).padEnd(50)} ${x.traceId}`);
  }
  out.push('', '## Warnings and errors (logs)', '');
  if (r.logs.error) out.push(`(unavailable: ${r.logs.error})`);
  for (const row of [...r.logs.rows].sort((a, b) => b.value - a.value).slice(0, 20)) out.push(`  ${String(Math.round(row.value)).padStart(6)}  ${name(row.labels)}`);
  return out.join('\n') + '\n';
}

async function get(url: string, headers: Record<string, string>) {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const vec = (body: { data?: { result?: { metric: Record<string, string>; value: [number, string] }[] } }): Row[] =>
  (body.data?.result ?? []).map((x) => ({ labels: x.metric, value: Number(x.value[1]) })).filter((x) => !Number.isNaN(x.value));

export async function collect(days: number, src = sources(), now = Date.now()): Promise<Report> {
  const err = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 120);
  const prom = await Promise.all(
    promQueries(days).map(async ([section, label, expr, unit]) => {
      try {
        return { section, label, unit, rows: vec(await get(`${src.prom}/api/v1/query?query=${encodeURIComponent(expr)}`, src.headers)) };
      } catch (e) {
        return { section, label, unit, rows: [], error: err(e) };
      }
    }),
  );
  const start = Math.floor(now / 1000) - Math.min(days, 3) * 86400; // Tempo keeps 72 h
  const traces = await Promise.all(
    TRACE_QUERIES.map(async ([label, traceql]) => {
      try {
        const body = (await get(`${src.tempo}/api/search?q=${encodeURIComponent(traceql)}&start=${start}&end=${Math.floor(now / 1000)}&limit=200`, src.headers)) as {
          traces?: {
            traceID: string;
            rootTraceName?: string;
            rootServiceName?: string;
            durationMs?: number;
            spanSet?: { spans?: { attributes?: { key: string; value: { stringValue?: string } }[] }[] };
          }[];
        };
        const url = (t: NonNullable<typeof body.traces>[number]) =>
          t.spanSet?.spans?.[0]?.attributes
            ?.find((a) => a.key === 'url.full')
            ?.value.stringValue?.replace(/^https?:\/\/[^/]+/, '')
            .replace(/[?#].*$/, '');
        const rows = (body.traces ?? [])
          .map((t) => ({ traceId: t.traceID, name: url(t) ?? t.rootTraceName ?? '', service: t.rootServiceName ?? '', ms: t.durationMs ?? 0 }))
          .sort((a, b) => b.ms - a.ms)
          .slice(0, 10);
        return { label, rows };
      } catch (e) {
        return { label, rows: [], error: err(e) };
      }
    }),
  );
  let logs: Report['logs'];
  try {
    logs = { rows: vec(await get(`${src.loki}/loki/api/v1/query?query=${encodeURIComponent(LOG_QUERY(days))}&time=${now * 1e6}`, src.headers)) };
  } catch (e) {
    logs = { rows: [], error: err(e) };
  }
  return { days, prom, traces, logs };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--days');
  const days = at >= 0 ? Math.max(1, Number(args[at + 1]) || 7) : 7;
  const report = await collect(days);
  process.stdout.write(args.includes('--json') ? JSON.stringify(report, null, 2) + '\n' : formatReport(report));
}
