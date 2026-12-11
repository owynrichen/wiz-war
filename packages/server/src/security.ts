import { english, type Msg, type Text } from '@wizwar/engine';
// Input validation and abuse limits for the public WebSocket/HTTP surface.

const DIRS = new Set(['N', 'E', 'S', 'W']);
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Malformed or disallowed input: `message` in English, `msg` (when keyed) for the player's language. */
export class ValidationError extends Error {
  msg?: Msg;
  constructor(text: Text) {
    super(english(text));
    if (typeof text !== 'string') this.msg = text;
  }
}

function fail(msg: string): never {
  throw new ValidationError(msg);
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function id(v: unknown, what: string): string {
  if (typeof v !== 'string' || !ID.test(v)) fail(`Invalid ${what}`);
  return v;
}

function optId(v: unknown, what: string): string | undefined {
  return v === undefined || v === null ? undefined : id(v, what);
}

function idList(v: unknown, what: string, max = 10): string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max) fail(`Invalid ${what}`);
  return v.map((x) => id(x, what));
}

function int(v: unknown, what: string, min = 0, max = 1000): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) fail(`Invalid ${what}`);
  return v;
}

function pos(v: unknown) {
  if (!isObj(v)) fail('Invalid position');
  return { x: int(v.x, 'position', 0, 99), y: int(v.y, 'position', 0, 99) };
}

const EDGE = /^[hv]:\d{1,2},\d{1,2}$/;

export function validateTarget(v: unknown): Record<string, unknown> {
  if (!isObj(v)) fail('Invalid target');
  switch (v.kind) {
    case 'none':
    case 'self':
      return { kind: v.kind };
    case 'wizard':
      return { kind: 'wizard', playerId: id(v.playerId, 'target') };
    case 'square':
      return { kind: 'square', pos: pos(v.pos) };
    case 'edge':
      if (typeof v.key !== 'string' || !EDGE.test(v.key)) fail('Invalid target');
      return { kind: 'edge', key: v.key };
    case 'object':
      return { kind: 'object', objectId: id(v.objectId, 'target') };
    case 'spell':
      return { kind: 'spell', frameId: id(v.frameId, 'target') };
    case 'effect':
      return { kind: 'effect', effectId: id(v.effectId, 'target') };
    case 'treasure':
      return { kind: 'treasure', treasureId: id(v.treasureId, 'target') };
    case 'sector':
      return { kind: 'sector', index: int(v.index, 'target', 0, 3) };
    case 'card':
      return { kind: 'card', cardId: id(v.cardId, 'target') };
    case 'creature':
      return { kind: 'creature', creatureId: id(v.creatureId, 'target') };
    default:
      fail('Invalid target');
  }
}

/** Card parameters are small JSON values; reject anything large or deeply nested. */
function params(v: unknown): Record<string, unknown> | undefined {
  if (v === undefined || v === null) return undefined;
  if (!isObj(v)) fail('Invalid params');
  const json = JSON.stringify(v);
  if (json.length > 2000) fail('Invalid params');
  const depth = (x: unknown, d: number): number => (d > 4 ? d : isObj(x) || Array.isArray(x) ? Math.max(d, ...Object.values(x as object).map((y) => depth(y, d + 1))) : d);
  if (depth(v, 0) > 4) fail('Invalid params');
  return v;
}

/** Validate and normalise an engine Action coming from a client. */
export function validateAction(v: unknown): Record<string, unknown> {
  if (!isObj(v)) fail('Invalid action');
  switch (v.type) {
    case 'move':
      if (typeof v.dir !== 'string' || !DIRS.has(v.dir)) fail('Invalid direction');
      return { type: 'move', dir: v.dir };
    case 'boost':
      return { type: 'boost', cardId: id(v.cardId, 'card') };
    case 'pickUp':
      return { type: 'pickUp', objectId: optId(v.objectId, 'object'), treasureId: optId(v.treasureId, 'treasure'), ...(v.all === true ? { all: true } : {}) };
    case 'holdDoor':
      if (typeof v.key !== 'string' || !EDGE.test(v.key)) fail('Invalid door');
      return { type: 'holdDoor', key: v.key, hold: v.hold === true };
    case 'drop':
      return { type: 'drop', cardId: optId(v.cardId, 'card'), treasure: v.treasure === true };
    case 'punch':
      return { type: 'punch', target: validateTarget(v.target) };
    case 'cast': {
      let modifiers: unknown;
      if (v.modifiers !== undefined) {
        if (!Array.isArray(v.modifiers) || v.modifiers.length > 3) fail('Invalid modifiers');
        modifiers = v.modifiers.map((m) => {
          if (!isObj(m)) fail('Invalid modifiers');
          return { cardId: id(m.cardId, 'card'), ...(m.pos !== undefined ? { pos: pos(m.pos) } : {}) };
        });
      }
      return {
        type: 'cast',
        cardId: id(v.cardId, 'card'),
        target: validateTarget(v.target),
        energyCardIds: idList(v.energyCardIds, 'energy card', 2),
        ...(modifiers ? { modifiers } : {}),
        ...(params(v.params) ? { params: v.params } : {}),
        ...(v.via !== undefined ? { via: id(v.via, 'creature') } : {}),
      };
    }
    // Bestial Forces creatures (protocol 4)
    case 'activateCreature':
      return { type: 'activateCreature', creatureId: id(v.creatureId, 'creature') };
    case 'creatureMove':
      if (v.dir !== undefined && (typeof v.dir !== 'string' || !DIRS.has(v.dir))) fail('Invalid direction');
      return { type: 'creatureMove', creatureId: id(v.creatureId, 'creature'), ...(v.dir !== undefined ? { dir: v.dir } : {}), ...(v.to !== undefined ? { to: pos(v.to) } : {}) };
    case 'creatureAttack':
      return {
        type: 'creatureAttack',
        creatureId: id(v.creatureId, 'creature'),
        attack: int(v.attack, 'attack', 0, 3),
        target: validateTarget(v.target),
        ...(params(v.params) ? { params: v.params } : {}),
      };
    case 'creatureTreasure':
      if (v.op !== 'pickUp' && v.op !== 'drop') fail('Invalid action');
      return { type: 'creatureTreasure', creatureId: id(v.creatureId, 'creature'), op: v.op };
    case 'endActivation':
      return { type: 'endActivation' };
    case 'useItem':
      return {
        type: 'useItem',
        cardId: id(v.cardId, 'card'),
        target: validateTarget(v.target),
        energyCardIds: idList(v.energyCardIds, 'energy card', 2),
        ...(params(v.params) ? { params: v.params } : {}),
      };
    case 'endEffect':
      return { type: 'endEffect', effectId: id(v.effectId, 'effect') };
    case 'endMoveCast':
    case 'concede':
      return { type: v.type };
    case 'discard':
      return { type: 'discard', cardIds: idList(v.cardIds, 'card', 30) };
    case 'draw':
      return { type: 'draw', count: int(v.count, 'count', 0, 10) };
    case 'respond':
      return {
        type: 'respond',
        cardId: optId(v.cardId, 'card') ?? null,
        ...(v.target !== undefined ? { target: validateTarget(v.target) } : {}),
        energyCardIds: idList(v.energyCardIds, 'energy card', 2),
        ...(params(v.params) ? { params: v.params } : {}),
      };
    case 'choose':
      return {
        type: 'choose',
        optionIds: (() => {
          if (!Array.isArray(v.optionIds) || v.optionIds.length > 30) fail('Invalid choice');
          return v.optionIds.map((o) => {
            if (typeof o !== 'string' || o.length > 64) fail('Invalid choice');
            return o;
          });
        })(),
      };
    default:
      fail('Unknown action');
  }
}

/** Display names: printable, trimmed, at most 24 characters. */
export function cleanName(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '')
    .trim()
    .slice(0, 24);
  return s || undefined;
}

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
}

export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' blob: ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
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
