/**
 * The client ↔ server WebSocket protocol (wiz-war-czh.16): message names, the shape checks the server runs on
 * every incoming message, and the protocol version both sides compare at `auth`.
 *
 * Bump PROTOCOL_VERSION when a message changes in a way the other side must know about (see
 * docs/architecture/components.md#versioning); raise MIN_CLIENT_PROTOCOL only when the server can no longer serve
 * older clients: they then get a `reload` message instead of a welcome.
 */

/** this build's protocol version: clients send it in `auth`, the server in `welcome` */
export const PROTOCOL_VERSION = 6;
/** the first protocol whose clients take `state` patches (wiz-war-i3m6): older clients keep getting full views */
export const PATCH_PROTOCOL = 5;
/** the oldest client protocol the server still serves; a client that sends no version counts as 1 */
export const MIN_CLIENT_PROTOCOL = 1;
/** the server's cap on one incoming WebSocket message (after per-message deflate is undone), bytes */
export const MAX_CLIENT_MESSAGE_BYTES = 16 * 1024;

type Obj = Record<string, unknown>;
type Trace = { traceparent?: string; tracestate?: string };

/** Every client → server message. Settings, patches, actions and looks are checked further by the server. */
export type ClientMessage = Trace &
  (
    | { t: 'auth'; token?: string; name?: string; protocol?: number }
    | { t: 'create'; settings: Obj }
    | { t: 'join'; matchId: string }
    | { t: 'leave' }
    | { t: 'configure'; matchId: string; patch: Obj }
    | { t: 'start'; matchId: string }
    /** protocol 3: draft a school for your group (Custom Spellbook) */
    | { t: 'draft'; matchId: string; school: string }
    /** protocol 4: creature actions (activateCreature, creatureMove, creatureAttack, creatureTreasure, endActivation) */
    | { t: 'action'; matchId: string; action: Obj }
    | { t: 'rename'; name: string }
    | { t: 'look'; look: Obj }
    | { t: 'lang'; lang: string }
    | { t: 'ready'; matchId: string }
    | { t: 'caughtUp'; matchId: string }
    /** protocol 5: a `state` patch didn't fit this client's view (wiz-war-i3m6): send the full view again */
    | { t: 'resync'; matchId: string }
  );
export type ClientMessageType = ClientMessage['t'];

type FieldKind = 'string' | 'number' | 'object';
/** required (no `?`) and optional fields of each client message */
const CLIENT_FIELDS: Record<ClientMessageType, Record<string, FieldKind | `${FieldKind}?`>> = {
  auth: { token: 'string?', name: 'string?', protocol: 'number?' },
  create: { settings: 'object' },
  join: { matchId: 'string' },
  leave: {},
  configure: { matchId: 'string', patch: 'object' },
  start: { matchId: 'string' },
  draft: { matchId: 'string', school: 'string' },
  action: { matchId: 'string', action: 'object' },
  rename: { name: 'string' },
  look: { look: 'object' },
  lang: { lang: 'string' },
  ready: { matchId: 'string' },
  caughtUp: { matchId: 'string' },
  resync: { matchId: 'string' },
};
export const CLIENT_MESSAGE_TYPES = Object.keys(CLIENT_FIELDS) as ClientMessageType[];

/** Every server → client message type (the payloads are typed by the server's ServerMessage). */
export const SERVER_MESSAGE_TYPES = ['welcome', 'lobby', 'match', 'state', 'catchup', 'error', 'reload'] as const;
export type ServerMessageType = (typeof SERVER_MESSAGE_TYPES)[number];

const kindOf = (v: unknown): FieldKind | 'other' =>
  typeof v === 'string' ? 'string' : typeof v === 'number' && Number.isFinite(v) ? 'number' : v && typeof v === 'object' && !Array.isArray(v) ? 'object' : 'other';

/**
 * Check a parsed client message against the schema: null when it fits, else a short reason (for logs, not players).
 * Unknown fields are allowed (old and new clients may add some); `t` must be a known message type.
 */
export function checkClientMessage(msg: unknown): string | null {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return 'not an object';
  const o = msg as Obj;
  if (typeof o.t !== 'string') return 'no type';
  const fields = (CLIENT_FIELDS as Record<string, Record<string, string>>)[o.t];
  if (!Object.hasOwn(CLIENT_FIELDS, o.t) || !fields) return 'unknown type';
  for (const k of ['traceparent', 'tracestate']) if (o[k] !== undefined && typeof o[k] !== 'string') return `bad ${k}`;
  for (const [k, spec] of Object.entries(fields)) {
    const optional = spec.endsWith('?');
    const want = spec.replace('?', '');
    if (o[k] === undefined || o[k] === null) {
      if (!optional) return `missing ${k}`;
    } else if (kindOf(o[k]) !== want) return `bad ${k}`;
  }
  return null;
}

/** Whether a client that sent `protocol` in `auth` (absent: a client from before the handshake, version 1) is served. */
export function clientProtocolOk(protocol: unknown): boolean {
  const v = typeof protocol === 'number' && Number.isInteger(protocol) ? protocol : 1;
  return v >= MIN_CLIENT_PROTOCOL;
}
