// What a problem report needs from before it was opened (wiz-war-3e3.16): a ring buffer of recent console output,
// errors, long frames and trace ids, the session id, and where the player is. On the first screen, so kept tiny:
// scrubbing, the form and the capture load with the report chunk (report/).

export interface Line {
  t: number;
  level: string;
  body: string;
}
export interface TraceRef {
  t: number;
  kind: string;
  traceId: string;
  spanId: string;
}

const cap = <T>(a: T[], x: T, n: number) => (a.push(x), a.length > n && a.shift());
export const logs: Line[] = [];
export const errors: Line[] = [];
export const frames: { t: number; ms: number }[] = [];
export const traces: TraceRef[] = [];
/** Per page load; not stored anywhere else, so it only ties one report's lines together. */
export const sessionId = Math.random().toString(16).slice(2, 14);
export const conn = { n: 0 };
/** Where the player is: set by App, the game and the tutorial. */
export const where: { screen?: string; matchId?: string; tutorial?: { id: string; step: string }; view3d?: boolean } = {};

const text = (a: unknown[]) =>
  a
    .map((x) =>
      typeof x === 'string'
        ? x
        : x instanceof Error
          ? `${x.name}: ${x.message}`
          : (() => {
              try {
                return JSON.stringify(x);
              } catch {
                return String(x);
              }
            })(),
    )
    .join(' ')
    .slice(0, 500);

export const noteError = (body: string) => cap(errors, { t: Date.now(), level: 'ERROR', body: body.slice(0, 4000) }, 20);
export const noteFrame = (ms: number) => cap(frames, { t: Date.now(), ms: Math.round(ms) }, 100);
/** A W3C traceparent we sent: kept as a trace reference for reports. */
export function noteTrace(kind: string, tp?: string) {
  const m = tp && /^00-([0-9a-f]{32})-([0-9a-f]{16})-/.exec(tp);
  if (m) cap(traces, { t: Date.now(), kind, traceId: m[1], spanId: m[2] }, 50);
}

/** Copy console debug/log/info/warn/error into the ring (the console still gets everything). */
export function captureConsole() {
  for (const level of ['debug', 'log', 'info', 'warn', 'error'] as const) {
    const orig = console[level];
    console[level] = (...a: unknown[]) => {
      cap(logs, { t: Date.now(), level: level === 'log' ? 'INFO' : level.toUpperCase(), body: text(a) }, 200);
      orig.apply(console, a);
    };
  }
}

/** Open the report form (its own chunk). `crash`: offered after an error, so the form says so. */
export const openReport = (crash = false) => void import('./report/ReportDialog').then((m) => m.openReportDialog(crash));
