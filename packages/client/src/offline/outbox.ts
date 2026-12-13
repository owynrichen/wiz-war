// The outbox (specs/017-offline-play): problem reports, telemetry and shared game results made without a network wait in IndexedDB
// (`outbox`) and are sent when the device is back online. Capped in size and age so it never grows without bound.
import { dbDelete, dbEntries, dbPut } from './db';

export type OutboxKind = 'report' | 'telemetry' | 'result';

export interface OutboxItem {
  kind: OutboxKind;
  path: string;
  /** the request body as sent (JSON text) */
  body: string;
  /** sent with the guest's current token (read when it goes out: tokens rotate, and none is stored here) */
  auth?: boolean;
  createdAt: number;
}

/** Items older than this are dropped unsent. */
export const OUTBOX_TTL_MS = 7 * 86_400_000;
/** Total body size kept (reports with screenshots are the big ones); the oldest telemetry goes first. */
export const OUTBOX_MAX_BYTES = 8 * 1024 * 1024;
const MAX_ITEMS = 300;

/** Keep a request for later. */
export async function enqueue(kind: OutboxKind, path: string, body: string | Uint8Array, auth = false): Promise<void> {
  const text = typeof body === 'string' ? body : new TextDecoder().decode(body);
  await dbPut('outbox', { kind, path, body: text, ...(auth ? { auth } : {}), createdAt: Date.now() } satisfies OutboxItem);
  await trim();
}

/** Drop expired items, then the oldest telemetry (then the oldest reports) until under the caps. */
async function trim(now = Date.now()) {
  const items = await dbEntries<OutboxItem>('outbox');
  let bytes = 0;
  const keep: [IDBValidKey, OutboxItem][] = [];
  for (const [k, v] of items) {
    if (now - v.createdAt > OUTBOX_TTL_MS) await dbDelete('outbox', k);
    else {
      keep.push([k, v]);
      bytes += v.body.length;
    }
  }
  const order = [...keep.filter(([, v]) => v.kind === 'telemetry'), ...keep.filter(([, v]) => v.kind === 'result'), ...keep.filter(([, v]) => v.kind === 'report')];
  let n = keep.length;
  for (const [k, v] of order) {
    if (bytes <= OUTBOX_MAX_BYTES && n <= MAX_ITEMS) break;
    await dbDelete('outbox', k);
    bytes -= v.body.length;
    n--;
  }
}

let flushing: Promise<number> | null = null;

/** Send what waits, oldest first; stops at the first network failure. Returns how many were sent. */
export function flushOutbox(): Promise<number> {
  return (flushing ??= (async () => {
    let sent = 0;
    try {
      await trim();
      for (const [k, v] of await dbEntries<OutboxItem>('outbox')) {
        let r: Response;
        try {
          const token = v.auth ? localStorage.getItem('wizwar.token') : null;
          r = await fetch(v.path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: v.body });
        } catch {
          break;
        }
        // sent, or refused for good (a 4xx other than "slow down"): either way it leaves the outbox
        if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 429)) {
          await dbDelete('outbox', k);
          if (r.ok) sent++;
        } else break;
      }
    } finally {
      flushing = null;
    }
    return sent;
  })());
}

/** Flush now and whenever the device comes back online. */
export function installOutbox() {
  window.addEventListener('online', () => void flushOutbox());
  if (navigator.onLine) void flushOutbox();
}
