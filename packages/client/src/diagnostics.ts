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
export const where: { screen?: string; matchId?: string; tutorial?: { id: string; step: string }; view3d?: boolean; names?: () => string[] } = {};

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
// Resizing the window (wiz-war-fzqp): the canvas, its buffers and the layout are rebuilt, so frames run long for a
// moment on any device. Those frames (and a main-thread pause while a window is dragged) say nothing about the device:
// they are left out of the slow and frozen checks until RESIZE_QUIET_MS after the last resize event. Counting them used
// to offer the 2D board, and drop the 3D board's quality (a full shader recompile), in the middle of a resize.
export const RESIZE_QUIET_MS = 1500;
let quietUntil = 0;
/** The window was resized: frame and freeze checks pause until RESIZE_QUIET_MS from `now`. */
export const noteResize = (now = Date.now()) => void (quietUntil = Math.max(quietUntil, now + RESIZE_QUIET_MS));
/** Whether the window is being resized (or was within RESIZE_QUIET_MS). */
export const resizing = (now = Date.now()) => now < quietUntil;
export function noteFrame(ms: number, now = Date.now()) {
  if (resizing(now)) return;
  cap(frames, { t: now, ms: Math.round(ms) }, 100);
  if (ms >= SLOW_FRAME_MS && frames.filter((f) => f.ms >= SLOW_FRAME_MS && now - f.t <= 10_000).length >= SLOW_FRAMES) noteSlow('slow_frames');
  if (ms >= STALL_FRAME_MS && frames.filter((f) => f.ms >= STALL_FRAME_MS && now - f.t <= 10_000).length >= STALL_FRAMES) noteHang('frozen', now);
}

// Hang detection (wiz-war-4fo): a message that expects a reply got none within REPLY_MS, or the page froze (the
// main thread blocked for FREEZE_MS while visible, or STALL_FRAMES frames of STALL_FRAME_MS+ within 10 s). The app
// then offers "Report a problem", at most HANG_MAX times a page and once every HANG_EVERY_MS.
export type HangKind = 'no_reply' | 'frozen';
export const REPLY_MS = 15_000;
export const FREEZE_MS = 5_000;
const STALL_FRAME_MS = 250;
const STALL_FRAMES = 8;
export const HANG_EVERY_MS = 10 * 60_000;
export const HANG_MAX = 2;
const hang = { awaiting: 0, last: -Infinity, n: 0, fns: new Set<(k: HangKind) => void>() };
export const onHang = (f: (k: HangKind) => void) => (hang.fns.add(f), () => void hang.fns.delete(f));
// A struggling 3D board (wiz-war-iyf): a freeze, or SLOW_FRAMES frames of SLOW_FRAME_MS+ (under 15 fps) within
// 10 s. The app may then offer the 2D board (viewHint.ts); the listeners do their own rate limiting.
export type SlowKind = 'frozen' | 'slow_frames';
const SLOW_FRAME_MS = 66;
const SLOW_FRAMES = 30;
const slow = new Set<(k: SlowKind) => void>();
export const onSlow = (f: (k: SlowKind) => void) => (slow.add(f), () => void slow.delete(f));
export function noteSlow(kind: SlowKind) {
  if (resizing()) return;
  if (typeof navigator !== 'undefined' && navigator.webdriver) {
    // e2e/resize.mjs checks none is raised while the window is resized
    const g = globalThis as { __wizwarSlowSeen?: { t: number; kind: SlowKind }[] };
    (g.__wizwarSlowSeen ??= []).push({ t: Date.now(), kind });
    return;
  }
  slow.forEach((f) => f(kind));
}
/** Report a hang to the listeners, unless one was offered recently; true when it was. */
export function noteHang(kind: HangKind, now = Date.now()): boolean {
  if (kind === 'frozen' && resizing(now)) return false;
  if (kind === 'frozen') noteSlow('frozen');
  // browser automation (the e2e suites on loaded machines, software WebGL) stalls by design: no offers there
  if (hang.n >= HANG_MAX || (typeof navigator !== 'undefined' && navigator.webdriver) || now - hang.last < HANG_EVERY_MS || !hang.fns.size) return false;
  hang.n++;
  hang.last = now;
  hang.fns.forEach((f) => f(kind));
  return true;
}
/** A message that expects a reply went out (the oldest unanswered one counts). */
export const noteAwaiting = (now = Date.now()) => void (hang.awaiting ||= now);
/** A reply arrived, or the connection closed (reconnecting is shown on its own). */
export const noteAnswered = () => void (hang.awaiting = 0);
export function checkReply(now = Date.now()) {
  if (hang.awaiting && now - hang.awaiting >= REPLY_MS) {
    hang.awaiting = 0;
    noteHang('no_reply', now);
  }
}
/** Tests: forget the hang state. */
export const resetHang = () => Object.assign(hang, { awaiting: 0, last: -Infinity, n: 0 }) && hang.fns.clear();

/** A 1 s watchdog: checks for missing replies and notices a blocked main thread (not a hidden, throttled tab). */
export function watchHangs(): () => void {
  let prev = Date.now();
  let shown = 0;
  const vis = () => void (shown = Date.now());
  document.addEventListener('visibilitychange', vis);
  const resized = () => noteResize();
  addEventListener('resize', resized, { passive: true });
  visualViewport?.addEventListener('resize', resized, { passive: true });
  const h = setInterval(() => {
    const now = Date.now();
    if (document.visibilityState === 'visible' && shown < prev && now - prev - 1000 >= FREEZE_MS) noteHang('frozen', now);
    prev = now;
    checkReply(now);
  }, 1000);
  return () => {
    clearInterval(h);
    document.removeEventListener('visibilitychange', vis);
    removeEventListener('resize', resized);
    visualViewport?.removeEventListener('resize', resized);
  };
}
/** A W3C traceparent we sent: kept as a trace reference for reports, only when sampled (else Tempo never has it). */
export function noteTrace(kind: string, tp?: string) {
  const m = tp && /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/.exec(tp);
  if (m && parseInt(m[3], 16) & 1) cap(traces, { t: Date.now(), kind, traceId: m[1], spanId: m[2] }, 50);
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
