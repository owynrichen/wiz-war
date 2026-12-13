// How the client reaches a match host (specs/017-offline-play): the server over a WebSocket, or the in-browser host
// over a MessageChannel (offline/localHost.ts). Both carry the same protocol as JSON text.

export interface TransportHandlers {
  onOpen(): void;
  onClose(): void;
  onMessage(data: string): void;
}

export interface Transport {
  /** send one message's JSON text (like WebSocket.send, it throws while still connecting) */
  send(data: string): void;
  readonly open: boolean;
  close(): void;
}

export interface TransportKind {
  /** connect; the handlers hear about this connection only */
  connect(h: TransportHandlers): Transport;
  /** a closed connection is retried with backoff (the server); a local one is closed on purpose */
  reconnects: boolean;
  /** the in-browser host: no telemetry or trace context on its messages */
  local: boolean;
  /** where this kind keeps its guest token and name (so offline play never replaces the online guest) */
  storageKey: string;
}

export const wsTransport: TransportKind = {
  connect(h) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = h.onOpen;
    ws.onclose = h.onClose;
    ws.onmessage = (ev) => h.onMessage(ev.data);
    return {
      send: (d) => ws.send(d),
      get open() {
        return ws.readyState === WebSocket.OPEN;
      },
      close: () => ws.close(),
    };
  },
  reconnects: true,
  local: false,
  storageKey: 'wizwar',
};
