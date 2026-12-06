// Browser telemetry (wiz-war-hml, wiz-war-ydz; docs/architecture/observability.md): spans, metrics and warn-level
// logs, sent as OTLP/JSON to the server's relay (/api/telemetry/v1/*). This is the small, always-loaded facade: the
// OpenTelemetry SDK (telemetrySdk.ts, with telemetryCore.ts) is imported after the first paint and only when
// telemetry is on; until then calls are queued (bounded) and replayed with their original times. Nothing is loaded
// or sent when the player opted out (Global Privacy Control, Do Not Track, or TELEMETRY_KEY = 'off').
import { getSetting, SETTINGS, settings, type SettingKey } from './settings';
import type { Attrs, ImplSpan, TelemetryImpl, WsData, WsEvent } from './telemetryCore';
import { conn, noteTrace } from './diagnostics';

export type { Attrs };
/** The old localStorage key ('off' opted out), now the settings store's privacy.telemetry; see observability.md. */
export const TELEMETRY_KEY = 'wizwar.telemetry';

type Nav = { doNotTrack?: string | null; globalPrivacyControl?: boolean };

/** Whether the player opted out: GPC, DNT, or the Privacy setting. */
export function optedOut(nav: Nav = typeof navigator === 'undefined' ? {} : navigator, store: () => string | null = () => (getSetting('privacy.telemetry') ? null : 'off')): boolean {
  if (nav.globalPrivacyControl === true || nav.doNotTrack === '1') return true;
  try {
    return store() === 'off';
  } catch {
    return false;
  }
}

const MAX_QUEUE = 500;
let enabled: boolean | undefined;
let impl: TelemetryImpl | null = null;
const queued: ((i: TelemetryImpl) => void)[] = [];
/** open spans, newest last: logs carry the newest one's ids */
const open: Span[] = [];

export const telemetryEnabled = () => (enabled ??= typeof window !== 'undefined' && !optedOut());
/** whether the SDK has loaded (per-frame samples skip the queue until then) */
export const telemetryReady = () => impl !== null;
const now = () => performance.now();

function later(f: (i: TelemetryImpl) => void) {
  if (impl) f(impl);
  else if (telemetryEnabled() && queued.length < MAX_QUEUE) queued.push(f);
}

/** A span that works before the SDK has loaded: its calls are kept and replayed (with their times) once it has. */
export class Span {
  impl: ImplSpan | null = null;
  private ops: ((s: ImplSpan) => void)[] = [];
  readonly start = now();
  private done = !telemetryEnabled();
  constructor(name: string, attrs: Attrs = {}, kind: 'client' | 'internal' = 'internal') {
    if (this.done) return;
    if (open.length < 50) open.push(this);
    later((i) => {
      this.impl = i.span(name, attrs, this.start, kind);
      for (const op of this.ops.splice(0)) op(this.impl);
    });
  }
  private run(op: (s: ImplSpan) => void) {
    if (this.done) return;
    if (this.impl) op(this.impl);
    else if (this.ops.length < 32) this.ops.push(op);
  }
  event(name: string, attrs?: Attrs) {
    const t = now();
    this.run((s) => s.event(name, attrs, t));
  }
  fail(errorType: string, message?: string) {
    this.run((s) => s.fail(errorType, message));
  }
  end() {
    const t = now();
    this.run((s) => s.end(t));
    this.done = true;
    const at = open.indexOf(this);
    if (at >= 0) open.splice(at, 1);
  }
  /** W3C trace context for this span (none before the SDK has loaded, or with telemetry off) */
  context(): { traceparent: string; tracestate?: string } | null {
    return this.impl?.context() ?? null;
  }
}

export const span = (name: string, attrs?: Attrs, kind?: 'client' | 'internal') => new Span(name, attrs, kind);

/** End `sp` and record its duration (seconds) as the histogram `metric`. */
export function endTimed(sp: Span, metric: string, attrs: Attrs = {}) {
  sp.end();
  if (telemetryEnabled()) histogram(metric, (now() - sp.start) / 1000, attrs);
}

/** Record a histogram value (seconds for durations). */
export const histogram = (name: string, value: number, attrs: Attrs = {}) => later((i) => i.record('histogram', name, value, attrs));
export const count = (name: string, value = 1, attrs: Attrs = {}) => later((i) => i.record('counter', name, value, attrs));

function log(severity: 'WARN' | 'DEBUG', event: string, body: string, attrs: Attrs = {}) {
  (severity === 'WARN' ? console.warn : console.debug)(`[${event}] ${body}`, attrs);
  const s = open[open.length - 1];
  const t = now();
  later((i) => i.log(severity, event, body, attrs, s?.impl ?? null, t));
}
/** A warn-level log record (console, and the relay with telemetry on), with the newest open span's trace ids. */
export const warn = (event: string, body: string, attrs?: Attrs) => log('WARN', event, body, attrs);
/** Debug level: the console only, unless ?debug turns on export. */
export const debug = (event: string, body: string, attrs?: Attrs) => log('DEBUG', event, body, attrs);

/** Whether gameplay/UX analytics may be sent: telemetry on (not GPC, DNT or opted out) and Privacy → analytics on.
 * Read on every event, so turning it off stops events at once. */
export function analyticsEnabled(nav?: Nav, store: () => boolean = () => getSetting('privacy.analytics') && getSetting('privacy.telemetry')): boolean {
  if (!telemetryEnabled() || optedOut(nav, () => null)) return false;
  try {
    return store();
  } catch {
    return false;
  }
}

/** The random per-device analytics id (wiz-war-qvk), made on first use; Reset guest and Clear local data remove it. */
export const ANALYTICS_ID_KEY = 'wizwar.analytics.id';
export function analyticsDeviceId(): string {
  let id = localStorage.getItem(ANALYTICS_ID_KEY);
  if (!id || !/^[a-f0-9]{32}$/.test(id)) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(ANALYTICS_ID_KEY, id);
  }
  return id;
}

let analyticsGuest: string | null = null;
/** The signed-in guest, sent with UX events so the server can derive the pseudonymous player id (it keeps only an
 * HMAC of it, see observability.md#pseudonymous-ids). */
export const setAnalyticsGuest = (id: string | null) => void (analyticsGuest = id);

/** Coarse device context for UX events: class (phone, tablet, desktop), browser family (no version), locale,
 * quality setting and board view. Never the user agent, screen size or anything finer. */
export function deviceContext(nav: { userAgent?: string; maxTouchPoints?: number } = navigator, short = Math.min(screen.width, screen.height)): Attrs {
  const ua = nav.userAgent ?? '';
  const touch = (nav.maxTouchPoints ?? 0) > 0 || /Mobi|Android|iPad|iPhone/.test(ua);
  const cls = !touch ? 'desktop' : short < 600 || /iPhone|Mobi/.test(ua) ? 'phone' : 'tablet';
  const browser = /Edg\//.test(ua) ? 'edge' : /OPR\/|Opera/.test(ua) ? 'opera' : /Firefox\//.test(ua) ? 'firefox' : /Chrome\/|CriOS/.test(ua) ? 'chrome' : /Safari\//.test(ua) ? 'safari' : 'other';
  const attrs: Attrs = { 'wizwar.device.class': cls, 'wizwar.browser': browser };
  try {
    attrs['wizwar.locale'] = (document.documentElement.lang || 'en').slice(0, 16);
    attrs['wizwar.quality'] = String(getSetting('graphics.quality'));
    attrs['wizwar.view'] = getSetting('graphics.board3d') && localStorage.getItem('wizwar.view') !== '2d' ? '3d' : '2d';
  } catch {
    // no settings store: class and browser only
  }
  return attrs;
}

/** A UX analytics event (wiz-war-zkq; names and attributes in observability.md#ux-events): an OTel log record with
 * an event name, sent through the relay with the device id, signed-in guest and coarse device context (wiz-war-qvk).
 * Nothing happens when analytics is off. Never put names in attrs. */
export function uxEvent(name: string, attrs: Attrs = {}) {
  if (!analyticsEnabled()) return;
  const t = now();
  let all: Attrs = attrs;
  try {
    all = { ...attrs, ...deviceContext(), 'wizwar.analytics.id': analyticsDeviceId(), ...(analyticsGuest ? { 'wizwar.guest.id': analyticsGuest } : {}) };
  } catch {
    // no storage or screen (tests, locked-down browsers): the event alone
  }
  later((i) => i.event?.(name, all, t));
}

/** Report each settings change as a `wizwar.ux.setting` event: the key, and the value when it is a flag, number or
 * short word (never free text or objects). */
export function watchSettings() {
  const keys = Object.keys(SETTINGS) as SettingKey[];
  const snap = () => Object.fromEntries(keys.map((k) => [k, JSON.stringify(getSetting(k))]));
  let last = snap();
  return settings().subscribe(() => {
    const next = snap();
    for (const k of keys) {
      if (next[k] === last[k]) continue;
      const v = getSetting(k);
      const value = typeof v === 'boolean' || typeof v === 'number' || (typeof v === 'string' && /^[\w.-]{1,24}$/.test(v)) ? v : null;
      uxEvent('wizwar.ux.setting', { 'wizwar.setting.key': k, ...(value !== null ? { 'wizwar.setting.value': value } : {}) });
    }
    last = next;
  });
}

/** Outgoing WebSocket message: starts its interaction span and adds traceparent/tracestate (once loaded). */
export function traceSend<M extends { t: string }>(msg: M): M {
  const m = impl ? impl.send(msg) : msg;
  noteTrace(`ws.${msg.t}`, (m as { traceparent?: string }).traceparent);
  return m;
}
/** The WebSocket's life (connect, open, close, message); 'open' returns the trace context for the auth message. */
export function wsEvent(kind: WsEvent, data: WsData = {}) {
  const t = now();
  if (kind === 'connect') conn.n++;
  if (impl) {
    const tc = impl.ws(kind, data, t);
    noteTrace(`ws.${kind}`, tc?.traceparent);
    return tc;
  }
  later((i) => i.ws(kind, data, t));
  return null;
}

/** Hand over the loaded SDK: replays what was queued. */
export function attach(i: TelemetryImpl | null) {
  impl = i;
  if (i) for (const f of queued.splice(0)) f(i);
}

/** Tests: forget everything (and re-read the opt-out). */
export function resetTelemetry() {
  enabled = undefined;
  impl = null;
  queued.length = 0;
  open.length = 0;
}

/** Load the SDK after the first paint, when the browser is idle (and not at all with telemetry off). */
export function installTelemetry() {
  if (!telemetryEnabled()) return;
  const load = () =>
    void import('./telemetrySdk')
      .then((m) => {
        attach(m.createTelemetry());
        Object.assign(window, { __wizwarTelemetry: { ready: true } });
      })
      .catch((e) => console.debug('telemetry unavailable', e));
  const idle = () => (window.requestIdleCallback ? window.requestIdleCallback(load, { timeout: 3000 }) : setTimeout(load, 500));
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
}
