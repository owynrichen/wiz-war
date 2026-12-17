// Background downloads: only when the user hasn't asked to save data, and in idle time.
type NetInfo = { saveData?: boolean; effectiveType?: string };
/** Background downloads are fine unless the user asked to save data or the link is 2g. */
export function prefetchAllowed(): boolean {
  const c = (navigator as Navigator & { connection?: NetInfo }).connection;
  return !c?.saveData && !/2g/.test(c?.effectiveType ?? '');
}
/** Run `fn` when the browser is idle; returns the cancel. */
export function whenIdle(fn: () => void): () => void {
  if (window.requestIdleCallback) {
    const id = window.requestIdleCallback(fn, { timeout: 3000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(fn, 500);
  return () => clearTimeout(id);
}
