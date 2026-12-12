import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, GameView, LegalAction, WizardLook } from '@wizwar/engine';
import { PROTOCOL_VERSION, type ClientMessage as ProtocolClientMessage, type ClientMessageType, type ServerMessageType } from '@wizwar/engine/src/protocol.js';
import type { CatchUp } from './catchUp';
import { hasLanguage, lang, langFromUrl, msgText, setLocale } from './i18n';
import { ANALYTICS_ID_KEY, setAnalyticsGuest, traceSend, wsEvent } from './telemetry';
import { noteAnswered, noteAwaiting } from './diagnostics';

/** The profile's language wins on a new device; a choice made here (or ?lang=) is saved to the profile. */
function syncLanguage(saved: string | null | undefined, save: (lang: string) => void) {
  if (saved && saved !== lang() && hasLanguage(saved) && !langFromUrl()) {
    setLocale(saved);
    location.reload();
  } else if (saved !== lang()) save(lang());
}

export interface SeatInfo {
  kind: 'open' | 'human' | 'ai';
  playerId: string;
  name?: string;
  style?: string;
  guestId?: string;
  connected?: boolean;
  aiTakeover?: boolean;
  /** the seat's wizard appearance (spec 002) */
  look?: WizardLook;
}

export interface MatchSettings {
  name: string;
  maxPlayers: number;
  side: 'A' | 'B';
  schools: string[] | null;
  victoryPoints: number;
  reconnectSeconds: number;
  disconnectPolicy: 'ai' | 'forfeit';
  responseSeconds: number;
  turnSeconds: number;
  aiFill: 'casual' | 'tactical' | 'competitive' | null;
  optionalRules: Partial<Record<'unclutteredMinds' | 'deadlyTreasures' | 'heavyItems' | 'permanentCreations' | 'treasureHunters' | 'teleportRule', boolean>> & { minotaurCharge?: 'always' | 'never' };
  /** a custom card pack (specs/012-card-creator): share code and how it enters the deck */
  customCards?: { code: string; mode: 'replaceSchool' | 'addToDeck'; replaces?: string } | null;
  /** expansions on (specs/013-malefic-curses) */
  expansions?: ('malefic-curses' | 'bestial-forces')[];
  /** Custom Spellbook (specs/015): each seat's group and the schools drafted so far */
  spellbook?: { groups: (0 | 1)[]; picks: { group: 0 | 1; school: string }[] } | null;
}

export interface MatchSummary {
  id: string;
  name: string;
  hostId: string;
  status: 'lobby' | 'playing' | 'finished';
  settings: MatchSettings;
  seats: SeatInfo[];
  winner: string | null;
  /** plays with a custom card pack (its cards: GET /api/matches/:id/cards) */
  custom?: { code: string; name: string; count: number; author: string; warnings: number; mode: 'replaceSchool' | 'addToDeck'; replaces?: string; hash?: string };
}

export interface NetState {
  connected: boolean;
  guestId: string | null;
  name: string;
  /** this player's wizard appearance (their choice, or their default); null until welcomed */
  look: WizardLook | null;
  lookChosen: boolean;
  serverVersion: string | null;
  /** version of the client bundle the server is serving now */
  servedClientVersion: string | null;
  lobby: MatchSummary[];
  match: MatchSummary | null;
  seat: string | null;
  view: GameView | null;
  actions: LegalAction[];
  error: string | null;
  /** clock for the decision being awaited; deadline in local time */
  timer: { playerId: string; kind: 'turn' | 'response'; deadline: number } | null;
  /** the server holds the clocks until every player's table has loaded (wiz-war-779) */
  loading?: boolean;
  /** the moves this player missed while loading or away, being replayed on the board (wiz-war-19o) */
  catchUp?: CatchUp | null;
  /** after a catch-up: how many moves were missed, and the chronicle entries after `from` are highlighted as unseen */
  missed?: { from: number; count: number } | null;
  /** the Workshop's sandbox: the chronicle entries after `from` came from the player's card (spec 016 WS-1.1) */
  highlightFrom?: number;
  /** increments whenever a new state arrives */
  version: number;
  /** the server no longer serves this client's protocol: only a reload helps (wiz-war-czh.16) */
  reloadRequired?: boolean;
}

/** Every message this client sends, built in one place so the contract tests can check them (wiz-war-czh.16). */
export const clientMsg = {
  auth: (token?: string, name?: string) => ({ t: 'auth', token, name, protocol: PROTOCOL_VERSION }),
  create: (settings: Partial<MatchSettings>) => ({ t: 'create', settings }),
  join: (matchId: string) => ({ t: 'join', matchId }),
  leave: () => ({ t: 'leave' }),
  configure: (matchId: string, patch: Record<string, unknown>) => ({ t: 'configure', matchId, patch }),
  start: (matchId: string) => ({ t: 'start', matchId }),
  draft: (matchId: string, school: string) => ({ t: 'draft', matchId, school }),
  action: (matchId: string, action: Action) => ({ t: 'action', matchId, action: action as unknown as Record<string, unknown> }),
  rename: (name: string) => ({ t: 'rename', name }),
  look: (look: WizardLook) => ({ t: 'look', look: look as unknown as Record<string, unknown> }),
  lang: (lang: string) => ({ t: 'lang', lang }),
  ready: (matchId: string) => ({ t: 'ready', matchId }),
  caughtUp: (matchId: string) => ({ t: 'caughtUp', matchId }),
} satisfies { [K in ClientMessageType]: (...a: any[]) => Extract<ProtocolClientMessage, { t: K }> };

/** Every server message type this client handles (a new server message must be added here and to applyServerMessage). */
export const HANDLED_SERVER_MESSAGES: Record<ServerMessageType, true> = { welcome: true, lobby: true, match: true, state: true, catchup: true, error: true, reload: true };

/**
 * The state after one server message. `sameMatch`: a 'match' message identical to the last one (skipped while a
 * match is shown, wiz-war-35n).
 */
export function applyServerMessage(s: NetState, msg: any, sameMatch = false, now = Date.now()): NetState {
  switch (msg.t as ServerMessageType) {
    case 'welcome':
      return {
        ...s,
        guestId: msg.guestId,
        name: msg.name,
        look: msg.look ?? s.look,
        lookChosen: !!msg.lookChosen,
        serverVersion: msg.serverVersion ?? s.serverVersion,
        servedClientVersion: msg.clientVersion ?? s.servedClientVersion,
        reloadRequired: typeof msg.minProtocol === 'number' && PROTOCOL_VERSION < msg.minProtocol ? true : s.reloadRequired,
      };
    case 'lobby':
      return {
        ...s,
        lobby: msg.matches,
        ...(s.match && !msg.matches.some((m: MatchSummary) => m.id === s.match!.id && m.seats.some((x) => x.guestId === s.guestId)) && s.match.status === 'lobby'
          ? { match: null, view: null, seat: null }
          : {}),
      };
    case 'match':
      if (sameMatch && s.match) return s;
      return { ...s, match: msg.match, seat: msg.seat };
    case 'state':
      return {
        ...s,
        view: msg.view,
        actions: msg.actions,
        seat: msg.seat,
        timer: msg.timer ? { playerId: msg.timer.playerId, kind: msg.timer.kind, deadline: now + msg.timer.remainingMs } : null,
        loading: !!msg.loading,
        version: s.version + 1,
      };
    case 'catchup':
      return { ...s, catchUp: { from: msg.from, views: msg.views, missed: msg.missed }, missed: { from: msg.from, count: msg.missed } };
    case 'error':
      return { ...s, error: msg.msg ? msgText(msg.msg) : msg.message };
    case 'reload':
      return { ...s, reloadRequired: true };
    default:
      return s;
  }
}

/** Messages the server always answers (state, match or error): no answer in 15 s offers a problem report. */
const AWAITS_REPLY = new Set(['action', 'create', 'join', 'start', 'configure']);
const TOKEN_KEY = 'wizwar.token';
const NAME_KEY = 'wizwar.name';

/** Settings → Privacy: forget this device's guest (its token and name); the next connection is a new guest. */
export function forgetGuest(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(NAME_KEY);
  localStorage.removeItem(ANALYTICS_ID_KEY);
}

/** Settings → Privacy: everything this site keeps in this browser (settings, guest, view and panel choices). */
export function clearLocalData(): void {
  localStorage.clear();
  sessionStorage.clear();
}

export function useNet() {
  const [st, setSt] = useState<NetState>({
    connected: false,
    guestId: null,
    serverVersion: null,
    servedClientVersion: null,
    name: localStorage.getItem(NAME_KEY) ?? '',
    look: null,
    lookChosen: false,
    lobby: [],
    match: null,
    seat: null,
    view: null,
    actions: [],
    error: null,
    timer: null,
    version: 0,
  });
  const wsRef = useRef<WebSocket | null>(null);
  // the match we just left: late 'match'/'state' messages for it (already on their way when Leave or Back to lobby
  // was clicked) must not pull us back into it (one click is enough)
  const left = useRef<string | null>(null);
  const stRef = useRef<NetState | null>(null);
  stRef.current = st; // the latest state, for handlers outside render (leave)
  const retry = useRef(0);
  const lastMatch = useRef<string | null>(null);

  const connect = useCallback(() => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    wsRef.current = ws;
    wsEvent('connect');
    ws.onopen = () => {
      // the server's auth span joins the connect span's trace
      const trace = wsEvent('open');
      retry.current = 0;
      setSt((s) => ({ ...s, connected: true }));
      ws.send(JSON.stringify({ ...clientMsg.auth(localStorage.getItem(TOKEN_KEY) ?? undefined, localStorage.getItem(NAME_KEY) ?? undefined), ...trace }));
    };
    ws.onclose = () => {
      wsEvent('close');
      noteAnswered();
      setSt((s) => ({ ...s, connected: false }));
      const delay = Math.min(10000, 500 * 2 ** retry.current++);
      setTimeout(connect, delay);
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.t === 'state' || msg.t === 'match' || msg.t === 'error') noteAnswered();
      wsEvent('message', { t: String(msg.t), serverVersion: msg.serverVersion, clientVersion: msg.clientVersion, error: msg.msg?.key ?? msg.message });
      if (left.current && ((msg.t === 'match' && msg.match?.id === left.current) || (msg.t === 'state' && msg.matchId === left.current))) return;
      if (msg.t === 'welcome') setAnalyticsGuest(msg.guestId);
      if (msg.t === 'welcome') syncLanguage(msg.lang, (lang) => ws.send(JSON.stringify(clientMsg.lang(lang))));
      // every state broadcast comes with the match summary, mostly unchanged: re-rendering the game for it would
      // delay the state right behind it (wiz-war-35n)
      const sameMatch = msg.t === 'match' && ev.data === lastMatch.current;
      if (msg.t === 'match') lastMatch.current = ev.data;
      if (msg.t === 'welcome') {
        localStorage.setItem(TOKEN_KEY, msg.token);
        localStorage.setItem(NAME_KEY, msg.name);
      }
      setSt((s) => applyServerMessage(s, msg, sameMatch));
    };
  }, []);

  useEffect(() => {
    connect();
    return () => {
      wsRef.current?.close();
    };
  }, [connect]);

  const send = useCallback((msg: Record<string, unknown>) => {
    const ws = wsRef.current;
    // only messages that really go out get an interaction span (and trace context)
    if (ws?.readyState === WebSocket.OPEN && AWAITS_REPLY.has(String(msg.t))) noteAwaiting();
    ws?.send(JSON.stringify(ws.readyState === WebSocket.OPEN ? traceSend(msg as { t: string }) : msg));
  }, []);

  const api = {
    rename: (name: string) => {
      localStorage.setItem(NAME_KEY, name);
      send(clientMsg.rename(name));
    },
    /** Save this player's look; the server confirms with a new welcome (or replies with an error). */
    setLook: (look: WizardLook) => send(clientMsg.look(look)),
    setLang: (lang: string) => send(clientMsg.lang(lang)),
    create: (settings: Partial<MatchSettings>) => {
      left.current = null;
      send(clientMsg.create(settings));
    },
    join: (matchId: string) => {
      left.current = null;
      send(clientMsg.join(matchId));
    },
    leave: () => {
      left.current = stRef.current?.match?.id ?? null;
      send(clientMsg.leave());
      setSt((s) => ({ ...s, match: null, view: null, seat: null, actions: [] }));
    },
    configure: (matchId: string, patch: Record<string, unknown>) => send(clientMsg.configure(matchId, patch)),
    start: (matchId: string) => send(clientMsg.start(matchId)),
    draft: (matchId: string, school: string) => send(clientMsg.draft(matchId, school)),
    /** this client's table is ready: the server may start the clocks */
    ready: (matchId: string) => send(clientMsg.ready(matchId)),
    /** the catch-up replay ended or was skipped: the server runs this player's clock again */
    caughtUp: (matchId: string) => {
      setSt((s) => ({ ...s, catchUp: null }));
      send(clientMsg.caughtUp(matchId));
    },
    /** stop highlighting the moves missed */
    clearMissed: () => setSt((s) => ({ ...s, missed: null })),
    act: (action: Action) => {
      setSt((s) => ({ ...s, error: null, missed: null }));
      if (st.match) send(clientMsg.action(st.match.id, action));
    },
    clearError: () => setSt((s) => ({ ...s, error: null })),
  };
  return { st, api };
}
