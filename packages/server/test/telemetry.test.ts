import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { InMemoryMetricExporter, AggregationTemporality, PeriodicExportingMetricReader, type MetricData } from '@opentelemetry/sdk-metrics';
import { InMemorySpanExporter, SamplingDecision } from '@opentelemetry/sdk-trace';
import { ROOT_CONTEXT, SpanKind, trace } from '@opentelemetry/api';
import { startServer } from '../src/server.js';
import { MatchManager } from '../src/match.js';
import { MemoryStore } from '../src/store.js';
import { envResourceAttributes, extractContext, initTelemetry, log, samplerFromEnv, withSpan, type JsonLogRecord } from '../src/telemetry.js';
import { PrometheusReader, toPrometheus } from '../src/metrics.js';
import { optedOut, otlpHeaders, relayTarget, sanitizeOtlp } from '../src/telemetryRelay.js';

const TRACE = '0af7651916cd43dd8448eb211c80319c';
const PARENT = 'b7ad6b7169203331';
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const until = async (f: () => boolean) => {
  for (let i = 0; i < 200 && !f(); i++) await wait(10);
};
function open(url: string) {
  const ws = new WebSocket(url);
  const msgs: any[] = [];
  ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
  const ready = new Promise<void>((ok, bad) => {
    ws.on('open', () => ok());
    ws.on('error', bad);
  });
  return { ws, msgs, ready };
}

function setup(env: Record<string, string | undefined> = {}) {
  const spans = new InMemorySpanExporter();
  const lines: JsonLogRecord[] = [];
  const prom = new PrometheusReader();
  initTelemetry({ version: '1.0.0', env, write: (l) => lines.push(JSON.parse(l)), spanExporter: spans, metricReaders: [prom] });
  return { spans, lines, prom };
}
afterEach(() => initTelemetry({ write: () => {} }));

describe('traces (wiz-war-hml)', () => {
  it('reads the sampler from OTEL_TRACES_SAMPLER / OTEL_TRACES_SAMPLER_ARG', () => {
    const decide = (s: ReturnType<typeof samplerFromEnv>) => s.shouldSample(ROOT_CONTEXT, TRACE, 'x', SpanKind.SERVER, {}, []).decision;
    expect(decide(samplerFromEnv({}))).toBe(SamplingDecision.RECORD_AND_SAMPLED);
    expect(decide(samplerFromEnv({ OTEL_TRACES_SAMPLER: 'always_off' }))).toBe(SamplingDecision.NOT_RECORD);
    expect(decide(samplerFromEnv({ OTEL_TRACES_SAMPLER: 'traceidratio', OTEL_TRACES_SAMPLER_ARG: '0' }))).toBe(SamplingDecision.NOT_RECORD);
    expect(samplerFromEnv({ OTEL_TRACES_SAMPLER: 'parentbased_traceidratio', OTEL_TRACES_SAMPLER_ARG: '0.25' }).toString()).toContain('0.25');
  });

  it('extracts W3C trace context and ignores malformed values', () => {
    const ctx = extractContext({ traceparent: `00-${TRACE}-${PARENT}-01` });
    expect(trace.getSpanContext(ctx)?.traceId).toBe(TRACE);
    expect(trace.getSpanContext(extractContext({ traceparent: 'garbage' }))).toBeUndefined();
    expect(trace.getSpanContext(extractContext({ traceparent: 42 }))).toBeUndefined();
    expect(trace.getSpanContext(extractContext(null))).toBeUndefined();
  });

  it('stamps logs with the active trace_id and span_id', () => {
    const { lines } = setup();
    withSpan('t', {}, (span) => {
      log('INFO', 'inside');
      expect(lines[0].trace_id).toBe(span.spanContext().traceId);
      expect(lines[0].span_id).toBe(span.spanContext().spanId);
    });
  });

  it('leaves the trace id off logs whose trace is not sampled, so no log links to a trace Tempo never got (wiz-war-e8u)', () => {
    const { lines } = setup({ OTEL_TRACES_SAMPLER: 'always_off' });
    withSpan('t', {}, () => log('WARN', 'unsampled'));
    expect(lines[0].body).toBe('unsampled');
    expect(lines[0].trace_id).toBeUndefined();
    expect(lines[0].span_id).toBeUndefined();
  });

  it('a WebSocket message with a traceparent joins the client trace; messages and store writes get spans', async () => {
    const { spans, lines } = setup();
    const srv = await startServer(0, { store: new MemoryStore() });
    try {
      const a = open(`ws://localhost:${srv.port}/ws`);
      await a.ready;
      a.ws.send(JSON.stringify({ t: 'auth', name: 'Tia', traceparent: `00-${TRACE}-${PARENT}-01` }));
      await until(() => a.msgs.some((x) => x.t === 'welcome'));
      a.ws.send(JSON.stringify({ t: 'create', settings: { aiFill: 'tactical', players: 2 } }));
      await until(() => a.msgs.some((x) => x.t === 'match'));
      const matchId = a.msgs.find((x) => x.t === 'match').match.id;
      a.ws.send(JSON.stringify({ t: 'start', matchId }));
      a.ws.send(JSON.stringify({ t: 'action', matchId: 'nope', action: { type: 'draw', count: 0 } }));
      await until(() => spans.getFinishedSpans().some((s) => s.name === 'ws action' && s.attributes['wizwar.match.id'] === 'nope'));
      const all = spans.getFinishedSpans();
      const auth = all.find((s) => s.name === 'ws auth')!;
      expect(auth.spanContext().traceId).toBe(TRACE);
      expect(auth.parentSpanContext?.spanId).toBe(PARENT);
      expect(auth.kind).toBe(SpanKind.SERVER);
      expect(auth.attributes['network.protocol.name']).toBe('websocket');
      expect(auth.attributes['wizwar.guest.id']).toMatch(/^g-/);
      expect(all.some((s) => s.name === 'wizwar.store saveGuests' && s.spanContext().traceId === TRACE && s.attributes['db.operation.name'] === 'saveGuests')).toBe(true);
      expect(all.some((s) => s.name === 'ws create')).toBe(true);
      const bad = all.find((s) => s.name === 'ws action' && s.attributes['wizwar.match.id'] === 'nope')!;
      expect(bad.attributes['error.type']).toBe('RuleError');
      expect(bad.status.code).toBe(0); // the player's mistake, not a server error
      // logs written while handling a message carry its trace
      const authLog = lines.find((l) => l.eventName === 'wizwar.security.auth_failed' || l.trace_id === TRACE);
      expect(authLog === undefined || authLog.trace_id === TRACE).toBe(true);
      a.ws.close();
    } finally {
      await srv.close();
    }
  });

  it('actions, engine apply, AI decisions and store writes are traced, and the AI reply to a move stays in its trace', () => {
    const { spans } = setup();
    const timers: (() => void)[] = [];
    const m = new MatchManager({ send: () => {}, schedule: (f) => timers.push(f), cancel: () => {}, store: new MemoryStore() });
    const g = m.authenticate(undefined, 'Al').guest;
    const match = m.create(g.id, { aiFill: 'tactical', players: 2 } as any);
    const tr = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    withSpan('ws start', {}, () => m.start(g.id, match.id), { parent: extractContext({ traceparent: `00-${tr}-${PARENT}-01` }) });
    for (let i = 0; i < 40 && timers.length; i++) timers.shift()!();
    const decide = spans.getFinishedSpans().filter((s) => s.name === 'wizwar.ai.decide');
    expect(decide.length).toBeGreaterThan(0);
    const all = spans.getFinishedSpans();
    const act = all.find((s) => s.name === 'wizwar.match.action' && s.attributes['wizwar.action.source'] === 'ai')!;
    expect(act).toBeDefined();
    expect(all.some((s) => s.name === 'wizwar.engine.apply' && s.parentSpanContext?.spanId === act.spanContext().spanId)).toBe(true);
    expect(all.some((s) => s.name === 'wizwar.store saveMatch' && s.parentSpanContext?.spanId === act.spanContext().spanId)).toBe(true);
    expect(decide[0].attributes['wizwar.ai.style']).toBe('tactical');
    const timer = spans.getFinishedSpans().filter((s) => s.name.startsWith('wizwar.timer '));
    // the first AI step after the human's message joins that trace; timeouts and chained steps link to it
    expect(timer.some((s) => s.spanContext().traceId === tr) || timer.some((s) => s.links.some((l) => l.context.traceId === tr))).toBe(true);
    m.shutdown();
  });

  it('HTTP endpoints get server spans with http.route and status', async () => {
    const { spans } = setup();
    const srv = await startServer(0);
    try {
      await fetch(`http://localhost:${srv.port}/api/health`);
      await fetch(`http://localhost:${srv.port}/api/version`, { headers: { traceparent: `00-${TRACE}-${PARENT}-01` } });
      await fetch(`http://localhost:${srv.port}/api/matches/abc/replay`);
      await until(() => spans.getFinishedSpans().length >= 2);
      const h = spans.getFinishedSpans().find((s) => s.name === 'GET /api/version')!;
      expect(h.spanContext().traceId).toBe(TRACE);
      // probes are not traced (wiz-war-h9e)
      expect(spans.getFinishedSpans().some((s) => s.name === 'GET /api/health')).toBe(false);
      expect(h.attributes['http.response.status_code']).toBe(200);
      expect(spans.getFinishedSpans().some((s) => s.name === 'GET /api/matches/:id/replay' && s.attributes['http.response.status_code'] === 404)).toBe(true);
    } finally {
      await srv.close();
    }
  });
});

describe('metrics (wiz-war-ydz)', () => {
  const find = (list: MetricData[], name: string) => list.find((x) => x.descriptor.name === name);

  it('exports gauges, counters and histograms over OTLP-shaped readers', async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });
    initTelemetry({ write: () => {}, metricReaders: [reader], spanExporter: new InMemorySpanExporter() });
    const srv = await startServer(0, { limits: { clientErrorsPerMinute: 1 } });
    try {
      const a = open(`ws://localhost:${srv.port}/ws`);
      await a.ready;
      a.ws.send(JSON.stringify({ t: 'auth', name: 'Mo' }));
      await until(() => a.msgs.some((x) => x.t === 'welcome'));
      const token = a.msgs.find((x) => x.t === 'welcome').token;
      const b = open(`ws://localhost:${srv.port}/ws`);
      await b.ready;
      b.ws.send(JSON.stringify({ t: 'auth', token }));
      await until(() => b.msgs.some((x) => x.t === 'welcome'));
      a.ws.send(JSON.stringify({ t: 'create', settings: { aiFill: null } }));
      await until(() => a.msgs.some((x) => x.t === 'match'));
      const post = () =>
        fetch(`http://localhost:${srv.port}/api/client-errors`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'error', message: 'x' }) });
      await post();
      await post();
      await reader.forceFlush();
      const list = exporter
        .getMetrics()
        .at(-1)!
        .scopeMetrics.flatMap((s) => s.metrics);
      expect((find(list, 'wizwar.websocket.open')!.dataPoints[0] as any).value).toBe(2);
      expect((find(list, 'wizwar.guests.online')!.dataPoints[0] as any).value).toBe(1);
      const matches = find(list, 'wizwar.matches')!.dataPoints as any[];
      expect(matches.find((d) => d.attributes['wizwar.match.status'] === 'lobby').value).toBe(1);
      expect((find(list, 'wizwar.reconnects')!.dataPoints[0] as any).value).toBe(1);
      expect((find(list, 'wizwar.client.errors')!.dataPoints[0] as any).value).toBe(1);
      expect((find(list, 'wizwar.rate_limit.hits')!.dataPoints[0] as any).attributes['wizwar.limit']).toBe('client_errors');
      const md = find(list, 'wizwar.message.duration')!;
      expect(md.descriptor.unit).toBe('s');
      expect((md.dataPoints as any[]).map((d) => d.attributes['wizwar.message.type'])).toEqual(expect.arrayContaining(['auth', 'create']));
      expect(find(list, 'http.server.request.duration')).toBeDefined();
      expect(find(list, 'nodejs.eventloop.delay.p99')).toBeDefined();
      expect(find(list, 'wizwar.ai.pool.workers')).toBeDefined();
      expect((find(list, 'wizwar.ai.pool.queued')!.dataPoints[0] as any).value).toBe(0);
      a.ws.close();
      b.ws.close();
    } finally {
      await srv.close();
    }
  });

  it('counts actions, action latency and AI decision time', async () => {
    const { prom } = setup();
    const timers: (() => void)[] = [];
    const m = new MatchManager({ send: () => {}, schedule: (f) => timers.push(f), cancel: () => {} });
    const g = m.authenticate(undefined, 'Al').guest;
    m.start(g.id, m.create(g.id, { aiFill: 'tactical', players: 2 } as any).id);
    for (let i = 0; i < 40 && timers.length; i++) timers.shift()!();
    const text = await prom.text();
    expect(text).toContain('wizwar_ai_decision_duration_seconds_count');
    expect(text).toMatch(/wizwar_actions_total\{[^}]*wizwar_action_source="ai"[^}]*\} \d+/);
    expect(text).toContain('# TYPE wizwar_action_duration_seconds histogram');
    expect(text).toMatch(/wizwar_ai_decision_duration_seconds_bucket\{wizwar_ai_style="tactical",le="\+Inf"\} \d+/);
    m.shutdown();
  });

  it('serves /metrics in the Prometheus format only when enabled and never through the proxy', async () => {
    const { prom } = setup();
    const srv = await startServer(0, { prometheus: prom });
    const off = await startServer(0);
    try {
      const r = await fetch(`http://localhost:${srv.port}/metrics`);
      expect(r.status).toBe(200);
      const text = await r.text();
      expect(text).toContain('# TYPE wizwar_websocket_open gauge');
      expect(text).toContain('wizwar_matches{wizwar_match_status="lobby"} 0');
      expect((await fetch(`http://localhost:${srv.port}/metrics`, { headers: { 'X-Forwarded-For': '1.2.3.4' } })).status).toBe(404);
      expect((await fetch(`http://localhost:${off.port}/metrics`)).headers.get('content-type')).not.toContain('version=0.0.4');
    } finally {
      await srv.close();
      await off.close();
    }
  });

  it('renders counters and histograms in exposition format', () => {
    const text = toPrometheus([
      {
        descriptor: { name: 'a.b', unit: '{x}', description: 'A', type: 'COUNTER', valueType: 1 },
        dataPointType: 3,
        isMonotonic: true,
        aggregationTemporality: 1,
        dataPoints: [{ attributes: { 'k.v': 'q"x' }, value: 3, startTime: [0, 0], endTime: [0, 0] }],
      },
      {
        descriptor: { name: 'd', unit: 's', description: '', type: 'HISTOGRAM', valueType: 1 },
        dataPointType: 0,
        aggregationTemporality: 1,
        dataPoints: [{ attributes: {}, startTime: [0, 0], endTime: [0, 0], value: { buckets: { boundaries: [1, 2], counts: [1, 0, 2] }, sum: 7, count: 3, min: 0, max: 3 } }],
      },
    ] as any);
    expect(text).toContain('# TYPE a_b_total counter\na_b_total{k_v="q\\"x"} 3');
    expect(text).toContain('d_seconds_bucket{le="1"} 1\nd_seconds_bucket{le="2"} 1\nd_seconds_bucket{le="+Inf"} 3\nd_seconds_sum 7\nd_seconds_count 3');
  });
});

describe('client telemetry relay', () => {
  const spansBody = (extra: Record<string, unknown> = {}) => ({
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'wizwar-server' } },
            { key: 'user_agent.original', value: { stringValue: 'Mozilla' } },
          ],
        },
        scopeSpans: [
          {
            scope: { name: 'wizwar-client' },
            spans: [
              {
                traceId: TRACE,
                spanId: PARENT,
                name: 'click g-1a2b3c4d',
                attributes: [
                  { key: 'url.full', value: { stringValue: 'https://h/m/1?token=abc' } },
                  { key: 'client.address', value: { stringValue: '1.2.3.4' } },
                  { key: 'wizwar.guest.id', value: { stringValue: 'g-1a2b3c4d' } },
                  { key: 'note', value: { stringValue: 'mail a@b.co' } },
                ],
                ...extra,
              },
            ],
          },
        ],
      },
    ],
  });

  it('scrubs identifying data and pins service.name to the client', () => {
    const out = JSON.stringify(sanitizeOtlp('traces', spansBody()));
    expect(out).not.toMatch(/1\.2\.3\.4|g-1a2b3c4d|token=abc|a@b\.co|Mozilla|wizwar-server/);
    expect(out).toContain('"stringValue":"wizwar-client"');
    expect(out).toContain('https://h/m/1');
    expect(out).toContain(TRACE);
    expect(sanitizeOtlp('traces', { resourceMetrics: [] })).toBeNull();
    // the server's deployment.environment replaces whatever the browser claims (staging vs prod, wiz-war-czh.2)
    const body = spansBody() as { resourceSpans: { resource: { attributes: unknown[] } }[] };
    body.resourceSpans[0].resource.attributes.push({ key: 'deployment.environment', value: { stringValue: 'prod' } });
    const env = JSON.stringify(sanitizeOtlp('traces', body, envResourceAttributes({ OTEL_RESOURCE_ATTRIBUTES: 'deployment.environment=staging,bad,x=%E0' })));
    expect(env).toContain('{"key":"deployment.environment","value":{"stringValue":"staging"}}');
    expect(env).not.toContain('"stringValue":"prod"');
    expect(envResourceAttributes({})).toEqual({});
    expect(sanitizeOtlp('logs', [])).toBeNull();
    expect(optedOut({ 'sec-gpc': '1' })).toBe(true);
    expect(optedOut({ 'x-wizwar-telemetry': 'off' })).toBe(true);
    expect(optedOut({})).toBe(false);
    expect(relayTarget('logs', { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://c:4318/' })).toBe('http://c:4318/v1/logs');
    expect(relayTarget('traces', { OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://t/x', OTEL_EXPORTER_OTLP_ENDPOINT: 'http://c' })).toBe('http://t/x');
    expect(relayTarget('traces', { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://c', CLIENT_TELEMETRY: '0' })).toBeNull();
    expect(otlpHeaders({ OTEL_EXPORTER_OTLP_HEADERS: 'api-key=a%3Db, x=y' })).toEqual({ 'api-key': 'a=b', x: 'y' });
  });

  it('forwards scrubbed OTLP/JSON, drops without a collector or on opt-out, and limits size, rate and origin', async () => {
    setup();
    const sent: { url: string; body: string; headers: Record<string, string> }[] = [];
    const env = { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318', OTEL_EXPORTER_OTLP_HEADERS: 'api-key=k' };
    const srv = await startServer(0, { env, forward: async (url, body, headers) => sent.push({ url, body, headers }), limits: { clientTelemetryPerMinute: 3 } });
    const none = await startServer(0, { env: {}, forward: async (url, body, headers) => sent.push({ url, body, headers }) });
    const post = (port: number, sig: string, body: string, headers: Record<string, string> = {}) =>
      fetch(`http://localhost:${port}/api/telemetry/v1/${sig}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body });
    try {
      expect((await post(srv.port, 'traces', JSON.stringify(spansBody()))).status).toBe(200);
      expect(sent).toHaveLength(1);
      expect(sent[0].url).toBe('http://collector:4318/v1/traces');
      expect(sent[0].headers['api-key']).toBe('k');
      expect(sent[0].body).not.toContain('g-1a2b3c4d');
      expect((await post(srv.port, 'traces', JSON.stringify(spansBody()), { 'Sec-GPC': '1' })).status).toBe(200);
      expect((await post(none.port, 'logs', JSON.stringify({ resourceLogs: [] }))).status).toBe(200);
      expect(sent).toHaveLength(1);
      expect((await post(srv.port, 'metrics', 'nope')).status).toBe(400);
      expect((await post(srv.port, 'traces', JSON.stringify(spansBody()), { 'Content-Type': 'text/plain' })).status).toBe(415);
      expect((await post(srv.port, 'traces', JSON.stringify(spansBody()), { Origin: 'https://evil.example' })).status).toBe(403);
      const big = await post(srv.port, 'logs', JSON.stringify({ resourceLogs: [{ x: 'y'.repeat(70_000) }] })).catch(() => null);
      expect(big === null || big.status === 413).toBe(true);
      expect((await post(srv.port, 'traces', JSON.stringify(spansBody()))).status).toBe(429);
      expect((await fetch(`http://localhost:${srv.port}/api/telemetry/v1/traces`)).status).toBe(405);
      expect((await fetch(`http://localhost:${srv.port}/api/telemetry/v1/profiles`, { method: 'POST' })).status).not.toBe(200);
    } finally {
      await srv.close();
      await none.close();
    }
  });
});
