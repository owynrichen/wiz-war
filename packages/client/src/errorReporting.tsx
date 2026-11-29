import { Component, type ErrorInfo, type ReactNode } from 'react';
import { t } from './i18n';
import { CLIENT_VERSION } from './version';

// Client error reports (wiz-war-lmu): uncaught errors, unhandled rejections and render errors go to
// POST /api/client-errors. No names, tokens or query strings; the server scrubs again and rate limits.

const MAX_REPORTS = 5;
const sent = new Set<string>();

export function reportError(kind: 'error' | 'unhandledrejection' | 'react', err: unknown, componentStack?: string) {
  const e = err instanceof Error ? err : null;
  const message = (e?.message ?? String(err ?? 'unknown')).slice(0, 500);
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
  try {
    void fetch('/api/client-errors', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch {
    // reporting must never throw
  }
}

export function installErrorReporting() {
  window.addEventListener('error', (ev) => reportError('error', ev.error ?? ev.message));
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
        <button onClick={() => location.reload()}>{t('app.reload')}</button>
      </div>
    );
  }
}
