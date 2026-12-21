// Input validation and abuse limits for the public WebSocket/HTTP surface.
export { ValidationError, validateTarget, validateAction, cleanName } from '@wizwar/host';

/** Token bucket: `rate` tokens per second, up to `burst`. */
export class TokenBucket {
  private tokens: number;
  private last: number;
  constructor(
    private rate: number,
    private burst: number,
    private now: () => number = Date.now,
  ) {
    this.tokens = burst;
    this.last = now();
  }
  take(n = 1): boolean {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + ((t - this.last) / 1000) * this.rate);
    this.last = t;
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }
}

/** Fixed-window counter per key (e.g. new guests per IP per minute). */
export class WindowCounter {
  private hits = new Map<string, { start: number; count: number }>();
  constructor(
    private limit: number,
    private windowMs: number,
    private now: () => number = Date.now,
  ) {}
  hit(key: string): boolean {
    const t = this.now();
    const h = this.hits.get(key);
    if (!h || t - h.start >= this.windowMs) {
      this.hits.set(key, { start: t, count: 1 });
      if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (t - v.start >= this.windowMs) this.hits.delete(k);
      return true;
    }
    h.count++;
    return h.count <= this.limit;
  }
  /** Whether `key` has used up its window, without counting a hit. */
  blocked(key: string): boolean {
    const h = this.hits.get(key);
    return !!h && this.now() - h.start < this.windowMs && h.count >= this.limit;
  }
}

/** The page's own origin only (the client talks to /ws and /api on its host; telemetry goes through the server). `wss`
 * is spelled out for the same host because older browsers don't count `'self'` for WebSockets. */
export function csp(host?: string): string {
  const h = host && /^[A-Za-z0-9.-]+(:\d{1,5})?$|^\[[0-9a-f:]+\](:\d{1,5})?$/i.test(host) ? host : '';
  const connect = ["'self'", 'blob:', ...(h ? [`wss://${h}`, `ws://${h}`] : [])].join(' ');
  return `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; connect-src ${connect}; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`;
}

export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': csp(),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/** Allow same-host origins plus an explicit allowlist. Non-browser clients send no Origin. */
export function originAllowed(origin: string | undefined, host: string | undefined, allowlist: string[]): boolean {
  if (!origin) return true;
  if (allowlist.includes(origin)) return true;
  try {
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}
