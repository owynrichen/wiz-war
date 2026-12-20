// Client telemetry logic that only runs once the SDK has loaded (imported by telemetrySdk.ts, so it stays out of the
// main bundle): configuration, log caps and scrubbing, and the click → send → reply → board-updated spans.
import { getSetting } from './settings';
import { CLIENT_VERSION } from './version';

/** The longest text scrubbed in full; a longer one is cut first (every caller cuts to far less afterwards). Unbounded
 * `[\w.+-]+@` / `[^\s?#)]*` scans took seconds on a 100 KB run of letters (wiz-war-nhll.3.6). */
const SCRUB_MAX = 16 * 1024;

/** Strip what could identify a player from free text: UUIDs, guest ids, e-mail addresses and query strings (the
 * relay scrubs again, with the same rules as client error reports). */
export function scrub(s: string): string {
  return (s.length > SCRUB_MAX ? s.slice(0, SCRUB_MAX) : s)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\bg-[0-9a-f]{8}\b/gi, '<guest>')
    .replace(/[\w.+-]{1,64}@[\w-]{1,63}\.[\w.-]{1,255}/g, '<email>')
    .replace(/(https?:\/\/[^\s?#)]{0,4000})[?#][^\s):]*/g, '$1');
}

export type Attrs = Record<string, string | number | boolean>;

/** Browser metrics that also carry the device class, browser family and phase (wiz-war-nyu). */
export const CONTEXT_METRICS = new Set([
  'wizwar.client.frame.duration',
  'wizwar.client.fps',
  'wizwar.client.lcp',
  'wizwar.client.inp',
  'wizwar.client.cls',
  'wizwar.client.load.duration',
  'wizwar.client.models.duration',
  'wizwar.client.action.duration',
  'wizwar.client.action.reply',
  'wizwar.client.action.render',
]);

export type Phase = 'startup' | 'menu' | 'game' | 'replay';
/** The coarse phase a measurement was taken in, from the screen the app shows (none yet: startup). */
export function phaseOf(screen: string | undefined): Phase {
  if (!screen) return 'startup';
  if (screen === 'game' || screen === 'waiting' || screen === 'tutorial') return 'game';
  if (screen === 'replay') return 'replay';
  return 'menu';
}

/** The context attributes for a metric: only fixed, enumerated values, so the series count stays small. */
export function metricContext(name: string, device: { cls: string; browser: string }, screen: string | undefined): Attrs {
  if (!CONTEXT_METRICS.has(name)) return {};
  return { 'wizwar.device.class': device.cls, 'wizwar.browser': device.browser, 'wizwar.phase': phaseOf(screen) };
}
export type Severity = 'DEBUG' | 'INFO' | 'WARN';

/** The old localStorage key for the trace sampling ratio (now the store's privacy.telemetrySample): ratio 0..1 for this browser (overrides the build's VITE_TELEMETRY_SAMPLE_RATIO). */
export const SAMPLE_KEY = 'wizwar.telemetry.sample';
/** Share of traces kept when nothing else is configured. Metrics and warn logs are not sampled. */
export const DEFAULT_SAMPLE_RATIO = 0.25;

export interface TelemetryConfig {
  sampleRatio: number;
  /** ?debug: debug-level logs are exported too (otherwise they stay in the console) */
  debugExport: boolean;
}

const ratio = (v: string | null | undefined) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : null;
};

export function telemetryConfig(env: { search?: string; stored?: string | null; build?: string } = {}): TelemetryConfig {
  let stored = env.stored;
  if (stored === undefined) {
    try {
      const v = getSetting('privacy.telemetrySample');
      stored = v === null ? null : String(v);
    } catch {
      stored = null;
    }
  }
  const build = 'build' in env ? env.build : (import.meta.env?.VITE_TELEMETRY_SAMPLE_RATIO as string | undefined);
  return {
    sampleRatio: ratio(stored) ?? ratio(build) ?? DEFAULT_SAMPLE_RATIO,
    debugExport: new URLSearchParams(env.search ?? (typeof location === 'undefined' ? '' : location.search)).has('debug'),
  };
}

/** A span as the SDK provides it. Times are performance.now() values. */
export interface ImplSpan {
  event(name: string, attrs?: Attrs, time?: number): void;
  set(attrs: Attrs): void;
  fail(errorType: string, message?: string): void;
  end(time?: number): void;
  /** W3C trace context for the message envelope */
  context(): { traceparent: string; tracestate?: string } | null;
}
type LogFn = (severity: Severity, event: string, body: string, attrs: Attrs, span: ImplSpan | null, time: number) => void;
export interface TelemetryImpl {
  span(name: string, attrs: Attrs, start: number, kind: 'client' | 'internal'): ImplSpan;
  record(kind: 'histogram' | 'counter', name: string, value: number, attrs: Attrs): void;
  log: LogFn;
  /** a UX analytics event (an INFO log record with an event name), capped separately from warn logs */
  event?(name: string, attrs: Attrs, time: number): void;
  /** put the trace context of a new interaction span into an outgoing message */
  send<M extends { t: string }>(msg: M): M;
  /** the WebSocket's life: connect, open (returns the auth message's trace context), close, message */
  ws(kind: WsEvent, data: WsData, time: number): { traceparent: string; tracestate?: string } | null;
}

export type WsEvent = 'connect' | 'open' | 'close' | 'message';
/** what a server message tells telemetry (never the message itself: views stay out of the queue) */
export interface WsData {
  t?: string;
  serverVersion?: string;
  clientVersion?: string;
  error?: string;
}

/** Server messages the client understands (anything else is logged). */
const KNOWN = new Set(['welcome', 'lobby', 'match', 'state', 'error']);
/** Failed connection attempts in a row before it is logged as a warning (then every 5 more). */
export const RECONNECT_WARN_AFTER = 3;

/**
 * Connect and reconnect spans (socket created → welcome), connect time, reconnect counts by outcome, warnings for
 * repeated reconnect failures, version mismatches and unknown server messages; server messages also end the
 * interaction spans they answer.
 */
export class ConnectionTelemetry {
  private conn: ImplSpan | null = null;
  private opened = 0;
  private reconnect = false;
  private connects = 0;
  private failures = 0;
  constructor(private readonly deps: { span: TelemetryImpl['span']; record: TelemetryImpl['record']; log: LogFn; interactions?: Interactions; version?: string }) {}

  on(kind: WsEvent, data: WsData, time: number): { traceparent: string; tracestate?: string } | null {
    const { span, record, log } = this.deps;
    if (kind === 'connect') {
      this.conn?.end(time);
      this.reconnect = this.connects++ > 0;
      this.opened = 0;
      this.conn = span(this.reconnect ? 'wizwar.reconnect' : 'wizwar.connect', { 'wizwar.connect.attempt': this.failures + 1 }, time, 'client');
    } else if (kind === 'open') {
      this.opened = time;
      this.conn?.event('open', undefined, time);
      return this.conn?.context() ?? null;
    } else if (kind === 'close') {
      if (!this.conn) return null;
      // closed before the welcome: a failed attempt
      this.conn.fail(this.opened ? 'closed_before_welcome' : 'connect_failed');
      this.conn.end(time);
      this.failures++;
      if (this.reconnect) record('counter', 'wizwar.client.reconnects', 1, { 'wizwar.outcome': 'failure' });
      if (this.failures >= RECONNECT_WARN_AFTER && (this.failures - RECONNECT_WARN_AFTER) % 5 === 0)
        log('WARN', 'wizwar.client.reconnect.failed', 'Reconnecting keeps failing', { 'wizwar.connect.attempt': this.failures }, this.conn, time);
      this.conn = null;
    } else {
      const t = data.t ?? '';
      if (!KNOWN.has(t)) log('WARN', 'wizwar.client.message.unknown', 'Unknown server message', { 'wizwar.message.type': t.slice(0, 40) }, null, time);
      if (t === 'welcome' && this.conn) this.welcome(data, time);
      this.deps.interactions?.received(t, data.error);
    }
    return null;
  }

  private welcome(data: WsData, time: number) {
    const { record, log } = this.deps;
    const conn = this.conn!;
    const version = this.deps.version ?? CLIENT_VERSION;
    if (version !== 'dev' && ((data.clientVersion && data.clientVersion !== version) || (data.serverVersion && data.serverVersion !== version)))
      log(
        'WARN',
        'wizwar.client.version_mismatch',
        'Client and server versions differ',
        { 'wizwar.client.version': version, 'wizwar.server.version': data.serverVersion ?? '', 'wizwar.served_client.version': data.clientVersion ?? '' },
        conn,
        time,
      );
    conn.end(time);
    this.conn = null;
    if (this.opened) record('histogram', 'wizwar.client.connect.duration', (time - this.opened) / 1000, { 'wizwar.reconnect': this.reconnect });
    if (this.reconnect) record('counter', 'wizwar.client.reconnects', 1, { 'wizwar.outcome': 'success' });
    this.failures = 0;
  }
}

export const MAX_LOGS = 50;
export const MAX_REPEATS = 3;

/**
 * The same safeguards as error reports: at most MAX_LOGS records a page and MAX_REPEATS of any one event + body;
 * bodies and string attributes scrubbed of UUIDs, guest ids, e-mail addresses and query strings; DEBUG only with
 * ?debug.
 */
export function cappedLog(emit: LogFn, cfg: TelemetryConfig): LogFn {
  const counts = new Map<string, number>();
  let sent = 0;
  return (severity, event, body, attrs, span, time) => {
    if (severity === 'DEBUG' && !cfg.debugExport) return;
    const text = scrub(body).slice(0, 500);
    const key = `${event}:${text}`;
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (n > MAX_REPEATS || sent >= MAX_LOGS) return;
    sent++;
    const clean: Attrs = {};
    for (const [k, v] of Object.entries(attrs)) clean[k] = typeof v === 'string' ? scrub(v).slice(0, 300) : v;
    if (n === MAX_REPEATS) clean['wizwar.log.suppressed'] = true;
    emit(severity, event, text, clean, span, time);
  };
}

export const MAX_UX_EVENTS = 300;
export const MAX_UX_REPEATS = 30;

/** UX analytics events: at most MAX_UX_EVENTS a page and MAX_UX_REPEATS of one event with the same attributes;
 * string attributes scrubbed and kept short. */
export function cappedEvents(emit: (name: string, attrs: Attrs, time: number) => void) {
  const counts = new Map<string, number>();
  let sent = 0;
  return (name: string, attrs: Attrs, time: number) => {
    const clean: Attrs = {};
    for (const [k, v] of Object.entries(attrs)) clean[k] = typeof v === 'string' ? scrub(v).slice(0, 64) : v;
    const key = `${name}:${JSON.stringify(clean)}`;
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (n > MAX_UX_REPEATS || sent >= MAX_UX_EVENTS) return;
    sent++;
    emit(name, clean, time);
  };
}

/** Which server messages answer a client message (the span ends there); others end once sent. */
const REPLIES: Record<string, string[]> = {
  action: ['state', 'error'],
  create: ['match', 'error'],
  join: ['match', 'error'],
  start: ['state', 'error'],
  configure: ['match', 'error'],
  look: ['welcome', 'error'],
};
export const REPLY_TIMEOUT_MS = 15_000;

interface Pending {
  span: ImplSpan;
  t: string;
  actionType?: string;
  replies: string[];
  sentAt: number;
  replyAt?: number;
}

export interface InteractionDeps {
  span(name: string, attrs: Attrs, start: number, kind: 'client'): ImplSpan;
  histogram(name: string, value: number, attrs: Attrs): void;
  now?: () => number;
  paint?: (f: () => void) => void;
}

/**
 * Spans for what the player does: click → message sent → server reply → board updated. `send` puts the span's W3C
 * trace context in the message envelope (traceparent/tracestate), so the server's spans join the trace. When the
 * reply is a new state, the span ends after the next painted frame and the click-to-board latency is recorded.
 */
export class Interactions {
  private pending: Pending[] = [];
  private readonly now: () => number;
  private readonly paint: (f: () => void) => void;
  constructor(private readonly deps: InteractionDeps) {
    this.now = deps.now ?? (() => performance.now());
    this.paint = deps.paint ?? afterPaint;
  }

  send<M extends { t: string }>(msg: M): M {
    if (msg.t === 'auth') return msg;
    const start = this.now();
    const actionType = msg.t === 'action' ? String((msg as { action?: { type?: unknown } }).action?.type ?? 'unknown') : undefined;
    const s = this.deps.span(
      actionType ? `wizwar.ui action ${actionType}` : `wizwar.ui ${msg.t}`,
      { 'wizwar.message.type': msg.t, ...(actionType ? { 'wizwar.action.type': actionType } : {}) },
      start,
      'client',
    );
    s.event('sent', undefined, start);
    const replies = REPLIES[msg.t];
    if (replies) {
      this.expire();
      this.pending.push({ span: s, t: msg.t, actionType, replies, sentAt: start });
    } else s.end(start);
    const ctx = s.context();
    return ctx ? { ...msg, ...ctx } : msg;
  }

  /** A server message arrived: finish the oldest span it answers. */
  received(t: string, errorText?: string) {
    this.expire();
    const at = this.pending.findIndex((p) => p.replies.includes(t));
    if (at < 0) return;
    const [p] = this.pending.splice(at, 1);
    p.replyAt = this.now();
    p.span.event('reply', { 'wizwar.message.type': t }, p.replyAt);
    if (t === 'error') {
      p.span.fail('server_error', errorText && scrub(errorText));
      this.finish(p, 'error');
    } else if (t === 'state') this.paint(() => this.finish(p, 'ok'));
    else this.finish(p, 'ok');
  }

  get open() {
    return this.pending.length;
  }

  private finish(p: Pending, outcome: 'ok' | 'error' | 'timeout') {
    const t = this.now();
    if (outcome === 'ok') p.span.event('board.updated', undefined, t);
    p.span.set({ 'wizwar.outcome': outcome });
    p.span.end(t);
    if (p.t !== 'action') return;
    const attrs = { 'wizwar.action.type': p.actionType ?? 'unknown', 'wizwar.outcome': outcome };
    this.deps.histogram('wizwar.client.action.duration', (t - p.sentAt) / 1000, attrs);
    // the two halves (wiz-war-35n): sent -> reply (network and server), reply -> board painted (this browser)
    if (p.replyAt !== undefined) {
      this.deps.histogram('wizwar.client.action.reply', (p.replyAt - p.sentAt) / 1000, attrs);
      if (outcome === 'ok') this.deps.histogram('wizwar.client.action.render', (t - p.replyAt) / 1000, attrs);
    }
  }

  private expire() {
    const t = this.now();
    for (const p of this.pending.filter((x) => t - x.sentAt > REPLY_TIMEOUT_MS)) {
      this.pending.splice(this.pending.indexOf(p), 1);
      p.span.fail('timeout');
      this.finish(p, 'timeout');
    }
  }
}

/** Run `f` once the browser has painted the frame after this one (a hidden tab paints nothing: a timer then). */
export function afterPaint(f: () => void) {
  if (typeof requestAnimationFrame === 'undefined' || document.visibilityState === 'hidden') setTimeout(f, 0);
  else requestAnimationFrame(() => requestAnimationFrame(f));
}

/** What web-vitals' attribution build says about an INP interaction (the subset we read). */
export interface InpAttributionLike {
  interactionTarget?: string;
  interactionType?: string;
  processedEventEntries?: { name: string }[];
  inputDelay?: number;
  processingDuration?: number;
  presentationDelay?: number;
  loadState?: string;
  longAnimationFrameEntries?: {
    duration: number;
    blockingDuration?: number;
    scripts?: { sourceURL?: string; sourceFunctionName?: string; invoker?: string; duration: number; forcedStyleAndLayoutDuration?: number }[];
  }[];
  totalScriptDuration?: number;
  totalStyleAndLayoutDuration?: number;
  totalPaintDuration?: number;
}

const ms = (v: number | undefined) => Math.round(v ?? 0);
/** A script URL without origin or query: our own chunk names, or the host of a third-party script. */
function scriptSource(url: string | undefined): string {
  if (!url) return '';
  try {
    const u = new URL(url, 'http://x');
    return (u.origin === (typeof location === 'undefined' ? 'http://x' : location.origin) || u.host === 'x' ? u.pathname : u.host + u.pathname).slice(0, 120);
  } catch {
    return url.slice(0, 120);
  }
}

/**
 * Log attributes for a slow interaction (wiz-war-4be): the target's selector, the event and interaction type, the
 * three parts of the delay, the page's load state and the longest scripts in the long animation frames it overlapped.
 * Selectors are CSS paths from our own markup (no text content); URLs lose their query.
 */
export function inpAttributes(value: number, a: InpAttributionLike, hidden: boolean): Attrs {
  const scripts = (a.longAnimationFrameEntries ?? [])
    .flatMap((f) => f.scripts ?? [])
    .sort((x, y) => y.duration - x.duration)
    .slice(0, 3);
  const out: Attrs = {
    'wizwar.inp.value_ms': ms(value),
    'wizwar.inp.target': scrub(a.interactionTarget ?? '').slice(0, 160),
    'wizwar.inp.interaction': a.interactionType ?? '',
    'wizwar.inp.event': a.processedEventEntries?.[0]?.name ?? '',
    'wizwar.inp.input_delay_ms': ms(a.inputDelay),
    'wizwar.inp.processing_ms': ms(a.processingDuration),
    'wizwar.inp.presentation_ms': ms(a.presentationDelay),
    'wizwar.inp.load_state': a.loadState ?? '',
    'wizwar.inp.page_hidden': hidden,
    'wizwar.inp.loaf_count': a.longAnimationFrameEntries?.length ?? 0,
    'wizwar.inp.script_ms': ms(a.totalScriptDuration),
    'wizwar.inp.style_layout_ms': ms(a.totalStyleAndLayoutDuration),
    'wizwar.inp.paint_ms': ms(a.totalPaintDuration),
  };
  scripts.forEach((s, i) => {
    out[`wizwar.inp.script.${i}`] = `${ms(s.duration)}ms ${s.invoker ?? ''} ${s.sourceFunctionName ?? ''} @ ${scriptSource(s.sourceURL)}`.replace(/\s+/g, ' ').trim().slice(0, 240);
  });
  return out;
}

/** Interactions slower than this get an attribution log (Google's "needs improvement" starts at 200 ms). */
export const INP_LOG_MS = 200;

/**
 * Times the page was hidden (performance.now() ms), to tell a slow interaction from a backgrounded tab (wiz-war-d4z):
 * a hidden tab's animation frames are paused, so the first frame back can measure as one long frame overlapping
 * whatever was clicked. `hiddenDuring(from, to)` is true when the page was hidden at any point in that window.
 */
export function hiddenPeriods(hiddenNow: boolean, now: () => number = () => performance.now()) {
  const periods: [number, number][] = [];
  let since: number | null = hiddenNow ? 0 : null;
  return {
    change(hidden: boolean) {
      if (hidden && since === null) since = now();
      else if (!hidden && since !== null) {
        periods.push([since, now()]);
        if (periods.length > 50) periods.shift();
        since = null;
      }
    },
    hiddenDuring(from: number, to: number): boolean {
      if (since !== null && since <= to) return true;
      return periods.some(([s, e]) => s <= to && e >= from);
    },
  };
}
