import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, GameView, LegalAction, WizardLook } from '@wizwar/engine';
import { applyViewPatch, type ViewPatch } from '@wizwar/engine/src/viewPatch.js';
import { PROTOCOL_VERSION, type ClientMessage as ProtocolClientMessage, type ClientMessageType, type ServerMessageType } from '@wizwar/engine/src/protocol.js';
import type { CatchUp } from './catchUp';
import { hasLanguage, lang, langFromUrl, msgText, setLocale } from './i18n';
import { ANALYTICS_ID_KEY, setAnalyticsGuest, traceSend, wsEvent } from './telemetry';
import { noteAnswered, noteAwaiting } from './diagnostics';
import { wsTransport, type Transport, type TransportKind } from './transport';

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
  optionalRules: Partial<
    Record<'unclutteredMinds' | 'deadlyTreasures' | 'heavyItems' | 'permanentCreations' | 'treasureHunters' | 'teleportRule' | 'refillHand' | 'treasuresOnLair' | 'reattackAfterCounter', boolean>
  > & {
    minotaurCharge?: 'always' | 'never';
  };
  /** a custom card pack (specs/012-card-creator): share code and how it enters the deck */
  customCards?: { code: string; mode: 'replaceSchool' | 'addToDeck'; replaces?: string } | null;
  /** expansions on (specs/013-malefic-curses) */
  expansions?: ('malefic-curses' | 'bestial-forces' | 'classic-grimoire')[];
  /** the 9th edition deck (specs/019 §7) */
  deck?: 'ninth-edition' | null;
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
  resync: (matchId: string) => ({ t: 'resync', matchId }),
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
      if (msg.msg?.key === 'server.local-fault') console.error(msgText(msg.msg));
      return { ...s, error: msg.msg ? msgText(msg.msg) : msg.message };
    case 'reload':
      return { ...s, reloadRequired: true };
    default:
      return s;
  }
}

/** The last view the server sent this connection (protocol 5 patches apply to it, wiz-war-i3m6). */
export interface ViewBase {
  matchId: string;
  rev: number;
  view: GameView;
  actions: LegalAction[];
}

/**
 * A `state` message with its view: a full one as sent, or a patch applied to `base` (copy-on-write: what didn't
 * change stays the same objects). 'resync': the patch doesn't fit (another base, or none), ask for the full view.
 */
export function resolveState(
  base: ViewBase | null,
  msg: { matchId: string; view?: GameView; actions?: LegalAction[]; rev?: number; base?: number; patch?: ViewPatch; actionsPatch?: ViewPatch },
): { view: GameView; actions: LegalAction[]; base: ViewBase | null } | 'resync' {
  if (!msg.patch) {
    const actions = msg.actions ?? [];
    return { view: msg.view!, actions, base: typeof msg.rev === 'number' ? { matchId: msg.matchId, rev: msg.rev, view: msg.view!, actions } : null };
  }
  if (!base || base.matchId !== msg.matchId || base.rev !== msg.base || typeof msg.rev !== 'number') return 'resync';
  try {
    const view = applyViewPatch(base.view, msg.patch);
    const actions = msg.actionsPatch ? applyViewPatch(base.actions, msg.actionsPatch) : (msg.actions ?? []);
    return { view, actions, base: { matchId: msg.matchId, rev: msg.rev, view, actions } };
  } catch {
    return 'resync';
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

/**
 * The connection to a match host: the server (default) or, offline, the in-browser host (`kind`). Pass-and-play opens
 * one connection per player on the device (`slot` 1-3: each its own guest; `enabled` false: not connected).
 */
export function useNet(kind: TransportKind = wsTransport, slot = 0, enabled = true) {
  const tokenKey = slot ? `${kind.storageKey}.seat${slot}.token` : `${kind.storageKey}.token`;
  const nameKey = slot ? `${kind.storageKey}.seat${slot}.name` : `${kind.storageKey}.name`;
  // the in-browser host's messages carry no telemetry (it has no server to trace to)
  const wsEv: typeof wsEvent = kind.local ? () => null : wsEvent;
  const [st, setSt] = useState<NetState>({
    connected: false,
    guestId: null,
    serverVersion: null,
    servedClientVersion: null,
    name: localStorage.getItem(nameKey) ?? (slot ? '' : localStorage.getItem(NAME_KEY)) ?? '',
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
  const wsRef = useRef<Transport | null>(null);
  // the match we just left: late 'match'/'state' messages for it (already on their way when Leave or Back to lobby
  // was clicked) must not pull us back into it (one click is enough)
  const left = useRef<string | null>(null);
  const stRef = useRef<NetState | null>(null);
  stRef.current = st; // the latest state, for handlers outside render (leave)
  const retry = useRef(0);
  const lastMatch = useRef<string | null>(null);
  const closed = useRef(false);
  const viewBase = useRef<ViewBase | null>(null);
  const resyncAsked = useRef<number | null>(null);

  const connect = useCallback(() => {
    wsEv('connect');
    const ws: Transport = kind.connect({
      onOpen: () => {
        // the server's auth span joins the connect span's trace
        const trace = wsEv('open');
        retry.current = 0;
        setSt((s) => ({ ...s, connected: true }));
        ws.send(
          JSON.stringify({
            ...clientMsg.auth(localStorage.getItem(tokenKey) ?? undefined, localStorage.getItem(nameKey) ?? (slot ? undefined : localStorage.getItem(NAME_KEY)) ?? undefined),
            ...trace,
          }),
        );
      },
      onClose: () => {
        wsEv('close');
        noteAnswered();
        setSt((s) => ({ ...s, connected: false }));
        if (!kind.reconnects || closed.current) return;
        const delay = Math.min(10000, 500 * 2 ** retry.current++);
        setTimeout(connect, delay);
      },
      onMessage: (data) => {
        let msg = JSON.parse(data);
        if (msg.t === 'welcome') viewBase.current = null;
        if (msg.t === 'state') {
          const r = resolveState(viewBase.current, msg);
          if (r === 'resync') {
            // once per base: the full view answers every patch sent before it
            if (resyncAsked.current !== msg.base) ws.send(JSON.stringify(clientMsg.resync(msg.matchId)));
            resyncAsked.current = msg.base;
            return;
          }
          viewBase.current = r.base;
          resyncAsked.current = null;
          if (msg.patch) msg = { ...msg, view: r.view, actions: r.actions };
        }
        if (msg.t === 'state' || msg.t === 'match' || msg.t === 'error') noteAnswered();
        wsEv('message', { t: String(msg.t), serverVersion: msg.serverVersion, clientVersion: msg.clientVersion, error: msg.msg?.key ?? msg.message });
        if (left.current && ((msg.t === 'match' && msg.match?.id === left.current) || (msg.t === 'state' && msg.matchId === left.current))) return;
        if (msg.t === 'welcome' && !kind.local) setAnalyticsGuest(msg.guestId);
        if (msg.t === 'welcome' && !slot) syncLanguage(msg.lang, (lang) => ws.send(JSON.stringify(clientMsg.lang(lang))));
        // every state broadcast comes with the match summary, mostly unchanged: re-rendering the game for it would
        // delay the state right behind it (wiz-war-35n)
        const sameMatch = msg.t === 'match' && data === lastMatch.current;
        if (msg.t === 'match') lastMatch.current = data;
        if (msg.t === 'welcome') {
          localStorage.setItem(tokenKey, msg.token);
          localStorage.setItem(nameKey, msg.name);
        }
        setSt((s) => applyServerMessage(s, msg, sameMatch));
      },
    });
    wsRef.current = ws;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!enabled) return;
    closed.current = false;
    connect();
    return () => {
      closed.current = true;
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [connect, enabled]);

  const send = useCallback((msg: Record<string, unknown>) => {
    const ws = wsRef.current;
    // only messages that really go out get an interaction span (and trace context)
    if (ws?.open && AWAITS_REPLY.has(String(msg.t))) noteAwaiting();
    ws?.send(JSON.stringify(ws.open && !kind.local ? traceSend(msg as { t: string }) : msg));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const api = {
    rename: (name: string) => {
      localStorage.setItem(nameKey, name);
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
