// The server's match manager: the shared match host (packages/host, specs/017-offline-play) with the server's
// OpenTelemetry observer, its worker_threads AI pool and its pack store. Everything about running a match lives in
// MatchHost; what is only the server's (the socket, rate limits, analytics wiring) lives in server.ts.
import { context, createContextKey, ROOT_CONTEXT, trace, type Context } from '@opentelemetry/api';
import { MatchHost, type HostObserver, type HostOptions } from '@wizwar/host';
import { log, tracer, withSpan } from './telemetry.js';
import { metrics, since } from './metrics.js';
import { event, guestHash } from './events.js';
import type { AiPool } from './aiPool.js';
import type { PackStore } from './packs.js';

export {
  CATCH_UP_LIMIT_MS,
  CATCH_UP_MAX_VIEWS,
  CUSTOM_IDLE_MS,
  DEFAULT_SETTINGS,
  LOAD_TIMEOUT_MS,
  MAX_TIMEOUTS,
  autoDraft,
  draftFree,
  draftTurn,
  matchConfig,
  protocolFor,
  type AuthResult,
  type Guest,
  type Match,
  type MatchSettings,
  type MatchSummary,
  type Seat,
  type ServerMessage,
  type SpellbookSettings,
  type TimerInfo,
} from '@wizwar/host';

/** Set in the context of a timer span, so a timer scheduled from one starts a new (linked) trace. */
const TIMER_SPAN = createContextKey('wizwar.timer');

/** The host's spans, events, logs and metrics as the server's OpenTelemetry signals. */
export const serverObserver: HostObserver = {
  span: (name, attrs, fn, opts) => withSpan(name, attrs, fn, opts?.expected ? { expected: opts.expected } : {}),
  startSpan: (name, attrs) => tracer().startSpan(name, { attributes: attrs }),
  /**
   * An AI move continues the trace that scheduled it (so a player's action and the AI replies it triggers share one
   * trace); timers scheduled from a timer, and timeouts, start a new trace linked to the one that scheduled them.
   */
  timer: (kind, matchId, fn, follow) => {
    const from = context.active();
    const fromSpan = trace.getSpanContext(from);
    const child = follow && !from.getValue(TIMER_SPAN);
    return () => {
      const parent: Context = (child ? from : ROOT_CONTEXT).setValue(TIMER_SPAN, true);
      withSpan(`wizwar.timer ${kind}`, { 'wizwar.timer.kind': kind, 'wizwar.match.id': matchId }, fn, {
        parent,
        links: !child && fromSpan && trace.isSpanContextValid(fromSpan) ? [{ context: fromSpan }] : undefined,
      });
    };
  },
  event: (name, attrs, severity) => event(name, attrs, severity),
  log: (severity, body, attrs) => log(severity, body, attrs),
  guestHash,
  count: (metric, attrs) => metrics()[metric].add(1, attrs),
  time: (metric, start, attrs) => metrics()[metric].record(since(start), attrs),
};

export interface ManagerOptions extends Omit<HostOptions, 'aiPool' | 'packs' | 'observer'> {
  /** AI decisions for AI seats run in this worker pool, off the event loop (wiz-war-x0f.5); without it they run inline */
  aiPool?: AiPool;
  /** published card packs (specs/012-card-creator); without it the custom-cards option is refused */
  packs?: PackStore;
}

export class MatchManager extends MatchHost {
  constructor(opts: ManagerOptions) {
    super({ ...opts, observer: serverObserver });
  }
}
