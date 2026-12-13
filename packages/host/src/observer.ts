// What the match host tells its environment about itself (specs/017-offline-play): spans, events, logs and metrics.
// The server plugs in OpenTelemetry (packages/server/src/match.ts); the in-browser host uses `noopObserver`.

export type Severity = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
export type Attrs = Record<string, string | number | boolean | string[]>;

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

/** Match and connection lifecycle log events (docs/architecture/observability.md#match-and-connection-events). */
export const EVT = {
  connectionOpen: 'wizwar.connection.open',
  connectionAuthenticated: 'wizwar.connection.authenticated',
  connectionReconnect: 'wizwar.connection.reconnect',
  connectionClosed: 'wizwar.connection.closed',
  matchCreated: 'wizwar.match.created',
  matchStarted: 'wizwar.match.started',
  playerJoined: 'wizwar.match.player_joined',
  playerLeft: 'wizwar.match.player_left',
  playerDisconnected: 'wizwar.match.player_disconnected',
  playerReconnected: 'wizwar.match.player_reconnected',
  timedOut: 'wizwar.match.timed_out',
  aiTakeover: 'wizwar.match.ai_takeover',
  matchEnded: 'wizwar.match.ended',
  matchAbandoned: 'wizwar.match.abandoned',
  matchRestored: 'wizwar.match.restored',
  restoreFailed: 'wizwar.match.restore_failed',
  replayDownloaded: 'wizwar.match.replay_downloaded',
  matchError: 'wizwar.match.error',
  problemReport: 'wizwar.problem_report.received',
} as const;

export interface HostSpan {
  setAttribute(key: string, value: string | number | boolean): unknown;
  end(): void;
}

export type HostCounter = 'actions' | 'matchesStarted' | 'matchesEnded' | 'errors' | 'matchFaults';
export type HostHistogram = 'actionDuration' | 'aiDecision';

export interface HostObserver {
  /** run `fn` in a span (rethrows; `expected` errors are not span errors) */
  span<T>(name: string, attrs: Attrs, fn: (span: HostSpan) => T, opts?: { expected?: (e: unknown) => boolean }): T;
  /** a span ended by the caller (asynchronous AI decisions) */
  startSpan(name: string, attrs: Attrs): HostSpan;
  /** called when a timer is scheduled; returns what runs when it fires (in the timer's span) */
  timer(kind: string, matchId: string, fn: () => void, follow: boolean): () => void;
  event(name: string, attrs?: Attrs, severity?: Severity): void;
  log(severity: Severity, body: string, attrs?: Attrs): void;
  /** a guest id as it may appear in logs */
  guestHash(id: string): string;
  count(metric: HostCounter, attrs?: Attrs): void;
  /** record the time since `start` (a `performance.now()` reading) */
  time(metric: HostHistogram, start: number, attrs?: Attrs): void;
}

const NOOP_SPAN: HostSpan = { setAttribute: () => undefined, end: () => undefined };

/** Observes nothing: the in-browser host and tests. */
export const noopObserver: HostObserver = {
  span: (_n, _a, fn) => fn(NOOP_SPAN),
  startSpan: () => NOOP_SPAN,
  timer: (_k, _m, fn) => fn,
  event: () => undefined,
  log: () => undefined,
  guestHash: (id) => id,
  count: () => undefined,
  time: () => undefined,
};
