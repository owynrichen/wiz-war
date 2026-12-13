import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  checkClientMessage,
  CLIENT_MESSAGE_TYPES,
  clientProtocolOk,
  MAX_CLIENT_MESSAGE_BYTES,
  MIN_CLIENT_PROTOCOL,
  PROTOCOL_VERSION,
  SERVER_MESSAGE_TYPES,
  type ServerMessageType,
} from '@wizwar/engine';
import type { ServerMessage } from '../src/match.js';
import { startServer } from '../src/server.js';
import { wsClient } from './wsClient.js';

const fixture = (v: number) => JSON.parse(readFileSync(new URL(`./fixtures/protocol/client-v${v}.json`, import.meta.url), 'utf8')).messages as Record<string, unknown>[];

// compile-time: SERVER_MESSAGE_TYPES lists exactly the server's ServerMessage types
const serverTypes: Record<ServerMessage['t'], true> = Object.fromEntries(SERVER_MESSAGE_TYPES.map((t) => [t, true])) as Record<ServerMessageType, true>;
const _sameTypes: Record<ServerMessageType, true> = serverTypes;
void _sameTypes;

/** The structure of a value without its data: keys and kinds, two levels deep (arrays not looked into: their contents vary by game). */
function shape(v: unknown, depth = 2): unknown {
  if (Array.isArray(v)) return 'array';
  if (v && typeof v === 'object') {
    if (depth === 0) return 'object';
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, shape((v as Record<string, unknown>)[k], depth - 1)]),
    );
  }
  return v === null ? 'null' : typeof v;
}

describe('protocol schema (wiz-war-czh.16)', () => {
  it('accepts every golden client message from every still-served protocol, each under the size limit', () => {
    for (let v = MIN_CLIENT_PROTOCOL; v <= PROTOCOL_VERSION; v++) {
      const msgs = fixture(v);
      // the newest fixture covers every message; older ones every message their protocol had
      if (v === PROTOCOL_VERSION) expect(new Set(msgs.map((m) => m.t))).toEqual(new Set(CLIENT_MESSAGE_TYPES));
      else for (const m of msgs) expect(CLIENT_MESSAGE_TYPES).toContain(m.t);
      for (const m of msgs) {
        expect(checkClientMessage(m), JSON.stringify(m)).toBeNull();
        expect(JSON.stringify(m).length).toBeLessThan(MAX_CLIENT_MESSAGE_BYTES);
      }
    }
  });

  it('rejects malformed messages', () => {
    expect(checkClientMessage(null)).toBe('not an object');
    expect(checkClientMessage([])).toBe('not an object');
    expect(checkClientMessage({ t: 'nope' })).toBe('unknown type');
    expect(checkClientMessage({ t: 'toString' })).toBe('unknown type');
    expect(checkClientMessage({ t: 'join' })).toBe('missing matchId');
    expect(checkClientMessage({ t: 'join', matchId: 3 })).toBe('bad matchId');
    expect(checkClientMessage({ t: 'action', matchId: 'm', action: 'move' })).toBe('bad action');
    expect(checkClientMessage({ t: 'auth', protocol: '1' })).toBe('bad protocol');
    expect(checkClientMessage({ t: 'leave', traceparent: 1 })).toBe('bad traceparent');
  });

  it('serves clients without a version (pre-handshake builds) and refuses ones older than the minimum', () => {
    expect(clientProtocolOk(undefined)).toBe(true);
    expect(clientProtocolOk(PROTOCOL_VERSION)).toBe(true);
    expect(clientProtocolOk(MIN_CLIENT_PROTOCOL - 1)).toBe(false);
  });
});

describe('protocol over a socket (wiz-war-czh.16)', () => {
  it('the server takes every golden client message without a bad-message or unknown-message error', async () => {
    const srv = await startServer(0, { limits: { msgRate: 1000, msgBurst: 1000 } });
    try {
      const c = await wsClient(`ws://localhost:${srv.port}/ws`);
      const msgs = fixture(1);
      c.send(msgs[0]);
      expect((await c.next('welcome')).protocol).toBe(PROTOCOL_VERSION);
      c.send({ t: 'create', settings: { maxPlayers: 2 } });
      const matchId = (await c.next('match')).match.id as string;
      for (const m of msgs.slice(1)) c.send(JSON.parse(JSON.stringify(m).replaceAll('"MATCH"', JSON.stringify(matchId))));
      await c.settle(300);
      const errors = c.inbox.filter((x) => x.t === 'error').map((x) => x.msg?.key);
      expect(errors).not.toContain('server.bad-message');
      expect(errors).not.toContain('server.unknown-message');
      c.close();
    } finally {
      await srv.close();
    }
  });

  it('rejects a message that breaks the schema, and tells a too-old client to reload', async () => {
    const srv = await startServer(0);
    try {
      const c = await wsClient(`ws://localhost:${srv.port}/ws`);
      c.send({ t: 'auth', protocol: MIN_CLIENT_PROTOCOL - 1 });
      const r = await c.next('reload');
      expect(r).toMatchObject({ protocol: PROTOCOL_VERSION, msg: { key: 'server.reload-for-update' } });
      expect(c.inbox.some((x) => x.t === 'welcome')).toBe(false);
      c.send({ t: 'auth', name: 'Tester' });
      await c.next('welcome');
      c.send({ t: 'join' }, { unchecked: true });
      expect((await c.next('error')).msg.key).toBe('server.bad-message');
      c.close();
    } finally {
      await srv.close();
    }
  });

  it('server message shapes match the golden file (update it deliberately, and bump PROTOCOL_VERSION if clients must know)', async () => {
    const srv = await startServer(0, { version: 'test' });
    try {
      const c = await wsClient(`ws://localhost:${srv.port}/ws`);
      c.send({ t: 'auth', name: 'Tester', protocol: PROTOCOL_VERSION });
      const welcome = await c.next('welcome');
      const lobby = await c.next('lobby');
      c.send({ t: 'create', settings: { maxPlayers: 2 } });
      const match = await c.next('match');
      c.send({ t: 'start', matchId: match.match.id });
      const state = await c.next('state');
      // protocol 5: the next state is a patch to that one (wiz-war-i3m6)
      c.send({ t: 'ready', matchId: match.match.id });
      const statePatch = await c.next('state');
      expect(statePatch).toMatchObject({ base: state.rev, rev: state.rev + 1 });
      c.send({ t: 'start', matchId: match.match.id });
      const error = await c.next('error');
      c.send({ t: 'auth', protocol: MIN_CLIENT_PROTOCOL - 1 });
      const reload = await c.next('reload');
      c.close();
      const catchup: Extract<ServerMessage, { t: 'catchup' }> = { t: 'catchup', matchId: match.match.id, from: 0, views: [state.view], missed: 1 };
      const all: Record<ServerMessageType, unknown> = { welcome, lobby, match, state, catchup, error, reload };
      // GameView is the engine's: only its top-level keys are part of this golden file
      await expect(JSON.stringify(Object.fromEntries(Object.entries({ ...all, statePatch: { ...statePatch, timer: null } }).map(([k, v]) => [k, shape(v)])), null, 2) + '\n').toMatchFileSnapshot(
        '__golden__/protocol-server.json',
      );
    } finally {
      await srv.close();
    }
  });
});
