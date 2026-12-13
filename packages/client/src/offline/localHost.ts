// The client's side of the in-browser host (specs/017-offline-play): one Web Worker per page, one MessageChannel per
// connection, the same JSON text as the WebSocket. Loaded only for offline play.
import type { Transport, TransportKind } from '../transport';
import { CLIENT_VERSION } from '../version';

let worker: Worker | null = null;
const hostWorker = () => (worker ??= new Worker(new URL('./host.worker.ts', import.meta.url), { type: 'module', name: 'wizwar-host' }));

/** Stop the in-browser host (its matches are kept in its store). */
export function stopLocalHost() {
  worker?.terminate();
  worker = null;
}

export const localTransport: TransportKind = {
  connect(h) {
    const { port1, port2 } = new MessageChannel();
    let open = false;
    port1.onmessage = (e: MessageEvent<unknown>) => {
      if (typeof e.data === 'string') return h.onMessage(e.data);
      if ((e.data as { type?: string })?.type === 'open' && !open) {
        open = true;
        h.onOpen();
      }
    };
    hostWorker().postMessage({ type: 'connect', version: CLIENT_VERSION }, [port2]);
    const t: Transport = {
      send: (d) => port1.postMessage(d),
      get open() {
        return open;
      },
      close: () => {
        if (!open) return;
        open = false;
        port1.postMessage({ type: 'close' });
        port1.close();
        h.onClose();
      },
    };
    return t;
  },
  reconnects: false,
  local: true,
  storageKey: 'wizwar.offline',
};
