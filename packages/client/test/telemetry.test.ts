import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  analyticsDeviceId,
  analyticsEnabled,
  ANALYTICS_ID_KEY,
  attach,
  deviceContext,
  count,
  endTimed,
  histogram,
  optedOut,
  resetTelemetry,
  span,
  traceSend,
  uxEvent,
  warn,
  watchSettings,
  wsEvent,
} from '../src/telemetry';
import { settings } from '../src/settings';
import { webglContextLost, webglContextRestored } from '../src/FrameStats';
import {
  cappedEvents,
  cappedLog,
  MAX_UX_EVENTS,
  MAX_UX_REPEATS,
  scrub,
  ConnectionTelemetry,
  DEFAULT_SAMPLE_RATIO,
  Interactions,
  RECONNECT_WARN_AFTER,
  MAX_LOGS,
  MAX_REPEATS,
  REPLY_TIMEOUT_MS,
  telemetryConfig,
  hiddenPeriods,
  inpAttributes,
  metricContext,
  phaseOf,
  type Attrs,
  type ImplSpan,
  type TelemetryImpl,
} from '../src/telemetryCore';
import { createTelemetry, INSTRUMENTS } from '../src/telemetrySdk';

// wiz-war-hml / wiz-war-ydz: the browser half of OpenTelemetry (docs/architecture/observability.md)

const TRACEPARENT = /^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$/;

interface FakeSpan extends ImplSpan {
  name: string;
  attrs: Attrs;
  start: number;
  events: { name: string; attrs?: Attrs; time?: number }[];
  endTime?: number;
  error?: string;
}
function fakeImpl() {
  const spans: FakeSpan[] = [];
  const records: [string, string, number, Attrs][] = [];
  const logs: { severity: string; event: string; body: string; attrs: Attrs; span: ImplSpan | null }[] = [];
  const mk = (name: string, attrs: Attrs, start: number): FakeSpan => {
    const s: FakeSpan = {
      name,
      attrs: { ...attrs },
      start,
      events: [],
      event: (n, a, time) => void s.events.push({ name: n, attrs: a, time }),
      set: (a) => Object.assign(s.attrs, a),
      fail: (t) => void (s.error = t),
      end: (time) => void (s.endTime = time),
      context: () => ({ traceparent: `00-${'1'.repeat(32)}-${String(spans.indexOf(s)).padStart(16, '0')}-01` }),
    };
    spans.push(s);
    return s;
  };
  const ix = new Interactions({ span: mk, histogram: (n, v, a) => void records.push(['histogram', n, v, a]), paint: (f) => f() });
  const record: TelemetryImpl['record'] = (k, n, v, a) => void records.push([k, n, v, a]);
  const log: TelemetryImpl['log'] = (severity, event, body, attrs, sp) => void logs.push({ severity, event, body, attrs, span: sp });
  const conn = new ConnectionTelemetry({ span: mk, record, log, interactions: ix, version: '1.0.0' });
  const impl: TelemetryImpl = { span: mk, record, log, send: (m) => ix.send(m), ws: (k, d, t) => conn.on(k, d, t) };
  return { impl, spans, records, logs };
}

describe('opt-out', () => {
  it('honours Global Privacy Control, Do Not Track and the localStorage flag', () => {
    expect(optedOut({ globalPrivacyControl: true }, () => null)).toBe(true);
    expect(optedOut({ doNotTrack: '1' }, () => null)).toBe(true);
    expect(optedOut({}, () => 'off')).toBe(true);
    expect(optedOut({ doNotTrack: '0', globalPrivacyControl: false }, () => null)).toBe(false);
    expect(
      optedOut({}, () => {
        throw new Error('storage blocked');
      }),
    ).toBe(false);
  });
});

describe('configuration', () => {
  it('sampling: localStorage, then the build setting, then the default; clamped to 0..1', () => {
    expect(telemetryConfig({ stored: '0.5', build: '0.1', search: '' }).sampleRatio).toBe(0.5);
    expect(telemetryConfig({ stored: null, build: '0.1', search: '' }).sampleRatio).toBe(0.1);
    expect(telemetryConfig({ stored: null, build: undefined, search: '' }).sampleRatio).toBe(DEFAULT_SAMPLE_RATIO);
    expect(telemetryConfig({ stored: '7', search: '' }).sampleRatio).toBe(1);
    expect(telemetryConfig({ stored: 'nope', build: undefined, search: '' }).sampleRatio).toBe(DEFAULT_SAMPLE_RATIO);
  });
  it('?debug exports debug logs', () => {
    expect(telemetryConfig({ search: '?debug', stored: null }).debugExport).toBe(true);
    expect(telemetryConfig({ search: '?view=3d', stored: null }).debugExport).toBe(false);
  });
});

describe('the facade (before and after the SDK loads)', () => {
  const g = globalThis as { window?: unknown };
  beforeEach(() => {
    g.window = {};
    resetTelemetry();
  });
  afterEach(() => {
    delete g.window;
    resetTelemetry();
  });

  it('is a no-op without a window (or opted out)', () => {
    delete g.window;
    resetTelemetry();
    const f = fakeImpl();
    const s = span('x');
    s.end();
    histogram('h', 1);
    attach(f.impl);
    expect(f.spans).toHaveLength(0);
    expect(f.records).toHaveLength(0);
  });

  it('queues spans, measurements and logs and replays them with their original times', () => {
    const s = span('wizwar.connect', { a: 1 }, 'client');
    s.event('open');
    warn('wizwar.client.test', 'during connect', { k: 'v' });
    s.end();
    histogram('wizwar.client.load.duration', 1.5);
    count('wizwar.client.reconnects', 1, { 'wizwar.outcome': 'success' });
    expect(s.context()).toBeNull();
    const f = fakeImpl();
    attach(f.impl);
    expect(f.spans).toHaveLength(1);
    const [real] = f.spans;
    expect(real.name).toBe('wizwar.connect');
    expect(real.start).toBe(s.start);
    expect(real.events.map((e) => e.name)).toEqual(['open']);
    expect(real.endTime).toBeGreaterThanOrEqual(s.start);
    expect(f.records.map((r) => r[1])).toEqual(['wizwar.client.load.duration', 'wizwar.client.reconnects']);
    // the log was written while the span was open, so it carries the span
    expect(f.logs[0].event).toBe('wizwar.client.test');
    expect(f.logs[0].span).toBe(real);
  });

  it('a lost WebGL context is counted and logged with the device class and what the GPU held (wiz-war-c16)', () => {
    const f = fakeImpl();
    attach(f.impl);
    webglContextLost({ tier: 'low', dpr: 1, buffer: '424x480', textures: 97, geometries: 163, uptime: 240 });
    webglContextRestored();
    const lost = f.records.find((r) => r[1] === 'wizwar.client.webgl.context_lost');
    expect(lost?.[3]).toHaveProperty('wizwar.device.class');
    const log = f.logs.find((l) => l.event === 'wizwar.client.webgl.fallback');
    expect(log?.attrs).toMatchObject({ 'wizwar.reason': 'context_lost', 'wizwar.quality.tier': 'low', 'wizwar.gpu.textures': 97, 'wizwar.uptime_s': 240 });
    expect(log?.attrs).toHaveProperty('wizwar.device.class');
    expect(f.records.some((r) => r[1] === 'wizwar.client.webgl.context_restored')).toBe(true);
  });

  it('after loading: spans are live and messages carry their trace context', () => {
    const f = fakeImpl();
    attach(f.impl);
    const s = span('live');
    expect(s.context()?.traceparent).toMatch(TRACEPARENT);
    const out = traceSend({ t: 'action', matchId: 'm', action: { type: 'draw' } });
    expect(out.traceparent).toMatch(TRACEPARENT);
    wsEvent('message', { t: 'state' });
    expect(f.spans[1].name).toBe('wizwar.ui action draw');
    expect(f.spans[1].endTime).toBeDefined();
  });

  it('before loading, messages go out unchanged', () => {
    const msg = { t: 'action', action: { type: 'draw' } };
    expect(traceSend(msg)).toBe(msg);
  });
});

describe('interaction spans: click → send → reply → board updated', () => {
  let t = 0;
  const setup = () => {
    const f = fakeImpl();
    let painted: (() => void) | null = null;
    const ix = new Interactions({
      span: f.impl.span,
      histogram: (n, v, a) => void f.records.push(['histogram', n, v, a]),
      now: () => t,
      paint: (fn) => void (painted = fn),
    });
    return { f, ix, paint: () => painted?.() };
  };
  beforeEach(() => void (t = 1000));

  it('an action ends after the state arrives and the board paints, recording the latency', () => {
    const { f, ix, paint } = setup();
    const msg = ix.send({ t: 'action', matchId: 'm', action: { type: 'move' } });
    expect(msg).toMatchObject({ t: 'action', matchId: 'm', traceparent: expect.stringMatching(TRACEPARENT) });
    t = 1200;
    ix.received('lobby');
    ix.received('state');
    expect(f.spans[0].endTime).toBeUndefined();
    t = 1250;
    paint();
    const s = f.spans[0];
    expect(s.events.map((e) => e.name)).toEqual(['sent', 'reply', 'board.updated']);
    expect(s.endTime).toBe(1250);
    expect(s.attrs['wizwar.outcome']).toBe('ok');
    const a = { 'wizwar.action.type': 'move', 'wizwar.outcome': 'ok' };
    // the total, then its two halves: the round trip and this browser's render
    expect(f.records).toEqual([
      ['histogram', 'wizwar.client.action.duration', 0.25, a],
      ['histogram', 'wizwar.client.action.reply', 0.2, a],
      ['histogram', 'wizwar.client.action.render', 0.05, a],
    ]);
  });

  it('an error reply fails the span; messages without a reply end at once; auth is left alone', () => {
    const { f, ix } = setup();
    ix.send({ t: 'create', settings: {} });
    ix.received('error', 'bad g-1234abcd');
    expect(f.spans[0].error).toBe('server_error');
    ix.send({ t: 'rename', name: 'x' });
    expect(f.spans[1].endTime).toBe(t);
    const auth = { t: 'auth', token: 'secret' };
    expect(ix.send(auth)).toBe(auth);
    expect(f.spans).toHaveLength(2);
    expect(ix.open).toBe(0);
  });

  it('unanswered spans time out', () => {
    const { f, ix } = setup();
    ix.send({ t: 'action', action: { type: 'draw' } });
    t += REPLY_TIMEOUT_MS + 1;
    ix.received('lobby');
    expect(f.spans[0].error).toBe('timeout');
    expect(f.records[0][3]).toMatchObject({ 'wizwar.outcome': 'timeout' });
  });
});

describe('connect and reconnect', () => {
  it('a connect span runs from the socket to the welcome; reconnects are counted by outcome', () => {
    const f = fakeImpl();
    const ws = (k: 'connect' | 'open' | 'close' | 'message', time: number, d = {}) => f.impl.ws(k, d, time);
    ws('connect', 0);
    expect(ws('open', 10)?.traceparent).toMatch(TRACEPARENT);
    ws('message', 50, { t: 'welcome', serverVersion: '1.0.0', clientVersion: '1.0.0' });
    expect(f.spans[0]).toMatchObject({ name: 'wizwar.connect', endTime: 50 });
    expect(f.records).toEqual([['histogram', 'wizwar.client.connect.duration', 0.04, { 'wizwar.reconnect': false }]]);
    expect(f.logs).toEqual([]);
    // the server goes away; three failed attempts, then a warning; then it is back
    ws('close', 100);
    for (let i = 0; i < RECONNECT_WARN_AFTER; i++) {
      ws('connect', 200 + i);
      ws('close', 300 + i);
    }
    expect(f.spans[1].name).toBe('wizwar.reconnect');
    expect(f.spans[1].error).toBe('connect_failed');
    expect(f.logs.map((l) => l.event)).toEqual(['wizwar.client.reconnect.failed']);
    ws('connect', 400);
    ws('open', 410);
    ws('message', 420, { t: 'welcome', serverVersion: '1.0.1', clientVersion: '1.0.1' });
    const outcomes = f.records.filter((r) => r[1] === 'wizwar.client.reconnects').map((r) => r[3]['wizwar.outcome']);
    expect(outcomes).toEqual(['failure', 'failure', 'failure', 'success']);
    expect(f.logs.map((l) => l.event)).toContain('wizwar.client.version_mismatch');
  });
  it('unknown server messages are logged', () => {
    const f = fakeImpl();
    f.impl.ws('message', { t: 'mystery' }, 0);
    expect(f.logs[0]).toMatchObject({ event: 'wizwar.client.message.unknown', attrs: { 'wizwar.message.type': 'mystery' } });
  });
});

describe('client logs', () => {
  it('are scrubbed, capped per page and per message, and debug stays local', () => {
    const out: { body: string; attrs: Attrs }[] = [];
    const log = cappedLog((_s, _e, body, attrs) => void out.push({ body, attrs }), { sampleRatio: 1, debugExport: false });
    log('WARN', 'e', 'player me@example.com in g-1234abcd at http://x/y?token=1', { url: 'http://x/y?q=1' }, null, 0);
    expect(out[0].body).toBe('player <email> in <guest> at http://x/y');
    expect(out[0].attrs.url).toBe('http://x/y');
    log('DEBUG', 'e', 'debug', {}, null, 0);
    expect(out).toHaveLength(1);
    for (let i = 0; i < 10; i++) log('WARN', 'same', 'again', {}, null, 0);
    expect(out.filter((o) => o.body === 'again')).toHaveLength(MAX_REPEATS);
    expect(out[out.length - 1].attrs['wizwar.log.suppressed']).toBe(true);
    for (let i = 0; i < 100; i++) log('WARN', 'many', `n${i}`, {}, null, 0);
    expect(out).toHaveLength(MAX_LOGS);
  });
  it('?debug exports debug logs', () => {
    const out: string[] = [];
    cappedLog((_s, _e, body) => void out.push(body), { sampleRatio: 1, debugExport: true })('DEBUG', 'e', 'debug', {}, null, 0);
    expect(out).toEqual(['debug']);
  });
  it('scrub matches the server rules', () => {
    expect(scrub('id 0af76519-16cd-43dd-8448-eb211c80319c')).toBe('id <uuid>');
  });
});

describe('the SDK exports OTLP/JSON to the relay', () => {
  const setup = (sampleRatio = 1) => {
    const posts: { path: string; body: Record<string, unknown> }[] = [];
    const sdk = createTelemetry(
      { sampleRatio, debugExport: false },
      {
        instrument: false,
        post: async (path, body) => {
          posts.push({ path, body: JSON.parse(new TextDecoder().decode(body)) });
          return true;
        },
      },
    );
    return { sdk, posts };
  };
  const find = (posts: { path: string; body: Record<string, unknown> }[], path: string) => posts.filter((p) => p.path === path).map((p) => JSON.stringify(p.body));

  it('a batch over the relay limit is sent in parts, not dropped', async () => {
    const { sdk, posts } = setup();
    const big = 'x'.repeat(4000);
    for (let i = 0; i < 40; i++) sdk.span(`wizwar.big ${i}`, { blob: big }, performance.now(), 'internal').end();
    await sdk.flush();
    const traces = find(posts, '/api/telemetry/v1/traces');
    expect(traces.length).toBeGreaterThan(1);
    for (let i = 0; i < 40; i++) expect(traces.join()).toContain(`wizwar.big ${i}"`);
  });

  it('spans, metrics and logs reach /api/telemetry/v1/*, logs carry the trace and span ids', async () => {
    const { sdk, posts } = setup();
    const msg = sdk.send({ t: 'action', matchId: 'm', action: { type: 'draw' } }) as { traceparent?: string };
    expect(msg.traceparent).toMatch(TRACEPARENT);
    const [, traceId, spanId, flags] = msg.traceparent!.split('-');
    expect(flags).toBe('01');
    const s = sdk.span('wizwar.connect', {}, performance.now(), 'client');
    sdk.log('WARN', 'wizwar.client.test', 'hello', { k: 'v' }, s, performance.now());
    s.end();
    sdk.ws('message', { t: 'error', error: 'nope' }, performance.now());
    sdk.record('histogram', 'wizwar.client.fps', 60, { 'wizwar.quality.tier': 'high' });
    sdk.record('counter', 'wizwar.client.webgl.context_lost', 1, {});
    await sdk.flush();
    const traces = find(posts, '/api/telemetry/v1/traces').join();
    expect(traces).toContain('wizwar.ui action draw');
    expect(traces).toContain(traceId);
    expect(traces).toContain(spanId);
    expect(traces).toContain('wizwar-client');
    const metrics = find(posts, '/api/telemetry/v1/metrics').join();
    expect(metrics).toContain('wizwar.client.fps');
    expect(metrics).toContain('wizwar.client.webgl.context_lost');
    const logs = find(posts, '/api/telemetry/v1/logs').join();
    expect(logs).toContain('wizwar.client.test');
    const sCtx = s.context()!.traceparent.split('-');
    expect(logs).toContain(sCtx[1]);
    expect(logs).toContain(sCtx[2]);
  });

  it('with sampling at 0 the trace context says "not sampled" and no spans are sent', async () => {
    const { sdk, posts } = setup(0);
    const msg = sdk.send({ t: 'action', action: { type: 'draw' } }) as { traceparent?: string };
    expect(msg.traceparent).toMatch(/-00$/);
    sdk.ws('message', { t: 'error' }, performance.now());
    await sdk.flush();
    expect(find(posts, '/api/telemetry/v1/traces')).toEqual([]);
  });

  it('every instrument has a unit and a description', () => {
    for (const [name, d] of Object.entries(INSTRUMENTS)) {
      expect(name).toMatch(/^wizwar\.client\./);
      expect(d.unit && d.description).toBeTruthy();
    }
  });
});

describe('UX analytics events (wiz-war-zkq): consent gating', () => {
  const g = globalThis as { window?: unknown };
  const withEvents = () => {
    const f = fakeImpl();
    const events: [string, Attrs][] = [];
    attach({ ...f.impl, event: (name, attrs) => void events.push([name, attrs]) });
    return events;
  };
  beforeEach(() => {
    g.window = {};
    resetTelemetry();
    settings().set('privacy.analytics', true);
    settings().set('privacy.telemetry', true);
  });
  afterEach(() => {
    delete g.window;
    resetTelemetry();
    settings().set('privacy.analytics', true);
    settings().set('privacy.telemetry', true);
  });

  it('sends events (queued before the SDK loads) when analytics is on', () => {
    uxEvent('wizwar.ux.screen', { 'wizwar.screen': 'library' });
    const events = withEvents();
    uxEvent('wizwar.ux.camera', { 'wizwar.camera.mode': 'top' });
    expect(events.map((e) => e[0])).toEqual(['wizwar.ux.screen', 'wizwar.ux.camera']);
  });

  it('sends nothing when analytics or telemetry is off, or with GPC or DNT', () => {
    const events = withEvents();
    settings().set('privacy.analytics', false);
    uxEvent('wizwar.ux.screen', { 'wizwar.screen': 'menu' });
    settings().set('privacy.analytics', true);
    settings().set('privacy.telemetry', false);
    uxEvent('wizwar.ux.screen', { 'wizwar.screen': 'menu' });
    expect(events).toHaveLength(0);
    expect(analyticsEnabled({ globalPrivacyControl: true }, () => true)).toBe(false);
    expect(analyticsEnabled({ doNotTrack: '1' }, () => true)).toBe(false);
    expect(analyticsEnabled({}, () => true)).toBe(true);
    delete g.window;
    resetTelemetry();
    uxEvent('wizwar.ux.screen', { 'wizwar.screen': 'menu' });
    expect(events).toHaveLength(0);
  });

  it('reports settings changes by key, with simple values only', () => {
    const events = withEvents();
    const stop = watchSettings();
    settings().set('graphics.quality', 'low');
    settings().set('controls.keys', { cameraReset: ['x'] });
    stop();
    settings().reset();
    expect(events).toContainEqual(['wizwar.ux.setting', { 'wizwar.setting.key': 'graphics.quality', 'wizwar.setting.value': 'low' }]);
    expect(events).toContainEqual(['wizwar.ux.setting', { 'wizwar.setting.key': 'controls.keys' }]);
  });

  it('caps events per page and scrubs strings', () => {
    const out: Attrs[] = [];
    const ev = cappedEvents((_n, a) => void out.push(a));
    for (let i = 0; i < MAX_UX_EVENTS + 50; i++) ev('wizwar.ux.screen', { 'wizwar.screen': `s${i % 400}` }, 0);
    expect(out).toHaveLength(MAX_UX_EVENTS);
    const same: Attrs[] = [];
    const ev2 = cappedEvents((_n, a) => void same.push(a));
    for (let i = 0; i < 100; i++) ev2('wizwar.ux.screen', { 'wizwar.screen': 'menu g-1a2b3c4d' }, 0);
    expect(same).toHaveLength(MAX_UX_REPEATS);
    expect(same[0]['wizwar.screen']).toBe('menu <guest>');
  });
});

describe('analytics device context and id (wiz-war-qvk)', () => {
  it('classes devices coarsely and names the browser family without a version', () => {
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15';
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1';
    const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15';
    const edge = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0';
    expect(deviceContext({ userAgent: mac, maxTouchPoints: 0 }, 1080)).toMatchObject({ 'wizwar.device.class': 'desktop', 'wizwar.browser': 'safari' });
    expect(deviceContext({ userAgent: iphone, maxTouchPoints: 5 }, 390)).toMatchObject({ 'wizwar.device.class': 'phone', 'wizwar.browser': 'safari' });
    expect(deviceContext({ userAgent: ipad, maxTouchPoints: 5 }, 820)).toMatchObject({ 'wizwar.device.class': 'tablet' });
    const e = deviceContext({ userAgent: edge, maxTouchPoints: 0 }, 1080);
    expect(e['wizwar.browser']).toBe('edge');
    expect(JSON.stringify(e)).not.toMatch(/120|Windows|1080/);
  });

  it('keeps a random device id in localStorage until it is removed', () => {
    const m = new Map<string, string>();
    const g = globalThis as { localStorage?: unknown };
    const had = g.localStorage;
    g.localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    try {
      const a = analyticsDeviceId();
      expect(a).toMatch(/^[a-f0-9]{32}$/);
      expect(analyticsDeviceId()).toBe(a);
      m.delete(ANALYTICS_ID_KEY);
      expect(analyticsDeviceId()).not.toBe(a);
    } finally {
      g.localStorage = had;
    }
  });
});

describe('metric context (wiz-war-nyu)', () => {
  it('adds device class, browser and phase to the perf metrics only, from fixed values', () => {
    const d = { cls: 'phone', browser: 'safari' };
    expect(metricContext('wizwar.client.frame.duration', d, 'game')).toEqual({ 'wizwar.device.class': 'phone', 'wizwar.browser': 'safari', 'wizwar.phase': 'game' });
    expect(metricContext('wizwar.client.reconnects', d, 'game')).toEqual({});
    expect([undefined, 'menu', 'library', 'tutorial', 'waiting', 'replay'].map(phaseOf)).toEqual(['startup', 'menu', 'menu', 'game', 'game', 'replay']);
  });

  it('the SDK sends the context with a metric', async () => {
    const posts: string[] = [];
    const sdk = createTelemetry({ sampleRatio: 1, debugExport: false }, { instrument: false, post: async (_p, b) => (posts.push(new TextDecoder().decode(b)), true) });
    sdk.record('histogram', 'wizwar.client.lcp', 1, {});
    await sdk.flush();
    const m = posts.join();
    expect(m).toContain('wizwar.device.class');
    expect(m).toContain('wizwar.phase');
    // one series per page load, so concurrent tabs don't read as counter resets (wiz-war-d4z)
    const id = /"service\.instance\.id","value":\{"stringValue":"([0-9a-f]{16})"/.exec(m)?.[1];
    expect(id).toBeDefined();
    expect(scrub(id!)).toBe(id);
  });
});

describe('model load metric (wiz-war-5xd)', () => {
  const g = globalThis as { window?: unknown };
  beforeEach(() => {
    g.window = {};
    resetTelemetry();
  });
  afterEach(() => {
    delete g.window;
    resetTelemetry();
  });
  it('endTimed ends the span and records its duration', () => {
    const { impl, records, spans } = fakeImpl();
    attach(impl);
    const sp = span('wizwar.models.essential');
    endTimed(sp, 'wizwar.client.models.duration');
    expect(spans[0].endTime).toBeDefined();
    const r = records.find((x) => x[1] === 'wizwar.client.models.duration');
    expect(r?.[0]).toBe('histogram');
    expect(r![2]).toBeGreaterThanOrEqual(0);
  });
});

describe('INP attribution (wiz-war-4be)', () => {
  it('names the target, event, delay parts and the longest scripts, without queries', () => {
    const a = inpAttributes(
      28_700,
      {
        interactionTarget: 'div.board>button.cell',
        interactionType: 'pointer',
        processedEventEntries: [{ name: 'pointerup' }],
        inputDelay: 27_000,
        processingDuration: 1200.4,
        presentationDelay: 499.6,
        loadState: 'complete',
        longAnimationFrameEntries: [
          {
            duration: 9000,
            scripts: [
              { duration: 50, invoker: 'a', sourceURL: 'https://cdn.example/x.js?k=1' },
              { duration: 8000, invoker: 'FrameRequestCallback', sourceFunctionName: 'render', sourceURL: '/static/Board3D-abc.js?v=2' },
            ],
          },
        ],
        totalScriptDuration: 8050,
      },
      true,
    );
    expect(a['wizwar.inp.value_ms']).toBe(28_700);
    expect(a['wizwar.inp.event']).toBe('pointerup');
    expect(a['wizwar.inp.page_hidden']).toBe(true);
    expect(a['wizwar.inp.processing_ms']).toBe(1200);
    expect(a['wizwar.inp.script.0']).toBe('8000ms FrameRequestCallback render @ /static/Board3D-abc.js');
    expect(a['wizwar.inp.script.1']).toBe('50ms a @ cdn.example/x.js');
  });
});

describe('hidden-tab INP (wiz-war-d4z)', () => {
  it('tells an interaction overlapping a hidden period from one after it', () => {
    let t = 0;
    const v = hiddenPeriods(false, () => t);
    t = 1000;
    v.change(true);
    t = 40_000;
    v.change(false);
    expect(v.hiddenDuring(500, 41_000)).toBe(true);
    expect(v.hiddenDuring(39_000, 39_500)).toBe(true);
    expect(v.hiddenDuring(41_000, 42_000)).toBe(false);
    expect(v.hiddenDuring(0, 900)).toBe(false);
    t = 50_000;
    v.change(true);
    expect(v.hiddenDuring(49_000, 60_000)).toBe(true);
    expect(hiddenPeriods(true).hiddenDuring(0, 1)).toBe(true);
  });
});
