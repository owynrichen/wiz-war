// Local connections to a match host (specs/017-offline-play, docs/architecture/offline.md): what the server's
// WebSocket handler does for a socket, for a client in the same browser (a MessageChannel into the host's Web
// Worker). Messages are the same JSON text as over the WebSocket, so the client handles them the same way. No rate
// limits, origins or analytics: every peer is this device's own player.
import { checkClientMessage, CLIENT_MESSAGE_TYPES, clientProtocolOk, english, m, PROTOCOL_VERSION, RuleError, type Msg } from '@wizwar/engine';
import { dispatch } from './dispatch.js';
import type { MatchHost, ServerMessage } from './matchHost.js';
import { cleanName, ValidationError } from './validate.js';

/** One local peer: `receive` takes the client's message text, `close` is its socket closing. */
export interface LocalSession {
  receive(raw: string): void;
  close(): void;
}

const KNOWN = new Set<string>(CLIENT_MESSAGE_TYPES);
const errorMsg = (msg: Msg): ServerMessage => ({ t: 'error', message: english(msg), msg });

/** Routes host messages to local peers by guest id (a guest may have several, e.g. two tabs). */
export class LocalHub {
  private peers = new Map<string, Set<(text: string) => void>>();

  /** The `send` to give the host: delivers to every peer signed in as `guestId`. */
  readonly send = (guestId: string, msg: ServerMessage) => {
    const set = this.peers.get(guestId);
    if (!set?.size) return;
    const text = JSON.stringify(msg);
    for (const deliver of set) deliver(text);
  };

  constructor(private host: () => MatchHost) {}

  /** A new peer; `deliver` gets the host's messages as JSON text. */
  connect(deliver: (text: string) => void): LocalSession {
    let guestId: string | undefined;
    const reply = (msg: ServerMessage) => deliver(JSON.stringify(msg));
    const detach = () => {
      const set = guestId ? this.peers.get(guestId) : undefined;
      set?.delete(deliver);
      if (guestId && set && !set.size) {
        this.peers.delete(guestId);
        this.host().disconnect(guestId);
      }
    };
    return {
      receive: (raw) => {
        let msg: { t?: unknown; [k: string]: unknown };
        try {
          msg = JSON.parse(raw);
        } catch {
          return reply(errorMsg(m('server.bad-message')));
        }
        if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return reply(errorMsg(m('server.bad-message')));
        const t = msg.t;
        try {
          // the same order as the server: the auth gate, then the schema (engine/src/protocol.ts) for known types
          const misfit = KNOWN.has(t) && !!checkClientMessage(msg);
          const host = this.host();
          if (t === 'auth') {
            if (misfit) return reply(errorMsg(m('server.bad-message')));
            if (!clientProtocolOk(msg.protocol)) {
              const why = m('server.reload-for-update');
              return reply({ t: 'reload', protocol: PROTOCOL_VERSION, message: english(why), msg: why });
            }
            const token = typeof msg.token === 'string' && msg.token.length <= 64 ? msg.token : undefined;
            const { guest } = host.authenticate(token, cleanName(msg.name));
            guest.protocol = typeof msg.protocol === 'number' && Number.isInteger(msg.protocol) ? msg.protocol : 1;
            if (guestId !== guest.id) detach();
            guestId = guest.id;
            if (!this.peers.has(guest.id)) this.peers.set(guest.id, new Set());
            this.peers.get(guest.id)!.add(deliver);
            host.greet(guest);
            return;
          }
          if (!guestId) return reply(errorMsg(m('server.authenticate-first')));
          if (misfit) return reply(errorMsg(m('server.bad-message')));
          if (!dispatch(host, guestId, msg as { t: string })) reply(errorMsg(m('server.unknown-message', { t })));
        } catch (e) {
          if (e instanceof RuleError || e instanceof ValidationError) reply({ t: 'error', message: e.message, ...(e.msg ? { msg: e.msg } : {}) });
          else {
            // the in-browser host: say what broke (it is this device's own code), and log it for the page's telemetry
            console.error('offline host fault', e);
            reply(errorMsg(m('server.local-fault', { detail: e instanceof Error ? e.message : String(e) })));
          }
        }
      },
      close: detach,
    };
  }
}
