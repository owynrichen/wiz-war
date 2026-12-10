import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkClientMessage, CLIENT_MESSAGE_TYPES, PROTOCOL_VERSION, SERVER_MESSAGE_TYPES, type ClientMessageType } from '@wizwar/engine';
import { applyServerMessage, clientMsg, HANDLED_SERVER_MESSAGES, type NetState } from '../src/net';

const golden = JSON.parse(readFileSync(new URL('../../server/test/fixtures/protocol/client-v3.json', import.meta.url), 'utf8')).messages as { t: string }[];

const base: NetState = {
  connected: true,
  guestId: 'g',
  name: 'N',
  look: null,
  lookChosen: false,
  serverVersion: null,
  servedClientVersion: null,
  lobby: [],
  match: null,
  seat: null,
  view: null,
  actions: [],
  error: null,
  timer: null,
  version: 0,
};

/** a sample call of every message the client can send */
const sent: Record<ClientMessageType, unknown> = {
  auth: clientMsg.auth('tok', 'Name'),
  create: clientMsg.create({ maxPlayers: 2, customCards: { code: 'ABCDEF', mode: 'addToDeck' } }),
  join: clientMsg.join('m1'),
  leave: clientMsg.leave(),
  configure: clientMsg.configure('m1', { settings: { victoryPoints: 3 } }),
  start: clientMsg.start('m1'),
  action: clientMsg.action('m1', { type: 'endMoveCast' }),
  rename: clientMsg.rename('Name'),
  look: clientMsg.look({ body: 'female', hat: 'floppy', robe: 'long', prop: 'staff', chest: 'banded' } as never),
  lang: clientMsg.lang('en'),
  ready: clientMsg.ready('m1'),
  caughtUp: clientMsg.caughtUp('m1'),
};

describe('client protocol contract (wiz-war-czh.16)', () => {
  it('every message the client builds fits the server schema', () => {
    expect(Object.keys(clientMsg).sort()).toEqual([...CLIENT_MESSAGE_TYPES].sort());
    for (const [t, m] of Object.entries(sent)) {
      expect(checkClientMessage(m), t).toBeNull();
      expect((m as { t: string }).t).toBe(t);
    }
    expect((sent.auth as { protocol: number }).protocol).toBe(PROTOCOL_VERSION);
  });

  it('builds the golden messages field for field (a changed shape must update the fixtures and maybe the version)', () => {
    for (const [t, m] of Object.entries(sent)) {
      const keys = (x: object) => Object.keys(x).sort();
      expect(
        golden.some((g) => g.t === t && JSON.stringify(keys(g).filter((k) => k !== 'traceparent')) === JSON.stringify(keys(m as object))),
        t,
      ).toBe(true);
    }
  });

  it('handles every server message type', () => {
    expect(Object.keys(HANDLED_SERVER_MESSAGES).sort()).toEqual([...SERVER_MESSAGE_TYPES].sort());
    const samples: Record<string, object> = {
      welcome: { t: 'welcome', guestId: 'g2', token: 'x', name: 'M', look: null, lookChosen: true, protocol: PROTOCOL_VERSION, minProtocol: 1 },
      lobby: { t: 'lobby', matches: [] },
      match: { t: 'match', match: { id: 'm1', seats: [] }, seat: 'p1' },
      state: { t: 'state', matchId: 'm1', view: {}, actions: [], seat: 'p1', timer: null },
      catchup: { t: 'catchup', matchId: 'm1', from: 0, views: [], missed: 2 },
      error: { t: 'error', message: 'Bad message' },
      reload: { t: 'reload', protocol: 2, message: 'reload', msg: { key: 'server.reload-for-update' } },
    };
    for (const t of SERVER_MESSAGE_TYPES) expect(applyServerMessage(base, samples[t]), t).not.toBe(base);
    expect(applyServerMessage(base, samples.reload).reloadRequired).toBe(true);
    expect(applyServerMessage(base, { ...samples.welcome, minProtocol: PROTOCOL_VERSION + 1 }).reloadRequired).toBe(true);
    expect(applyServerMessage(base, samples.welcome).reloadRequired).toBeFalsy();
  });
});
