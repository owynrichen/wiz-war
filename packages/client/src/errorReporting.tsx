import { Component, type ErrorInfo, type ReactNode } from 'react';
import { t } from './i18n';
import { CLIENT_VERSION } from './version';
import { noteError, openReport } from './diagnostics';

// Client error reports (wiz-war-lmu): uncaught errors, unhandled rejections and render errors go to
// POST /api/client-errors. No names, tokens or query strings; the server scrubs again and rate limits.

const MAX_REPORTS = 5;
const sent = new Set<string>();

/** POST a JSON body to a same-origin endpoint without ever throwing: `sendBeacon` while the page is being hidden
 * (it survives unload), else `fetch` with keepalive. Shared by error reports and the telemetry relay. */
export function postJson(path: string, body: string | Uint8Array): Promise<boolean> {
  try {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && navigator.sendBeacon) {
      return Promise.resolve(navigator.sendBeacon(path, new Blob([body as BlobPart], { type: 'application/json' })));
    }
    const send = (keepalive: boolean) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body as BodyInit, keepalive });
    // keepalive requests share a 64 KiB in-flight quota per page (Chromium refuses the rest): a large trace batch in
    // flight would drop the metrics sent with it, so a refused one is sent again as an ordinary request (wiz-war-tf97)
    return send(true)
      .catch(() => send(false))
      .then(
        (r) => r.ok,
        () => {
          // no network (offline play, specs/017-offline-play): telemetry waits in the outbox
          if (!navigator.onLine && path.startsWith('/api/telemetry/')) void import('./offline/outbox').then((m) => m.enqueue('telemetry', path, body)).catch(() => undefined);
          return false;
        },
      );
  } catch {
    // reporting must never throw
    return Promise.resolve(false);
  }
}

export function reportError(kind: 'error' | 'unhandledrejection' | 'react', err: unknown, componentStack?: string) {
  const e = err instanceof Error ? err : null;
  const message = (e?.message ?? String(err ?? 'unknown')).slice(0, 500);
  noteError(`${kind}: ${e?.stack ?? message}`);
  const key = `${kind}:${message}`;
  if (sent.has(key) || sent.size >= MAX_REPORTS) return;
  sent.add(key);
  const body = JSON.stringify({
    kind,
    type: e?.name ?? typeof err,
    message,
    stack: e?.stack?.slice(0, 4000),
    componentStack: componentStack?.slice(0, 2000),
    path: location.pathname,
    version: CLIENT_VERSION,
  });
  void postJson('/api/client-errors', body);
}

export function installErrorReporting() {
  // WebKit raises the benign "ResizeObserver loop" notice as an error event: not a crash (wiz-war-6rm)
  window.addEventListener('error', (ev) => !/^ResizeObserver loop/.test(String(ev.message)) && reportError('error', ev.error ?? ev.message));
  window.addEventListener('unhandledrejection', (ev) => reportError('unhandledrejection', ev.reason));
}

/** Top-level boundary: reports render errors and offers a reload instead of a blank page. */
export class ReportingBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError('react', error, info.componentStack ?? undefined);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="center" role="alert">
        <p>{t('app.crashed')}</p>
        <button onClick={() => location.reload()}>{t('app.reload')}</button> <button onClick={() => openReport(true)}>{t('report.open')}</button>
      </div>
    );
  }
}
