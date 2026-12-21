// The match host (specs/017-offline-play, docs/architecture/offline.md): lobby, seats and settings, the engine calls,
// timers, AI seats and take-over, catch-up and replays, guests and their tokens. It has no Node or browser imports:
// the server (packages/server/src/match.ts) and the in-browser host (a Web Worker) inject a clock, an AI pool, a
// store, card packs and an observer.
import {
  m as msg,
  applyActionMut,
  defaultChest,
  defaultLook,
  isValidLook,
  listActions,
  sanitizeLook,
  newGame,
  RuleError,
  SELECTABLE_SCHOOLS,
  EXPANSION_IDS,
  selectableSchools,
  type ExpansionId,
  viewFor,
  copyState,
  type Action,
  type GameState,
  type GameView,
  type LegalAction,
  type MatchConfig,
  type OptionalRules,
  type ReplayRecord,
  type Scenario,
  type WizardLook,
  type Msg,
  RULES_VERSION,
  PROTOCOL_VERSION,
  MIN_CLIENT_PROTOCOL,
  PATCH_PROTOCOL,
  diffView,
  type ViewPatch,
  CARD_DEFS,
  installCustomCards,
  powerWarning,
  releaseCustomCards,
  scopePack,
  type CustomCardsConfig,
  type CustomPack,
} from '@wizwar/engine';
import { chooseAction, draftSchool, type AIStyle } from '@wizwar/ai';
import { ATTR, EVT, noopObserver, type HostObserver } from './observer.js';
import { STORE_VERSION, type MatchStore, type StoredMatch } from './store.js';
import { ValidationError } from './validate.js';

/** A published card pack's share code. */
export const CODE_RE = /^WW-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

/** Published card packs (the server's PackStore; the browser's cached packs). */
export interface HostPacks {
  get(code: string, use?: boolean): (CustomPack & { code: string; author: { name: string; aid: string }; createdAt: number; warnings: unknown }) | null;
  record(code: string): { hash: string } | undefined;
  usedBy(code: string, matchId: string): void;
}

/** AI decisions off the host's thread (the server's worker_threads pool; a Web Worker in the browser). */
export interface HostAiPool {
  decide(req: {
    matchId: string;
    state: GameState;
    playerId: string;
    style: AIStyle;
    seed: number;
    budgetMs?: number;
    live?: () => boolean;
  }): Promise<{ action: Action | null; where: string; cancelled?: boolean }>;
  cancel(matchId: string): void;
}

const randomUUID = () => crypto.randomUUID();

/** Who an action came from (metrics and spans). */
type ActionSource = 'human' | 'ai' | 'timeout' | 'system';
const isUserError = (e: unknown) => e instanceof RuleError || e instanceof ValidationError;
const storeAttrs = (operation: string, collection: string) => ({ 'db.system.name': 'wizwar.json_files', 'db.operation.name': operation, 'db.collection.name': collection });

export type Seat = { kind: 'open' } | { kind: 'human'; guestId: string; name: string; connected: boolean; aiTakeover: boolean; look?: WizardLook } | { kind: 'ai'; style: AIStyle; name: string };

export interface MatchSettings {
  name: string;
  maxPlayers: number;
  side: 'A' | 'B';
  schools: string[] | null;
  victoryPoints: number;
  /** seconds a disconnected player has to come back */
  reconnectSeconds: number;
  /** what happens after the reconnect window: AI takes over or the wizard forfeits */
  disconnectPolicy: 'ai' | 'forfeit';
  /** seconds a human has to answer a prompt (counter spell, discard, choice) before it is auto-resolved */
  responseSeconds: number;
  /** seconds a human has for a whole turn before it is ended for them (0 = no limit) */
  turnSeconds: number;
  /** fill open seats with AI when the match starts */
  aiFill: AIStyle | null;
  /** optional rules from the rulebook */
  optionalRules: OptionalRules;
  /** expansions on (specs/013-malefic-curses); absent or empty: the base game */
  expansions?: ExpansionId[];
  /** Custom Spellbook optional rule (specs/015): each seat's group (0: White Cantrip, 1: Black Cantrip) and the
   * schools drafted so far, in order (the groups alternate, group 0 first, three each) */
  spellbook?: SpellbookSettings | null;
  /** the 9th edition deck (specs/019 §7): one shared fixed deck instead of the schools; it brings the Classic
   * Grimoire's code and replaces school choice, expansions and Custom Spellbook */
  deck?: 'ninth-edition' | null;
  /** a published card pack (specs/012-card-creator): its share code and how it enters the deck (the host's choice) */
  customCards?: { code: string; mode: 'replaceSchool' | 'addToDeck'; replaces?: string } | null;
  /** the post-deploy smoke test's match (scripts/smoke-deploy.mjs): never stored, listed or recorded in analytics;
   * it and its guest are purged when it ends */
  smoke?: true;
}

export interface Match {
  id: string;
  hostId: string;
  status: 'lobby' | 'playing' | 'finished';
  settings: MatchSettings;
  seats: Seat[];
  state: GameState | null;
  createdAt: number;
  spectators: Set<string>;
  /** the pack's cards with ids scoped to this match, embedded in its config (so replays need nothing else) */
  custom?: CustomCardsConfig | null;
  /** when the match finished (its custom cards are released an hour later); not persisted */
  finishedAt?: number;
  /** seed and accepted actions: with the deterministic engine these rebuild `state` */
  seed: string | number | null;
  actions: { playerId: string; action: Action }[];
  /** clock for the decision currently awaited from a human */
  timer?: TimerInfo | null;
  /** the active player's turn clock, kept while other players answer prompts */
  turnClock?: TimerInfo | null;
  /** consecutive timeouts per player (reset when they act themselves) */
  timeouts?: Record<string, number>;
  /** address the match was created from (AI match limits, wiz-war-39c); not persisted */
  hostIp?: string;
  /** when play began (match length in wizwar.match.ended); not persisted */
  startedAt?: number;
  /** guests whose client reports its table is ready (wiz-war-779); not persisted */
  ready?: Set<string>;
  /** the clocks wait for loading clients until this time; not persisted */
  loadUntil?: number;
  /** true while the clock is held for a loading client */
  loading?: boolean;
  /** multiplayer: what each absent or loading player last saw (state copy and action count), for their catch-up
   * replay (wiz-war-19o); not persisted */
  behind?: Map<string, { state: GameState; at: number }>;
  /** players watching their catch-up replay: their own clock waits (bounded by CATCH_UP_LIMIT_MS) */
  catchingUp?: Set<string>;
}

export interface TimerInfo {
  playerId: string;
  kind: 'turn' | 'response';
  deadline: number;
  /** turn number the clock belongs to (turn clocks don't reset within a turn) */
  turn: number;
  /** time left while the clock is held for a loading client */
  heldMs?: number;
}

/** Longest the clocks wait for a seated player's table to finish loading. */
export const LOAD_TIMEOUT_MS = 60_000;

/** Longest a player's own clock waits while they watch the catch-up replay of what they missed. */
export const CATCH_UP_LIMIT_MS = 30_000;
/** Most moves a catch-up replays one by one (earlier ones are folded into its first view). */
export const CATCH_UP_MAX_VIEWS = 40;

/** Consecutive timeouts before a player is treated as away (disconnect policy applies). */
export const MAX_TIMEOUTS = 3;
/** spectators per match: each is sent its own view of every move */
export const MAX_SPECTATORS = 40;
/** how often a plain resume saves the guest list for its `lastSeen`, ms */
const LAST_SEEN_SAVE_MS = 60_000;

/** A finished match's custom cards stay in the engine's card table this long (ms). */
export const CUSTOM_IDLE_MS = 3_600_000;

export interface MatchSummary {
  id: string;
  name: string;
  /** only for players seated in the match (wiz-war-qw5) */
  hostId?: string;
  status: Match['status'];
  settings: MatchSettings;
  seats: (Seat & { playerId: string })[];
  winner: string | null;
  /** the match plays with a custom card pack: what joining players see before they join (the cards themselves:
   * GET /api/matches/:id/cards) */
  custom?: { code: string; name: string; count: number; author: string; warnings: number; mode: 'replaceSchool' | 'addToDeck'; replaces?: string; hash?: string };
}

export type ServerMessage =
  | {
      t: 'welcome';
      guestId: string;
      token: string;
      name: string;
      look: WizardLook;
      lookChosen: boolean;
      lang?: string | null;
      serverVersion?: string;
      clientVersion?: string | null;
      protocol?: number;
      minProtocol?: number;
    }
  | { t: 'lobby'; matches: MatchSummary[] }
  | { t: 'match'; match: MatchSummary; seat: string | null }
  | ({ t: 'state'; matchId: string; seat: string | null; timer: { playerId: string; kind: 'turn' | 'response'; remainingMs: number } | null; loading?: boolean } & (
      | { view: GameView; actions: LegalAction[]; rev?: number }
      /** protocol 5 (wiz-war-i3m6): what changed since the view numbered `base` this client was sent (this one is
       * `rev`), and the legal actions, or a patch to the last list */
      | ({ base: number; rev: number; patch: ViewPatch } & ({ actions: LegalAction[] } | { actionsPatch: ViewPatch }))
    ))
  | { t: 'catchup'; matchId: string; from: number; views: GameView[]; missed: number }
  | { t: 'error'; message: string; msg?: Msg }
  /** the client's protocol is too old for this server: it must reload (wiz-war-czh.16) */
  | { t: 'reload'; protocol: number; message: string; msg: Msg };

export interface Guest {
  id: string;
  token: string;
  name: string;
  /** chosen wizard appearance (spec 002); absent until the guest chooses */
  look?: WizardLook;
  /** chosen interface language (specs/005 FR-005); absent until the guest chooses */
  lang?: string;
  matchId: string | null;
  lastSeen?: number;
  /** when lastSeen was last written to the store (not itself stored) */
  lastSeenSaved?: number;
  /** when `token` was issued (rotation, wiz-war-aiv) */
  tokenIssuedAt?: number;
  /** the token before the last rotation, accepted until `prevTokenUntil` (other tabs, reconnect races) */
  prevToken?: string;
  prevTokenUntil?: number;
  /** protocol version the guest's client sent in `auth` (in memory only; absent: 1) */
  protocol?: number;
}

/** Result of presenting a token: a known guest, or a new one because the token was missing, unknown or expired. */
export interface AuthResult {
  guest: Guest;
  status: 'ok' | 'rotated' | 'new' | 'unknown' | 'expired';
}

const DAY_MS = 86_400_000;
/** per-decision search budget for the AI (it blocks the event loop; see docs/architecture/ai.md, Performance) */
const AI_BUDGET_MS = 250;

const AI_NAMES = ['Mordrax', 'Zephyria', 'Grimbald', 'Ostara', 'Quill', 'Vesper', 'Thorne', 'Ysolde'];

export const DEFAULT_SETTINGS: MatchSettings = {
  name: 'Wiz-War',
  maxPlayers: 4,
  side: 'A',
  schools: null,
  victoryPoints: 2,
  reconnectSeconds: 60,
  disconnectPolicy: 'ai',
  responseSeconds: 30,
  turnSeconds: 120,
  aiFill: 'tactical',
  optionalRules: {},
};

export interface HostOptions {
  send: (guestId: string, msg: ServerMessage) => void;
  /** delay before an AI acts, ms */
  aiDelay?: number;
  /** schedule (setTimeout-compatible); injectable for tests */
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (h: unknown) => void;
  /** persistence; matches are restored from it on construction */
  store?: MatchStore;
  /** gameplay analytics: told about every finished match (wiz-war-zkq) */
  analytics?: { recordMatch(rec: StoredMatch): unknown };
  /** clock (injectable for tests) */
  now?: () => number;
  /** longest the clocks wait for loading clients, ms (default LOAD_TIMEOUT_MS) */
  loadTimeoutMs?: number;
  /** longest a player's clock waits for their catch-up replay, ms (default CATCH_UP_LIMIT_MS) */
  catchUpLimitMs?: number;
  /** server version reported to clients */
  version?: string;
  /** version of the client bundle the server currently serves */
  clientVersion?: () => string | null;
  /** maximum matches in lobby or play at once */
  maxOpenMatches?: number;
  /** spectators per match (default MAX_SPECTATORS) */
  maxSpectators?: number;
  /** whether a guest has a live connection: lobby lists go only to those (default: everyone) */
  isOnline?: (guestId: string) => boolean;
  /** lobby broadcasts within this many ms are sent once, at its end (default 0: at once). Each one lists every
   * match for every lobby guest, so a join/leave flood would otherwise be a CPU amplifier (security review 2026-12-17) */
  lobbyCoalesceMs?: number;
  /** a token not used for this long stops working (default 30 days) */
  tokenTtlMs?: number;
  /** tokens older than this are replaced on the next sign-in (default 1 day) */
  tokenRotateMs?: number;
  /** how long the previous token keeps working after a rotation (default 10 minutes) */
  tokenGraceMs?: number;
  /** matches with AI seats in play at once, per host guest and per creating address (wiz-war-39c) */
  /** the in-browser host: nobody else can sit at an open seat, so one still open at the start is played by the AI */
  openSeatsAreAi?: boolean;
  aiMatchesPerGuest?: number;
  aiMatchesPerIp?: number;
  /** AI decisions for AI seats run in this worker pool, off the event loop (wiz-war-x0f.5); without it they run inline */
  aiPool?: HostAiPool;
  /** published card packs (specs/012-card-creator); without it the custom-cards option is refused */
  packs?: HostPacks;
  /** spans, events, logs and metrics (default: none) */
  observer?: HostObserver;
}

/** A seat's wizard look (spec 002): the player's choice, or for AI a stable look for this match and seat. */
function seatLook(matchId: string, s: Seat, i: number): WizardLook | undefined {
  if (s.kind === 'human') return s.look;
  if (s.kind === 'ai') return defaultLook(`${matchId}:${i}`);
  return undefined;
}

/** Engine config for a match (same in start, restore, replay and analytics). */
export function matchConfig(matchId: string, settings: MatchSettings, seats: Seat[], seed: string | number, custom?: CustomCardsConfig | null): MatchConfig {
  // E2E_SCENARIO (tests only, never set in production): a fixed seed and starting position for every match
  const e2e = e2eScenario() ? (JSON.parse(e2eScenario()!) as { seed?: string | number; scenario?: Scenario; victoryPoints?: number }) : null;
  return {
    ...(e2e?.scenario ? { scenario: e2e.scenario } : {}),
    seed: e2e?.seed ?? seed,
    side: settings.side,
    schools: settings.schools ?? undefined,
    victoryPoints: e2e?.victoryPoints ?? settings.victoryPoints,
    options: settings.optionalRules ?? {},
    ...(settings.deck ? { deck: settings.deck, expansions: ['classic-grimoire' as const] } : settings.expansions?.length ? { expansions: [...settings.expansions] } : {}),
    players: seats.map((s, i) => {
      const look = seatLook(matchId, s, i);
      return { id: `s${i}`, name: s.kind === 'open' ? '?' : s.name, ...(look ? { look } : {}) };
    }),
    ...(custom ? { customCards: custom } : {}),
    ...(settings.spellbook && !settings.deck ? { spellbooks: spellbooksFor(settings.spellbook, seats) } : {}),
  };
}

/** The engine's two group decks from the draft (Custom Spellbook). */
function spellbooksFor(sb: SpellbookSettings, seats: Seat[]): NonNullable<MatchConfig['spellbooks']> {
  const group = (g: 0 | 1) => ({
    players: seats.map((_, i) => `s${i}`).filter((_, i) => (sb.groups[i] ?? i % 2) === g),
    cantrip: g === 0 ? ('White Cantrip' as const) : ('Black Cantrip' as const),
    schools: sb.picks.filter((p) => p.group === g).map((p) => p.school),
  });
  return { groups: [group(0), group(1)] };
}

export interface SpellbookSettings {
  groups: (0 | 1)[];
  picks: { group: 0 | 1; school: string }[];
}

/** The group whose turn it is to draft, or null when both have their three schools. */
export function draftTurn(sb: SpellbookSettings): 0 | 1 | null {
  if (sb.picks.length >= 6) return null;
  return (sb.picks.length % 2) as 0 | 1;
}

/** Schools still free to draft. */
export function draftFree(settings: MatchSettings): string[] {
  const taken = new Set(settings.spellbook?.picks.map((p) => p.school) ?? []);
  return selectableSchools(settings.expansions).filter((x) => !taken.has(x));
}

/** Let the AI pick for every group on turn that has no human in it (and, with `all`, for every group). */
export function autoDraft(settings: MatchSettings, seats: Seat[], seed: number, all = false): void {
  const sb = settings.spellbook;
  if (!sb) return;
  for (let t = draftTurn(sb); t !== null; t = draftTurn(sb)) {
    const humans = seats.some((x, i) => x.kind === 'human' && sb.groups[i] === t);
    if (humans && !all) return;
    const mine = sb.picks.filter((p) => p.group === t).map((p) => p.school);
    const free = draftFree(settings);
    if (!free.length) return;
    sb.picks.push({ group: t, school: draftSchool(free, mine, seed + sb.picks.length) });
  }
}

/** The protocol a match's clients need: 4 with Bestial Forces' creatures, 3 with Custom Spellbook, 2 with expansions. */
export function protocolFor(s: Pick<MatchSettings, 'expansions' | 'spellbook' | 'deck'>): number {
  if (s.deck || s.expansions?.includes('classic-grimoire')) return 6;
  if (s.expansions?.includes('bestial-forces')) return 4;
  if (s.spellbook) return 3;
  return s.expansions?.length ? 2 : 1;
}

export class MatchHost {
  matches = new Map<string, Match>();
  /** the last view each guest was sent (protocol 5 patches, wiz-war-i3m6): a snapshot, since a view shares objects
   * with the live state; the log's entries are immutable copies, so they're shared */
  private sentViews = new Map<string, { matchId: string; rev: number; view: GameView; actions: LegalAction[] }>();
  guests = new Map<string, Guest>();
  private byToken = new Map<string, Guest>();
  private timers = new Map<string, unknown>();
  private lastPrune = 0;
  /** what the startup restore did (the wizwar.matches.restore gauge) */
  restoreOutcome = { restored: 0, failed: 0, quarantined: 0 };
  protected obs: HostObserver;
  constructor(protected opts: HostOptions) {
    this.obs = opts.observer ?? noopObserver;
    if (opts.store) this.restore();
  }

  /** Engine config for a match (same in start, restore and replay). */
  private configFor(matchId: string, settings: MatchSettings, seats: Seat[], seed: string | number, custom?: CustomCardsConfig | null): MatchConfig {
    return matchConfig(matchId, settings, seats, seed, custom);
  }

  /** The custom pack's cards for a match (the pre-join preview and the clients' card table), or null. */
  customCardsOf(matchId: string): CustomCardsConfig | null {
    return this.matches.get(matchId)?.custom ?? null;
  }

  /** A match leaves memory: its custom cards leave the engine's card table. */
  private forget(m: Match) {
    this.matches.delete(m.id);
    for (const g of m.spectators) this.sentViews.delete(g);
    for (const x of m.seats) if (x.kind === 'human') this.sentViews.delete(x.guestId);
    if (m.custom) releaseCustomCards(m.custom.pack.cards.map((c) => c.id));
  }

  /** The match's custom cards in the engine's table (again, if released while the match sat finished). */
  private ensureCards(m: Match) {
    const cards = m.custom?.pack.cards;
    if (cards?.length && !CARD_DEFS[cards[0].id]) installCustomCards(cards);
  }

  /** Release the custom cards of matches finished over an hour ago (they come back if anyone looks again). */
  private releaseIdle() {
    const t = this.now();
    for (const m of this.matches.values())
      if (m.custom && m.status === 'finished' && t - (m.finishedAt ?? t) > CUSTOM_IDLE_MS && CARD_DEFS[m.custom.pack.cards[0]?.id]) releaseCustomCards(m.custom.pack.cards.map((c) => c.id));
  }

  /** Resolve the host's pack choice (code, mode) into the match's scoped pack, or clear it. */
  private setCustom(m: Match, choice: MatchSettings['customCards']) {
    if (!choice) {
      m.custom = null;
      return;
    }
    const packs = this.opts.packs;
    const prev = m.custom;
    if (prev && m.settings.customCards?.code === choice.code) {
      m.custom = { ...prev, mode: choice.mode, ...(choice.replaces ? { replaces: choice.replaces } : { replaces: undefined }) };
      return;
    }
    const p = packs?.get(choice.code);
    if (!p) throw new RuleError(msg('server.no-such-card-pack'));
    const { code: _code, author, createdAt: _c, warnings: _w, ...pack } = p;
    const rec = packs!.record(choice.code)!;
    m.custom = { pack: scopePack({ ...pack, author, code: choice.code }, m.id), hash: rec.hash, mode: choice.mode, ...(choice.replaces ? { replaces: choice.replaces } : {}) };
  }

  /**
   * A problem report's copy of a match the reporter is seated in (wiz-war-3e3.16), finished or not: seed, config and
   * actions so far. It goes only to the report store (admins), never back to a client.
   */
  reportReplayFor(matchId: string, guestId: string): ReplayRecord | null {
    const m = this.matches.get(matchId);
    if (!m || m.seed === null || !m.seats.some((s) => s.kind === 'human' && s.guestId === guestId)) return null;
    return {
      format: 'wizwar-replay',
      version: 1,
      id: m.id,
      name: m.settings.name,
      serverVersion: this.opts.version ?? 'unknown',
      rulesVersion: RULES_VERSION,
      createdAt: m.createdAt,
      config: this.configFor(m.id, m.settings, m.seats, m.seed, m.custom),
      seats: m.seats.map((s, i) => ({ playerId: `s${i}`, name: s.kind === 'open' ? '?' : s.name, kind: s.kind === 'ai' ? 'ai' : 'human', ...(s.kind === 'ai' ? { style: s.style } : {}) })),
      actions: [...m.actions],
      winner: m.state?.winner ?? null,
    };
  }

  /** Replay record for a finished match. Unfinished matches are refused: the seed would reveal hidden cards. */
  replayFor(matchId: string): ReplayRecord {
    const m = this.mustMatch(matchId);
    if (m.status !== 'finished' || m.seed === null) throw new RuleError(msg('server.replays-are-available-once-the-match-has'));
    return {
      format: 'wizwar-replay',
      version: 1,
      id: m.id,
      name: m.settings.name,
      serverVersion: this.opts.version ?? 'unknown',
      rulesVersion: RULES_VERSION,
      createdAt: m.createdAt,
      config: this.configFor(m.id, m.settings, m.seats, m.seed, m.custom),
      seats: m.seats.map((s, i) => ({
        playerId: `s${i}`,
        name: s.kind === 'open' ? '?' : s.name,
        kind: s.kind === 'ai' ? 'ai' : 'human',
        ...(s.kind === 'ai' ? { style: s.style } : {}),
      })),
      actions: m.actions,
      winner: m.state?.winner ?? null,
    };
  }

  // --- persistence ---------------------------------------------------------------

  private persistMatch(m: Match) {
    if (!this.opts.store || m.status === 'lobby' || m.seed === null || m.settings.smoke) return;
    const rec: StoredMatch = {
      version: STORE_VERSION,
      appVersion: this.opts.version ?? 'unknown',
      rulesVersion: RULES_VERSION,
      id: m.id,
      hostId: m.hostId,
      status: m.status,
      settings: m.settings,
      seats: m.seats,
      createdAt: m.createdAt,
      updatedAt: Date.now(),
      seed: m.seed,
      actions: m.actions,
      ...(m.custom ? { customCards: m.custom } : {}),
    };
    const store = this.opts.store;
    this.obs.span('wizwar.store saveMatch', { ...storeAttrs('saveMatch', 'matches'), [ATTR.matchId]: m.id }, () => store.saveMatch(rec));
  }

  private persistGuests() {
    const store = this.opts.store;
    if (!store) return;
    const list = [...this.guests.values()].map((g) => ({
      id: g.id,
      token: g.token,
      name: g.name,
      matchId: g.matchId,
      lastSeen: g.lastSeen ?? Date.now(),
      tokenIssuedAt: g.tokenIssuedAt ?? Date.now(),
      ...(g.look ? { look: g.look } : {}),
      ...(g.lang ? { lang: g.lang } : {}),
    }));
    this.obs.span('wizwar.store saveGuests', storeAttrs('saveGuests', 'guests'), () => store.saveGuests(list));
  }

  /** Rebuild matches by replaying their action logs. */
  private restore() {
    const store = this.opts.store!;
    const { matches, guests, quarantined = [] } = this.obs.span('wizwar.store load', storeAttrs('load', 'matches'), () => store.load());
    this.restoreOutcome = { restored: 0, failed: 0, quarantined: quarantined.length };
    for (const g of guests) {
      const guest: Guest = {
        id: g.id,
        token: g.token,
        name: g.name,
        matchId: g.matchId,
        lastSeen: g.lastSeen,
        tokenIssuedAt: g.tokenIssuedAt ?? Date.now(),
        ...(isValidLook(g.look) ? { look: g.look } : {}),
        ...(typeof g.lang === 'string' ? { lang: g.lang } : {}),
      };
      this.guests.set(g.id, guest);
      this.byToken.set(g.token, guest);
    }
    for (const rec of matches) {
      try {
        const state = newGame(this.configFor(rec.id, rec.settings, rec.seats, rec.seed, rec.customCards));
        for (const a of rec.actions) applyActionMut(state, a);
        const m: Match = {
          id: rec.id,
          hostId: rec.hostId,
          status: state.winner ? 'finished' : 'playing',
          ...(state.winner ? { finishedAt: this.now() } : {}),
          settings: rec.settings,
          seats: rec.seats.map((s) => (s.kind === 'human' ? { ...s, connected: false, aiTakeover: false } : s)),
          state,
          createdAt: rec.createdAt,
          spectators: new Set(),
          seed: rec.seed,
          actions: rec.actions,
          ...(rec.customCards ? { custom: rec.customCards } : {}),
        };
        this.matches.set(m.id, m);
        this.restoreOutcome.restored++;
        this.obs.event(EVT.matchRestored, { [ATTR.matchId]: m.id, [ATTR.matchStatus]: m.status, 'wizwar.match.actions': m.actions.length });
        if (m.status === 'playing') {
          m.seats.forEach((s, idx) => {
            if (s.kind === 'human') this.schedule(`dc:${m.id}:${idx}`, () => this.disconnectTimeout(m, idx), m.settings.reconnectSeconds * 1000);
          });
          this.kick(m);
        }
      } catch (e) {
        // the record stays on disk (a rollback, or a fixed engine, can restore it); WizwarMatchRestoreFailed alerts
        this.restoreOutcome.failed++;
        this.obs.event(
          EVT.restoreFailed,
          {
            [ATTR.matchId]: rec.id,
            'wizwar.app.version': rec.appVersion,
            'wizwar.rules.version': rec.rulesVersion,
            'error.type': (e as Error)?.name ?? 'Error',
            'exception.message': String((e as Error)?.message ?? e),
          },
          'WARN',
        );
      }
    }
  }

  /**
   * Run `fn` after `ms` in a span named for the timer. An AI move continues the trace that scheduled it (so a player's
   * action and the AI replies it triggers share one trace); timers scheduled from a timer, and timeouts, start a new
   * trace linked to the one that scheduled them.
   */
  private schedule(key: string, fn: () => void, ms: number, follow = false) {
    this.clearTimer(key);
    const sch = this.opts.schedule ?? ((f, t) => setTimeout(f, t));
    const kind = key.slice(0, key.indexOf(':'));
    const run = this.obs.timer(kind, key.split(':')[1] ?? '', fn, follow);
    this.timers.set(
      key,
      sch(() => {
        this.timers.delete(key);
        try {
          run();
        } catch (e) {
          // a failed timer must not take the process down: record it against its match and recover only that match
          this.fault(this.matches.get(key.split(':')[1] ?? ''), kind, e, key.split(':')[1]);
        }
      }, ms),
    );
  }
  private clearTimer(key: string) {
    const h = this.timers.get(key);
    if (h !== undefined) (this.opts.cancel ?? ((x) => clearTimeout(x as any)))(h);
    this.timers.delete(key);
  }

  /** Cancel all timers (server shutdown). */
  shutdown() {
    if (this.lobbyPending) (this.opts.cancel ?? clearTimeout)(this.lobbyPending as never);
    this.lobbyPending = null;
    for (const k of [...this.timers.keys()]) this.clearTimer(k);
    for (const id of this.matches.keys()) this.opts.aiPool?.cancel(id);
  }

  // --- guests -----------------------------------------------------------------

  /** The guest a token currently signs in, if any (unknown, expired and stale rotated tokens give undefined). */
  private guestFor(token: string): { guest?: Guest; expired?: boolean } {
    const g = this.byToken.get(token);
    if (!g) return {};
    const now = this.now();
    if (g.token !== token) {
      if (g.prevToken === token && (g.prevTokenUntil ?? 0) > now) return { guest: g };
      return { expired: true };
    }
    if (now - (g.lastSeen ?? now) > (this.opts.tokenTtlMs ?? 30 * DAY_MS)) return { expired: true };
    return { guest: g };
  }

  /** The guest id a token signs in, if it is current. */
  guestIdForToken(token: string): string | undefined {
    return this.guestFor(token).guest?.id;
  }

  hasToken(token: string): boolean {
    return !!this.guestFor(token).guest;
  }

  /**
   * Sign in with a token: the guest it belongs to (rotating the token once it is older than `tokenRotateMs`), or a
   * new guest when the token is missing, unknown or expired. The client keeps whatever token `welcome` carries.
   */
  authenticate(token: string | undefined, name: string | undefined): AuthResult {
    const found = token ? this.guestFor(token) : {};
    let g = found.guest;
    let status: AuthResult['status'] = 'ok';
    const now = this.now();
    // a resume writes nothing unless something changed: the guest list is rewritten whole on every save, and a
    // reconnect storm with a valid token would otherwise cost O(guests) of synchronous disk work per message
    let dirty = false;
    if (!g) {
      dirty = true;
      this.pruneGuests(now);
      status = !token ? 'new' : found.expired ? 'expired' : 'unknown';
      if (found.expired && token) this.revokeToken(token);
      g = { id: `g-${randomUUID().slice(0, 8)}`, token: randomUUID(), tokenIssuedAt: now, name: (name || 'Wizard').slice(0, 24), matchId: null };
      this.guests.set(g.id, g);
      this.byToken.set(g.token, g);
    } else {
      if (name && name.slice(0, 24) !== g.name) {
        g.name = name.slice(0, 24);
        dirty = true;
      }
      if (now - (g.tokenIssuedAt ?? 0) > (this.opts.tokenRotateMs ?? DAY_MS)) {
        this.rotate(g, this.opts.tokenGraceMs ?? 10 * 60_000); // saves
        status = 'rotated';
      }
    }
    // lastSeen only has to survive a restart to within the token's lifetime: saved at most once a minute
    if (now - (g.lastSeenSaved ?? 0) >= LAST_SEEN_SAVE_MS) dirty = true;
    g.lastSeen = now;
    if (dirty) {
      g.lastSeenSaved = now;
      this.persistGuests();
    }
    return { guest: g, status };
  }

  /**
   * Guests nobody can come back as leave memory and the guest file (wiz-war-nhll.3.4): checked when a new guest
   * arrives, at most every 10 minutes. A guest goes when it is offline, is in no match that is still held, and either
   * its token has expired or it was never set up (no look, no language) and hasn't been seen for a week.
   */
  private pruneGuests(now: number) {
    if (now - this.lastPrune < 10 * 60_000) return;
    this.lastPrune = now;
    const ttl = this.opts.tokenTtlMs ?? 30 * DAY_MS;
    let removed = false;
    for (const g of this.guests.values()) {
      if (this.opts.isOnline?.(g.id) || (g.matchId && this.matches.has(g.matchId))) continue;
      const idle = now - (g.lastSeen ?? now);
      if (idle <= 7 * DAY_MS || (idle <= ttl && (g.look || g.lang))) continue;
      this.guests.delete(g.id);
      this.byToken.delete(g.token);
      if (g.prevToken) this.byToken.delete(g.prevToken);
      this.sentViews.delete(g.id);
      removed = true;
    }
    if (removed) this.persistGuests();
  }

  /** Find a guest by token, or create a new one. Does not send anything. */
  resolveGuest(token: string | undefined, name: string | undefined): Guest {
    return this.authenticate(token, name).guest;
  }

  /** Issue a new token; the old one keeps working for `graceMs` (0 revokes it at once). */
  rotate(g: Guest, graceMs: number) {
    if (g.prevToken) this.byToken.delete(g.prevToken);
    if (graceMs > 0) {
      g.prevToken = g.token;
      g.prevTokenUntil = this.now() + graceMs;
    } else {
      this.byToken.delete(g.token);
      delete g.prevToken;
      delete g.prevTokenUntil;
    }
    g.token = randomUUID();
    g.tokenIssuedAt = this.now();
    this.byToken.set(g.token, g);
    this.persistGuests();
  }

  /** Revoke a guest's tokens: they sign in as a new guest next time. Returns the guest, if any. */
  revoke(guestId: string): Guest | undefined {
    const g = this.guests.get(guestId);
    if (g) this.rotate(g, 0);
    return g;
  }

  private revokeToken(token: string) {
    const g = this.byToken.get(token);
    this.byToken.delete(token);
    if (g && g.token === token) {
      // expired: the guest keeps its record (for live match seats) but the token is gone
      g.token = randomUUID();
      g.tokenIssuedAt = this.now();
      this.byToken.set(g.token, g);
    }
  }

  /** Send welcome/lobby to a (re)connected guest and resume any match. */
  greet(g: Guest) {
    // a new connection has no view yet: its next state is a full one
    this.sentViews.delete(g.id);
    this.welcome(g);
    this.sendLobby(g.id);
    if (g.matchId) {
      const m = this.matches.get(g.matchId);
      if (m) this.reconnect(m, g);
      else g.matchId = null;
    }
  }

  private welcome(g: Guest) {
    this.opts.send(g.id, {
      t: 'welcome',
      guestId: g.id,
      token: g.token,
      name: g.name,
      look: this.lookOf(g),
      lookChosen: !!g.look,
      lang: g.lang ?? null,
      serverVersion: this.opts.version,
      clientVersion: this.opts.clientVersion?.() ?? null,
      protocol: PROTOCOL_VERSION,
      minProtocol: MIN_CLIENT_PROTOCOL,
    });
  }

  /** A guest's look: their choice, or the stable default for their identity. */
  lookOf(g: Guest): WizardLook {
    return g.look ? { ...g.look, chest: g.look.chest ?? defaultChest(g.id) } : defaultLook(g.id);
  }

  /** Save a guest's chosen look (spec 002). Anything but exactly one known option per slot is rejected. */
  setLook(guestId: string, look: unknown) {
    const g = this.mustGuest(guestId);
    if (!isValidLook(look)) throw new ValidationError(msg('server.unknown-appearance-option'));
    g.look = { body: look.body, hat: look.hat, robe: look.robe, prop: look.prop, ...(look.chest ? { chest: look.chest } : {}) };
    this.persistGuests();
    this.welcome(g);
    // in a waiting room the seat follows (and everyone there sees it); a running match keeps its looks
    const m = g.matchId ? this.matches.get(g.matchId) : undefined;
    const seat = m?.status === 'lobby' ? m.seats.find((x) => x.kind === 'human' && x.guestId === g.id) : undefined;
    if (m && seat?.kind === 'human') {
      seat.look = g.look;
      this.broadcast(m);
    }
  }

  /** Remember a guest's interface language (a BCP 47-ish tag, or a test language). */
  setLang(guestId: string, lang: unknown) {
    const g = this.mustGuest(guestId);
    if (typeof lang !== 'string' || !/^([a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}|pseudo(-rtl)?)$/.test(lang)) throw new ValidationError(msg('server.unknown-language'));
    if (g.lang === lang) return;
    g.lang = lang;
    this.persistGuests();
  }

  rename(guestId: string, name: string) {
    const g = this.mustGuest(guestId);
    g.name = (name || g.name).slice(0, 24);
    this.persistGuests();
    this.welcome(g);
  }

  disconnect(guestId: string) {
    // the last view sent is only for patching the next one, and a new connection starts with a full view (wiz-war-nhll.3.7)
    this.sentViews.delete(guestId);
    const g = this.guests.get(guestId);
    if (g) g.lastSeen = this.now();
    if (!g?.matchId) return;
    const m = this.matches.get(g.matchId);
    if (!m) return;
    m.spectators.delete(g.id);
    const idx = m.seats.findIndex((s) => s.kind === 'human' && s.guestId === g.id);
    if (idx < 0) return;
    const seat = m.seats[idx] as Extract<Seat, { kind: 'human' }>;
    seat.connected = false;
    if (m.status === 'lobby') {
      this.obs.event(EVT.playerLeft, { ...this.seatAttrs(m, idx, g.id), [ATTR.reason]: 'disconnected' });
      m.seats[idx] = { kind: 'open' };
      g.matchId = null;
      if (m.hostId === g.id) this.reassignHost(m);
    } else if (m.status === 'playing') {
      this.markBehind(m, g.id);
      this.obs.event(EVT.playerDisconnected, this.seatAttrs(m, idx, g.id), 'INFO');
      this.schedule(`dc:${m.id}:${idx}`, () => this.disconnectTimeout(m, idx), m.settings.reconnectSeconds * 1000);
    }
    this.broadcast(m);
    this.broadcastLobby();
    this.endIfNobodyLeft(m);
  }

  private disconnectTimeout(m: Match, idx: number) {
    const seat = m.seats[idx];
    if (seat.kind !== 'human' || seat.connected || m.status !== 'playing' || !m.state) return;
    this.obs.event(EVT.timedOut, { ...this.seatAttrs(m, idx, seat.guestId), [ATTR.reason]: 'reconnect_window', 'wizwar.disconnect.policy': m.settings.disconnectPolicy }, 'WARN');
    if (m.settings.disconnectPolicy === 'forfeit') {
      this.apply(m, `s${idx}`, { type: 'concede' }, 'system');
    } else {
      seat.aiTakeover = true;
      this.obs.event(EVT.aiTakeover, { ...this.seatAttrs(m, idx, seat.guestId), [ATTR.reason]: 'disconnected' });
      this.broadcast(m);
      this.kick(m);
    }
  }

  private reconnect(m: Match, g: Guest) {
    const idx = m.seats.findIndex((s) => s.kind === 'human' && s.guestId === g.id);
    if (idx >= 0) {
      const seat = m.seats[idx] as Extract<Seat, { kind: 'human' }>;
      if (!seat.connected || seat.aiTakeover) this.obs.event(EVT.playerReconnected, { ...this.seatAttrs(m, idx, g.id), 'wizwar.ai.took_over': seat.aiTakeover });
      seat.connected = true;
      seat.aiTakeover = false;
      this.clearTimer(`dc:${m.id}:${idx}`);
      if (m.status === 'playing') {
        // the clock waits again until this client's table is back up
        m.ready?.delete(g.id);
        this.holdForLoad(m);
        this.kick(m);
      }
    }
    this.broadcast(m);
  }

  private reassignHost(m: Match) {
    const h = m.seats.find((s) => s.kind === 'human') as Extract<Seat, { kind: 'human' }> | undefined;
    if (h) m.hostId = h.guestId;
    else {
      this.forget(m);
      this.opts.aiPool?.cancel(m.id);
      this.obs.event(EVT.matchAbandoned, { [ATTR.matchId]: m.id, [ATTR.matchStatus]: m.status, 'wizwar.match.age': Math.round((Date.now() - m.createdAt) / 1000) }, 'WARN');
    }
  }

  /** Attributes naming a seat in a match (the guest only as a salted hash). */
  private seatAttrs(m: Match, idx: number, guestId?: string) {
    return { [ATTR.matchId]: m.id, 'wizwar.seat.index': idx, [ATTR.matchStatus]: m.status, ...(guestId ? { 'wizwar.guest.hash': this.obs.guestHash(guestId) } : {}) };
  }

  // --- lobby ------------------------------------------------------------------

  /**
   * A match as `viewer` may see it (wiz-war-qw5): players seated in it get everything; anyone else (lobby list,
   * spectators, `/api/matches` with no viewer) gets no guest ids except their own, and no host id.
   */
  summary(m: Match, viewer: string | null = null): MatchSummary {
    const seated = !!viewer && m.seats.some((s) => s.kind === 'human' && s.guestId === viewer);
    return {
      id: m.id,
      name: m.settings.name,
      ...(seated ? { hostId: m.hostId } : {}),
      status: m.status,
      settings: m.settings,
      seats: m.seats.map((s, i) => {
        const look = seatLook(m.id, s, i);
        const shown: Seat = s.kind === 'human' && !seated ? ({ kind: 'human', name: s.name, connected: s.connected, aiTakeover: s.aiTakeover } as Seat) : s;
        return { ...shown, playerId: `s${i}`, ...(look ? { look } : {}) };
      }),
      winner: m.state?.winner ?? null,
      ...(m.custom && m.settings.customCards
        ? {
            custom: {
              code: m.settings.customCards.code,
              name: m.custom.pack.name,
              count: m.custom.pack.cards.length,
              author: m.custom.pack.author?.name ?? '',
              warnings: m.custom.pack.cards.filter((c) => c.behavior.kind === 'blocks' && powerWarning(c.behavior)).length,
              mode: m.custom.mode,
              ...(m.custom.replaces ? { replaces: m.custom.replaces } : {}),
              ...(m.custom.hash ? { hash: m.custom.hash } : {}),
            },
          }
        : {}),
    };
  }

  /** The lobby list as `viewer` sees it (null: anonymous, e.g. `/api/matches`). */
  list(viewer: string | null = null): MatchSummary[] {
    return [...this.matches.values()].filter((m) => !m.settings.smoke && (m.status !== 'finished' || Date.now() - m.createdAt < 3600_000)).map((m) => this.summary(m, viewer));
  }

  private sendLobby(guestId: string) {
    this.opts.send(guestId, { t: 'lobby', matches: this.list(guestId) });
  }

  private lobbyPending: unknown = null;

  broadcastLobby() {
    const ms = this.opts.lobbyCoalesceMs ?? 0;
    if (ms <= 0) return this.flushLobby();
    if (this.lobbyPending) return;
    this.lobbyPending = (this.opts.schedule ?? ((f: () => void, t: number) => setTimeout(f, t)))(() => {
      this.lobbyPending = null;
      this.flushLobby();
    }, ms);
  }

  private flushLobby() {
    const online = this.opts.isOnline;
    for (const g of this.guests.values()) if (!g.matchId && (!online || online(g.id))) this.sendLobby(g.id);
  }

  /**
   * Matches in play with AI seats that `guestId` hosts or `ip` created. A match its host left still counts: the AIs
   * play it out, which is the CPU load being limited.
   */
  aiMatchCounts(guestId: string, ip?: string) {
    let guest = 0;
    let addr = 0;
    for (const m of this.matches.values()) {
      if (m.status !== 'playing' || !m.seats.some((s) => s.kind === 'ai')) continue;
      if (m.hostId === guestId) guest++;
      if (ip && m.hostIp === ip) addr++;
    }
    return { guest, ip: addr };
  }

  create(guestId: string, settings: Partial<MatchSettings>, ip?: string): Match {
    const g = this.mustGuest(guestId);
    const open = [...this.matches.values()].filter((x) => x.status !== 'finished').length;
    if (open >= (this.opts.maxOpenMatches ?? 500)) throw new RuleError(msg('server.the-server-is-full-please-try-again-late'));
    if (g.matchId) this.leave(guestId);
    const s: MatchSettings = fitSchools({ ...DEFAULT_SETTINGS, ...sanitizeSettings(settings) });
    this.needsProtocol(g, protocolFor(s));
    const m: Match = {
      id: randomUUID().slice(0, 6),
      hostId: g.id,
      status: 'lobby',
      settings: s,
      seats: Array.from({ length: s.maxPlayers }, () => ({ kind: 'open' }) as Seat),
      state: null,
      createdAt: Date.now(),
      spectators: new Set(),
      seed: null,
      actions: [],
      ...(ip ? { hostIp: ip } : {}),
    };
    m.seats[0] = { kind: 'human', guestId: g.id, name: g.name, connected: true, aiTakeover: false, look: sanitizeLook(this.lookOf(g), g.id) };
    g.matchId = m.id;
    this.matches.set(m.id, m);
    this.obs.event(EVT.matchCreated, {
      [ATTR.matchId]: m.id,
      'wizwar.guest.hash': this.obs.guestHash(g.id),
      ...settingsAttrs(s),
    });
    this.broadcast(m);
    this.broadcastLobby();
    return m;
  }

  join(guestId: string, matchId: string) {
    const g = this.mustGuest(guestId);
    const m = this.mustMatch(matchId);
    if (m.seats.some((s) => s.kind === 'human' && s.guestId === g.id)) {
      g.matchId = m.id;
      this.reconnect(m, g);
      return;
    }
    this.needsProtocol(g, protocolFor(m.settings));
    // every spectator is sent its own view on each move, so their number is bounded (wiz-war-nhll.3.5)
    const idx = m.seats.findIndex((s) => s.kind === 'open');
    if ((m.status !== 'lobby' || idx < 0) && !m.spectators.has(g.id) && m.spectators.size >= (this.opts.maxSpectators ?? MAX_SPECTATORS))
      throw new RuleError(msg('server.this-match-has-too-many-spectators'));
    if (g.matchId && g.matchId !== m.id) this.leave(guestId);
    g.matchId = m.id;
    if (m.status !== 'lobby' || idx < 0) {
      m.spectators.add(g.id);
    } else {
      m.seats[idx] = { kind: 'human', guestId: g.id, name: g.name, connected: true, aiTakeover: false, look: sanitizeLook(this.lookOf(g), g.id) };
      this.obs.event(EVT.playerJoined, this.seatAttrs(m, idx, g.id));
    }
    this.broadcast(m);
    this.broadcastLobby();
  }

  leave(guestId: string) {
    this.sentViews.delete(guestId);
    const g = this.mustGuest(guestId);
    if (!g.matchId) return;
    const m = this.matches.get(g.matchId);
    g.matchId = null;
    if (!m) return;
    m.spectators.delete(g.id);
    const idx = m.seats.findIndex((s) => s.kind === 'human' && s.guestId === g.id);
    if (idx >= 0) {
      this.obs.event(EVT.playerLeft, { ...this.seatAttrs(m, idx, g.id), [ATTR.reason]: 'left' });
      if (m.status === 'lobby') {
        m.seats[idx] = { kind: 'open' };
        if (m.hostId === g.id) this.reassignHost(m);
      } else if (m.status === 'playing' && m.state) {
        const pid = `s${idx}`;
        const p = m.state.players.find((x) => x.id === pid);
        if (p?.alive) this.apply(m, pid, { type: 'concede' }, 'system');
        (m.seats[idx] as any).connected = false;
      } else {
        // finished: keep the seat (for the record) but stop sending this player the match
        (m.seats[idx] as any).connected = false;
      }
    }
    this.broadcast(m);
    this.sendLobby(g.id);
    this.broadcastLobby();
  }

  /** Host edits seats/settings while in the lobby. */
  configure(guestId: string, matchId: string, patch: { settings?: Partial<MatchSettings>; seats?: { index: number; seat: 'open' | AIStyle }[] }) {
    const m = this.mustMatch(matchId);
    if (m.hostId !== guestId) throw new RuleError(msg('server.only-the-host-can-change-the-match'));
    if (m.status !== 'lobby') throw new RuleError(msg('server.the-match-has-started'));
    if (patch.settings !== undefined && (typeof patch.settings !== 'object' || patch.settings === null)) throw new RuleError(msg('server.invalid-settings'));
    if (patch.settings) {
      const clean = sanitizeSettings(patch.settings);
      const next = fitSchools({ ...m.settings, ...clean });
      if (clean.spellbook) {
        // turning it on, or regrouping: every seat in a group (alternating by default), and the draft starts again
        const groups = m.seats.map((_, i) => clean.spellbook!.groups[i] ?? m.settings.spellbook?.groups[i] ?? ((i % 2) as 0 | 1));
        next.spellbook = { groups, picks: [] };
      } else if (next.spellbook && clean.expansions) next.spellbook = { ...next.spellbook, picks: [] };
      const need = protocolFor(next);
      if (need > 1) {
        this.needsProtocol(this.mustGuest(guestId), need);
        for (const seat of m.seats) if (seat.kind === 'human') this.needsProtocol(this.mustGuest(seat.guestId), need);
      }
      if ('customCards' in next) this.setCustom(m, next.customCards ?? null);
      if (next.maxPlayers !== m.seats.length) {
        const humans = m.seats.filter((s) => s.kind === 'human');
        if (humans.length > next.maxPlayers) throw new RuleError(msg('server.too-many-players-seated'));
        const kept: Seat[] = [...humans, ...m.seats.filter((s) => s.kind === 'ai')].slice(0, next.maxPlayers);
        while (kept.length < next.maxPlayers) kept.push({ kind: 'open' });
        m.seats = kept;
      }
      m.settings = next;
      autoDraft(m.settings, m.seats, this.draftSeed(m));
    }
    if (patch.seats !== undefined && (!Array.isArray(patch.seats) || patch.seats.length > 4)) throw new RuleError(msg('server.invalid-seats'));
    for (const { index, seat } of patch.seats ?? []) {
      if (!Number.isInteger(index) || index < 0 || index >= m.seats.length) throw new RuleError(msg('server.invalid-seat'));
      if (!['open', 'casual', 'tactical', 'competitive'].includes(seat)) throw new RuleError(msg('server.invalid-seat'));
      const cur = m.seats[index];
      if (!cur || cur.kind === 'human') throw new RuleError(msg('server.that-seat-is-taken'));
      m.seats[index] = seat === 'open' ? { kind: 'open' } : { kind: 'ai', style: seat, name: this.aiName(m) };
    }
    this.broadcast(m);
    this.broadcastLobby();
  }

  private draftSeed(m: Match): number {
    let h = 0;
    for (const ch of m.id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
    return h;
  }

  /** A seated player drafts a school for their group (Custom Spellbook), on their group's turn. */
  draft(guestId: string, matchId: string, school: string) {
    const m = this.mustMatch(matchId);
    const sb = m.settings.spellbook;
    if (m.status !== 'lobby' || !sb) throw new RuleError(msg('server.invalid-settings'));
    const seat = m.seats.findIndex((x) => x.kind === 'human' && x.guestId === guestId);
    const turn = draftTurn(sb);
    if (seat < 0 || turn === null || sb.groups[seat] !== turn) throw new RuleError(msg('server.not-your-draft'));
    if (!draftFree(m.settings).includes(school)) throw new RuleError(msg('server.invalid-settings'));
    sb.picks.push({ group: turn, school });
    autoDraft(m.settings, m.seats, this.draftSeed(m));
    this.broadcast(m);
    this.broadcastLobby();
  }

  /** A match with expansions needs a client that knows them (PROTOCOL_VERSION 2): older ones are asked to update. */
  private needsProtocol(g: Guest, version: number) {
    if (version > 1 && (g.protocol ?? 1) < version) throw new RuleError(version >= 3 ? msg('server.update-for-rules') : msg('server.update-for-expansions'));
  }

  private aiName(m: Match) {
    const used = new Set(m.seats.map((s) => (s.kind === 'open' ? '' : s.name)));
    return AI_NAMES.find((n) => !used.has(n)) ?? 'Automaton';
  }

  start(guestId: string, matchId: string, seed: string | number = randomUUID()) {
    const m = this.mustMatch(matchId);
    if (m.hostId !== guestId) throw new RuleError(msg('server.only-the-host-can-start-the-match'));
    if (m.status !== 'lobby') throw new RuleError(msg('server.already-started'));
    const fill = m.settings.aiFill ?? (this.opts.openSeatsAreAi ? 'casual' : null);
    const seats = m.seats.map((s) => (s.kind === 'open' && fill ? ({ kind: 'ai', style: fill, name: '' } as Seat) : s));
    if (seats.filter((s) => s.kind !== 'open').length < 2) throw new RuleError(msg('server.need-at-least-2-players'));
    if (seats.some((s) => s.kind === 'ai')) {
      const n = this.aiMatchCounts(m.hostId, m.hostIp);
      const perGuest = this.opts.aiMatchesPerGuest ?? 3;
      const perIp = this.opts.aiMatchesPerIp ?? 6;
      if (n.guest >= perGuest) throw new RuleError(msg('server.too-many-ai-matches', { n: perGuest }));
      if (m.hostIp && n.ip >= perIp) throw new RuleError(msg('server.too-many-ai-matches-from-your-address', { n: perIp }));
    }
    this.releaseIdle();
    // a pack hidden or deleted since it was chosen: the match can't start with it (the host picks again)
    const code = m.settings.customCards?.code;
    if (code && !this.opts.packs?.get(code, false)) throw new RuleError(msg('server.card-pack-removed'));
    if (m.settings.spellbook) {
      // Custom Spellbook: unfinished picks are made by the AI, and the groups follow the seats that play
      autoDraft(m.settings, seats, this.draftSeed(m), true);
      m.settings.spellbook.groups = seats
        .map((x, i) => ({ x, g: m.settings.spellbook!.groups[i] ?? ((i % 2) as 0 | 1) }))
        .filter((y) => y.x.kind !== 'open')
        .map((y) => y.g);
    }
    m.seats = seats.filter((s) => s.kind !== 'open');
    for (const s of m.seats) if (s.kind === 'ai' && !s.name) s.name = this.aiName(m);
    m.state = newGame(this.configFor(m.id, m.settings, m.seats, seed, m.custom));
    if (code) this.opts.packs!.usedBy(code, m.id);
    m.status = 'playing';
    m.seed = seed;
    m.actions = [];
    m.startedAt = this.now();
    for (const x of m.seats) if (x.kind === 'human') this.markBehind(m, x.guestId);
    this.holdForLoad(m);
    const ai = m.seats.filter((x) => x.kind === 'ai').length;
    this.obs.event(EVT.matchStarted, {
      [ATTR.matchId]: m.id,
      'wizwar.match.players': m.seats.length,
      'wizwar.match.ai_seats': ai,
      'wizwar.match.human_seats': m.seats.length - ai,
      ...settingsAttrs(m.settings),
      ...customAttrs(m),
    });
    this.obs.count('matchesStarted', { 'wizwar.match.has_ai': ai > 0 });
    this.persistMatch(m);
    this.persistGuests();
    this.kick(m);
    this.broadcast(m);
    this.broadcastLobby();
  }

  // --- gameplay -----------------------------------------------------------------

  action(guestId: string, matchId: string, action: Action) {
    const m = this.mustMatch(matchId);
    if (m.status !== 'playing' || !m.state) throw new RuleError(msg('server.the-match-is-not-in-progress'));
    const idx = m.seats.findIndex((s) => s.kind === 'human' && s.guestId === guestId);
    if (idx < 0) throw new RuleError(msg('server.you-are-not-seated-in-this-match'));
    // an answer to a prompt that closed while it was on its way (its window ran out, or an earlier tap answered it):
    // the player's screen already gets the new state, so it is dropped rather than shown as an error (wiz-war-8sg)
    if ((action.type === 'respond' || action.type === 'choose') && m.state.pending[0]?.playerId !== `s${idx}`) return;
    this.apply(m, `s${idx}`, action);
    if (m.timeouts) m.timeouts[`s${idx}`] = 0;
  }

  private apply(m: Match, pid: string, action: Action, source: ActionSource = 'human') {
    const attrs = { [ATTR.matchId]: m.id, [ATTR.actionType]: action.type, [ATTR.actionSource]: source };
    const start = performance.now();
    this.obs.span('wizwar.match.action', { ...attrs, 'wizwar.player.id': pid }, () => this.applyInner(m, pid, action, source), { expected: isUserError });
    this.obs.count('actions', attrs);
    this.obs.time('actionDuration', start, { [ATTR.actionType]: action.type, [ATTR.actionSource]: source });
  }

  private applyInner(m: Match, pid: string, action: Action, source: ActionSource) {
    this.ensureCards(m);
    const s = m.state!;
    // a backup to roll back to if the action is refused (the log's entries are shared: they never change)
    const backup = copyState(s);
    try {
      this.obs.span('wizwar.engine.apply', { [ATTR.actionType]: action.type, 'wizwar.state.seq': s.seq }, () => applyActionMut(s, { playerId: pid, action }), { expected: isUserError });
    } catch (e) {
      m.state = backup;
      throw e;
    }
    m.actions.push({ playerId: pid, action });
    if (s.winner) {
      m.status = 'finished';
      m.finishedAt = this.now();
      this.opts.aiPool?.cancel(m.id);
      this.ended(m, action, source);
      this.broadcastLobby();
    }
    this.persistMatch(m);
    this.kick(m);
    this.broadcast(m);
    this.endIfNobodyLeft(m);
  }

  /**
   * Every human wizard is out (conceded, forfeited or killed) and gone (disconnected, nobody watching): the AI seats
   * would play the game out for no one, on the server's CPU (a 4 h staging soak showed the AI decision time, the
   * event loop and the CPU all climbing from matches nobody was in). The AI seats concede until one is left, so the
   * match ends through the normal path (winner, replay log, analytics, smoke purge).
   */
  private endIfNobodyLeft(m: Match) {
    const s = m.state;
    if (m.status !== 'playing' || !s || s.winner || m.spectators.size) return;
    const humans = m.seats.flatMap((x, i) => (x.kind === 'human' ? [{ seat: x, alive: !!s.players[i]?.alive }] : []));
    if (!humans.length || humans.some((h) => h.alive || h.seat.connected)) return;
    const ai = s.players.find((p) => p.alive && m.seats[Number(p.id.slice(1))]?.kind === 'ai');
    if (!ai) return;
    this.obs.event(
      EVT.matchAbandoned,
      { [ATTR.matchId]: m.id, [ATTR.matchStatus]: m.status, [ATTR.reason]: 'no_humans_left', 'wizwar.match.age': Math.round((Date.now() - m.createdAt) / 1000) },
      'INFO',
    );
    this.apply(m, ai.id, { type: 'concede' }, 'system');
  }

  private ended(m: Match, last: Action, source: ActionSource) {
    const s = m.state!;
    const w = m.seats[Number(String(s.winner).slice(1))];
    const outcome = !w ? 'none' : w.kind === 'ai' ? 'ai_won' : 'human_won';
    const how = last.type === 'concede' ? (source === 'human' ? 'concede' : source === 'timeout' ? 'forfeit_timeout' : 'forfeit') : 'victory';
    this.obs.event(EVT.matchEnded, {
      [ATTR.matchId]: m.id,
      'wizwar.match.outcome': outcome,
      [ATTR.reason]: how,
      'wizwar.match.turns': s.turn.number,
      'wizwar.match.actions': m.actions.length,
      'wizwar.match.players': m.seats.length,
      ...customAttrs(m),
      ...(m.startedAt !== undefined ? { 'wizwar.match.duration': Math.round((this.now() - m.startedAt) / 1000) } : {}),
    });
    this.obs.count('matchesEnded', { 'wizwar.match.outcome': outcome, [ATTR.reason]: how });
    if (m.settings.smoke) return void this.schedule(`smoke:${m.id}`, () => this.purgeSmoke(m), 0);
    if (this.opts.analytics && m.seed !== null)
      try {
        const at = this.now();
        this.opts.analytics.recordMatch({
          version: STORE_VERSION,
          appVersion: this.opts.version ?? 'unknown',
          rulesVersion: RULES_VERSION,
          id: m.id,
          hostId: '',
          status: 'finished',
          settings: m.settings,
          seats: m.seats,
          createdAt: m.startedAt ?? m.createdAt,
          updatedAt: at,
          seed: m.seed,
          actions: m.actions,
        });
      } catch (e) {
        this.obs.log('WARN', 'Could not record match analytics', { [ATTR.matchId]: m.id, 'error.type': (e as Error)?.name ?? 'Error' });
      }
  }

  /** A finished smoke match (scripts/smoke-deploy.mjs) leaves memory, and so do its humans' guest records. */
  private purgeSmoke(m: Match) {
    this.forget(m);
    let changed = false;
    for (const s of m.seats) {
      const g = s.kind === 'human' ? this.guests.get(s.guestId) : undefined;
      if (!g || (g.matchId && g.matchId !== m.id)) continue;
      for (const [t, x] of this.byToken) if (x === g) this.byToken.delete(t);
      this.guests.delete(g.id);
      changed = true;
    }
    if (changed) this.persistGuests();
  }

  /** Whose input the game is waiting for. */
  actor(m: Match): string | null {
    const s = m.state;
    if (!s || s.winner) return null;
    return s.pending[0]?.playerId ?? s.players[s.turn.active].id;
  }

  private aiControls(m: Match, pid: string): AIStyle | null {
    const seat = m.seats[Number(pid.slice(1))];
    if (!seat) return null;
    if (seat.kind === 'ai') return seat.style;
    if (seat.kind === 'human' && seat.aiTakeover) return 'tactical';
    return null;
  }

  private now() {
    return (this.opts.now ?? Date.now)();
  }

  /** Hold the clocks until every connected human's table is ready, or the load timeout passes (wiz-war-779). */
  private holdForLoad(m: Match) {
    m.ready ??= new Set();
    m.loadUntil = this.now() + (this.opts.loadTimeoutMs ?? LOAD_TIMEOUT_MS);
    this.schedule(
      `load:${m.id}`,
      () => {
        // stop waiting: whoever is still loading plays on the clock
        m.loadUntil = 0;
        if (m.status !== 'playing' || !m.loading) return;
        this.kick(m);
        this.broadcast(m);
      },
      this.opts.loadTimeoutMs ?? LOAD_TIMEOUT_MS,
    );
  }

  /** Whether a seated, connected human's client is still loading the table (computer players are always ready). */
  waitingForLoad(m: Match): boolean {
    if (!m.loadUntil || this.now() >= m.loadUntil) return false;
    return m.seats.some((s) => s.kind === 'human' && s.connected && !s.aiTakeover && !m.ready?.has(s.guestId));
  }

  /** Humans (not taken over by the AI) in the match: one means single player, where nothing moves while they load. */
  private soloHuman(m: Match): boolean {
    return m.seats.filter((s) => s.kind === 'human' && !s.aiTakeover).length === 1;
  }

  /** Multiplayer: remember what this player has seen, so a late table or a reconnect can replay what they missed. */
  private markBehind(m: Match, guestId: string) {
    if (!m.state || m.seats.filter((s) => s.kind === 'human').length < 2) return;
    m.behind ??= new Map();
    if (!m.behind.has(guestId)) m.behind.set(guestId, { state: structuredClone(m.state), at: m.actions.length });
  }

  /** The views of each move a player missed (the last CATCH_UP_MAX_VIEWS of them), from what they last saw. */
  private catchUpViews(m: Match, from: { state: GameState; at: number }, seat: string): GameView[] {
    const s = structuredClone(from.state);
    const missed = m.actions.slice(from.at);
    const views: GameView[] = [];
    missed.forEach((a, i) => {
      applyActionMut(s, a);
      if (missed.length - i <= CATCH_UP_MAX_VIEWS) views.push(viewFor(s, seat));
    });
    return views;
  }

  /** A client reports its table is ready (the setup veil is gone). */
  tableReady(guestId: string, matchId: string) {
    const m = this.matches.get(matchId);
    const idx = m ? m.seats.findIndex((s) => s.kind === 'human' && s.guestId === guestId) : -1;
    if (!m || m.status !== 'playing' || idx < 0) return;
    (m.ready ??= new Set()).add(guestId);
    const behind = m.behind?.get(guestId);
    m.behind?.delete(guestId);
    if (behind && m.state && m.actions.length > behind.at) {
      // replay what they missed; their own clock waits until they have watched it (or skipped it)
      try {
        const views = this.catchUpViews(m, behind, `s${idx}`);
        const last = behind.state.log;
        this.opts.send(guestId, { t: 'catchup', matchId: m.id, from: last.length ? last[last.length - 1].seq : -1, views, missed: m.actions.length - behind.at });
        (m.catchingUp ??= new Set()).add(guestId);
        this.schedule(`catchup:${m.id}:${guestId}`, () => this.caughtUp(guestId, m.id), this.opts.catchUpLimitMs ?? CATCH_UP_LIMIT_MS);
      } catch (e) {
        this.obs.log('WARN', 'catch-up replay failed', { [ATTR.matchId]: m.id, 'exception.message': (e as Error).message });
      }
    }
    if (!behind && !(m.loading && !this.waitingForLoad(m))) return;
    if (!this.waitingForLoad(m)) this.clearTimer(`load:${m.id}`);
    this.kick(m);
    this.broadcast(m);
  }

  /** A player finished (or skipped) their catch-up replay, or its time limit passed: their clock runs again. */
  caughtUp(guestId: string, matchId: string) {
    const m = this.matches.get(matchId);
    if (!m?.catchingUp?.delete(guestId)) return;
    this.clearTimer(`catchup:${m.id}:${guestId}`);
    if (m.status !== 'playing') return;
    this.kick(m);
    this.broadcast(m);
  }

  /** Schedule AI moves and human timeouts for whoever the game is waiting on. */
  kick(m: Match) {
    const pid = this.actor(m);
    this.clearTimer(`ai:${m.id}`);
    this.clearTimer(`timer:${m.id}`);
    m.timer = null;
    if (!pid || !m.state) return;
    const style = this.aiControls(m, pid);
    m.loading = this.waitingForLoad(m);
    // single player: the computer players wait for the table too (multiplayer: only the clocks do)
    if (style && !(m.loading && this.soloHuman(m))) {
      this.schedule(`ai:${m.id}`, () => this.aiStep(m, pid, style), this.opts.aiDelay ?? 500, true);
      return;
    }
    const s = m.state;
    const seat = m.seats[Number(pid.slice(1))];
    const watching = seat?.kind === 'human' && !!m.catchingUp?.has(seat.guestId);
    if (style) return;
    if (m.loading || watching) {
      // hold the turn clock with the time it has left; responses get a fresh clock anyway
      const c = m.turnClock;
      if (c && c.heldMs === undefined) c.heldMs = Math.max(0, c.deadline - this.now());
      return;
    }
    let timer: TimerInfo | null = null;
    if (s.pending.length) {
      // every new decision (counter spell, discard, choice) gets a fresh response clock
      if (m.settings.responseSeconds > 0) timer = { playerId: pid, kind: 'response', deadline: this.now() + m.settings.responseSeconds * 1000, turn: s.turn.number };
    } else if (m.settings.turnSeconds > 0) {
      // one clock for the whole turn: it keeps running across actions and other players' prompts
      const c = m.turnClock;
      if (c?.heldMs !== undefined) {
        c.deadline = this.now() + c.heldMs;
        delete c.heldMs;
      }
      timer = c && c.playerId === pid && c.turn === s.turn.number ? c : { playerId: pid, kind: 'turn', deadline: this.now() + m.settings.turnSeconds * 1000, turn: s.turn.number };
      m.turnClock = timer;
    }
    if (!timer) return;
    m.timer = timer;
    const seq = s.seq;
    const t = timer;
    this.schedule(`timer:${m.id}`, () => this.timeout(m, t, seq), Math.max(0, t.deadline - this.now()));
  }

  /** The awaited human ran out of time: resolve their pending decisions for them (counts as one timeout). */
  private timeout(m: Match, timer: TimerInfo, seq: number) {
    const s = m.state;
    if (!s || m.status !== 'playing' || s.seq !== seq || this.actor(m) !== timer.playerId) return;
    const pid = timer.playerId;
    m.timeouts ??= {};
    m.timeouts[pid] = (m.timeouts[pid] ?? 0) + 1;
    const seat = m.seats[Number(pid.slice(1))];
    const idx = Number(pid.slice(1));
    this.obs.event(EVT.timedOut, { ...this.seatAttrs(m, idx, seat?.kind === 'human' ? seat.guestId : undefined), [ATTR.reason]: timer.kind, 'wizwar.timeouts': m.timeouts[pid] }, 'WARN');
    if (m.timeouts[pid] >= MAX_TIMEOUTS && seat?.kind === 'human' && !seat.aiTakeover) {
      if (m.settings.disconnectPolicy === 'forfeit') {
        this.apply(m, pid, { type: 'concede' }, 'timeout');
        return;
      }
      seat.aiTakeover = true;
      this.obs.event(EVT.aiTakeover, { ...this.seatAttrs(m, idx, seat.guestId), [ATTR.reason]: 'timeouts' });
      this.kick(m);
      this.broadcast(m);
      return;
    }
    const startTurn = s.turn.number;
    // Resolve this player's decisions until someone else is up (or the turn moves on).
    for (let i = 0; i < 20 && m.status === 'playing' && this.actor(m) === pid; i++) {
      const pend = s.pending[0];
      let action: Action;
      if (pend?.kind === 'respond') action = { type: 'respond', cardId: null };
      else if (pend) action = this.decide(m, pid, 'tactical', s.seq) ?? listActions(s, pid)[0].action;
      else if (timer.kind === 'response' || s.turn.number !== startTurn) break;
      else if (s.turn.phase === 'moveCast') action = s.turn.activation ? { type: 'endActivation' } : { type: 'endMoveCast' };
      else action = listActions(s, pid).find((a) => a.action.type === 'draw')?.action ?? { type: 'draw', count: 0 };
      this.apply(m, pid, action, 'timeout');
      if (timer.kind === 'response') break;
    }
  }

  /** The AI's choice for `pid`, timed and traced. */
  private decide(m: Match, pid: string, style: AIStyle, seed: number) {
    const start = performance.now();
    const a = this.obs.span('wizwar.ai.decide', { [ATTR.matchId]: m.id, [ATTR.aiStyle]: style, 'wizwar.player.id': pid }, (span) => {
      const r = chooseAction(m.state!, pid, { style, seed, budgetMs: AI_BUDGET_MS });
      if (r) span.setAttribute(ATTR.actionType, r.type);
      return r;
    });
    this.obs.time('aiDecision', start, { [ATTR.aiStyle]: style });
    return a;
  }

  private aiStep(m: Match, pid: string, style: AIStyle) {
    if (m.status !== 'playing' || !m.state || this.actor(m) !== pid) return;
    const seed = m.state.seq * 7919 + Number(pid.slice(1));
    const pool = this.opts.aiPool;
    if (!pool) return this.aiApply(m, pid, this.decide(m, pid, style, seed));
    // off the event loop: the result only counts if the match is still where it was when the AI started thinking
    const s = m.state;
    const seq = s.seq;
    const live = () => m.status === 'playing' && m.state === s && s.seq === seq && this.actor(m) === pid;
    const span = this.obs.startSpan('wizwar.ai.decide', { [ATTR.matchId]: m.id, [ATTR.aiStyle]: style, 'wizwar.player.id': pid });
    const start = performance.now();
    void pool.decide({ matchId: m.id, state: s, playerId: pid, style, seed, budgetMs: AI_BUDGET_MS, live }).then(
      (r) => {
        span.setAttribute('wizwar.ai.where', r.where);
        if (r.action) span.setAttribute(ATTR.actionType, r.action.type);
        if (r.cancelled) span.setAttribute('wizwar.ai.cancelled', true);
        span.end();
        this.obs.time('aiDecision', start, { [ATTR.aiStyle]: style });
        if (r.cancelled || !live()) return;
        try {
          this.aiApply(m, pid, r.action);
        } catch (e) {
          // outside any timer: an escape here would be an unhandled rejection and end the process (wiz-war-czh.32)
          this.fault(m, 'ai', e);
        }
      },
      (e) => this.fault(m, 'ai', e, undefined, span),
    );
  }

  private aiApply(m: Match, pid: string, a: Action | null) {
    if (!m.state) return;
    try {
      if (a) return this.apply(m, pid, a, 'ai');
    } catch (e) {
      if (!isUserError(e)) throw e;
      this.obs.log('WARN', 'AI action refused', { [ATTR.matchId]: m.id, [ATTR.actionType]: a!.type, 'exception.message': String((e as Error).message) });
    }
    // fall back to a legal action so the game never stalls
    if (!this.unstick(m, pid, 'ai')) throw new RuleError(msg('server.no-legal-action'));
  }

  /**
   * Move a stuck match on: `pid`'s first accepted move among closing an open creature activation and their legal
   * actions (end-of-phase actions first). False if nothing was accepted.
   */
  private unstick(m: Match, pid: string, source: ActionSource): boolean {
    const s = m.state;
    if (!s) return false;
    const tries: Action[] = [];
    if (s.turn.activation && !s.pending.length && s.players[s.turn.active].id === pid) tries.push({ type: 'endActivation' });
    tries.push(
      ...listActions(s, pid)
        .map((x) => x.action)
        .reverse(),
    );
    for (const a of tries) {
      if (m.status !== 'playing' || this.actor(m) !== pid) return true;
      try {
        this.apply(m, pid, a, source);
        return true;
      } catch (e) {
        if (!isUserError(e)) throw e;
      }
    }
    return false;
  }

  /**
   * A timer or AI callback failed (wiz-war-czh.32). Never let it reach the process: log it (in its own span, so
   * with a trace id), count it (wizwar_match_faults_total, alerted on), then move the match on for whoever it was
   * waiting for, conceding for them if nothing else is accepted, or end that match. Other matches are untouched.
   */
  private fault(m: Match | undefined, kind: string, e: unknown, matchId = m?.id ?? '', aiSpan?: { end(): void }) {
    aiSpan?.end();
    const user = isUserError(e);
    try {
      this.obs.span('wizwar.match.fault', { [ATTR.matchId]: matchId, 'wizwar.fault.kind': kind }, () => {
        this.obs.count('matchFaults', { 'wizwar.fault.kind': kind, 'error.type': (e as Error)?.name ?? 'Error' });
        if (!user) this.obs.count('errors', { 'error.type': (e as Error)?.name ?? 'Error' });
        const s = m?.state;
        this.obs.event(
          EVT.matchError,
          {
            [ATTR.matchId]: matchId,
            'wizwar.timer.kind': kind,
            'exception.type': (e as Error)?.name ?? 'Error',
            'exception.message': String((e as Error)?.message ?? e),
            'exception.stacktrace': String((e as Error)?.stack ?? ''),
            ...(s ? { 'wizwar.state.seq': s.seq, 'wizwar.turn.phase': s.turn.phase, 'wizwar.creature.acting': !!s.turn.activation } : {}),
          },
          user ? 'WARN' : 'ERROR',
        );
        if (!m || m.status !== 'playing' || !m.state) return;
        const pid = this.actor(m);
        if (!pid) return;
        let moved = false;
        try {
          moved = this.unstick(m, pid, 'system') || (this.apply(m, pid, { type: 'concede' }, 'system'), true);
        } catch (e2) {
          this.obs.log('ERROR', 'Could not recover the match after a fault', { [ATTR.matchId]: m.id, 'exception.message': String((e2 as Error)?.message ?? e2) });
        }
        if (!moved) this.abort(m);
      });
    } catch (e3) {
      // the last line: whatever happens here stays in this match
      try {
        if (m) this.abort(m);
      } catch {
        // nothing more to do
      }
      this.obs.log('ERROR', 'Match fault handling failed', { [ATTR.matchId]: matchId, 'exception.message': String((e3 as Error)?.message ?? e3) });
    }
  }

  /** End a match that can't go on (a fault it couldn't recover from): its players are told, the others play on. */
  private abort(m: Match) {
    if (m.status !== 'playing') return;
    m.status = 'finished';
    m.finishedAt = this.now();
    this.opts.aiPool?.cancel(m.id);
    this.clearTimer(`ai:${m.id}`);
    this.clearTimer(`timer:${m.id}`);
    m.timer = null;
    this.obs.event(EVT.matchEnded, { [ATTR.matchId]: m.id, 'wizwar.match.outcome': 'none', [ATTR.reason]: 'fault' }, 'ERROR');
    this.obs.count('matchesEnded', { 'wizwar.match.outcome': 'none', [ATTR.reason]: 'fault' });
    this.persistMatch(m);
    this.broadcast(m);
    this.broadcastLobby();
  }

  broadcast(m: Match) {
    this.ensureCards(m);
    const targets: { guestId: string; seat: string | null }[] = [];
    m.seats.forEach((s, i) => {
      if (s.kind === 'human' && s.connected) targets.push({ guestId: s.guestId, seat: `s${i}` });
    });
    // never pull someone who has left back into the match (wiz-war-3e3.7)
    const here = (id: string) => this.guests.get(id)?.matchId === m.id;
    for (const g of m.spectators) targets.push({ guestId: g, seat: null });
    for (const t of targets) {
      if (!here(t.guestId)) continue;
      this.opts.send(t.guestId, { t: 'match', match: this.summary(m, t.guestId), seat: t.seat });
      if (m.state) {
        // a player still loading keeps seeing what they last saw: their catch-up replays the rest from there
        const behind = m.behind?.get(t.guestId);
        if (behind && !m.ready?.has(t.guestId)) {
          this.opts.send(t.guestId, this.stateMsg(t.guestId, m.id, viewFor(behind.state, t.seat), { actions: [], seat: t.seat, timer: null, loading: true }));
          continue;
        }
        const actions = t.seat ? listActions(m.state, t.seat) : [];
        const timer = m.timer ? { playerId: m.timer.playerId, kind: m.timer.kind, remainingMs: Math.max(0, m.timer.deadline - this.now()) } : null;
        this.opts.send(t.guestId, this.stateMsg(t.guestId, m.id, viewFor(m.state, t.seat), { actions, seat: t.seat, timer, ...(m.loading ? { loading: true } : {}) }));
      }
    }
  }

  /** A `state` message: the full view, or (protocol 5 clients that have this match's last view) a patch to it. */
  private stateMsg(
    guestId: string,
    matchId: string,
    view: GameView,
    rest: { actions: LegalAction[]; seat: string | null; timer: { playerId: string; kind: 'turn' | 'response'; remainingMs: number } | null; loading?: boolean },
  ): ServerMessage {
    if ((this.guests.get(guestId)?.protocol ?? 1) < PATCH_PROTOCOL) return { t: 'state', matchId, view, ...rest };
    // an action's English label is only a fallback for its message: protocol 5 clients show the message
    rest = { ...rest, actions: rest.actions.map((a) => (a.msg ? (({ label: _l, ...x }) => x)(a) : a) as LegalAction) };
    const prev = this.sentViews.get(guestId);
    const rev = (prev?.rev ?? 0) + 1;
    const { log, ...live } = view;
    this.sentViews.set(guestId, { matchId, rev, view: { ...structuredClone(live), log: [...log] } as GameView, actions: rest.actions });
    if (!prev || prev.matchId !== matchId) return { t: 'state', matchId, view, ...rest, rev };
    // the legal actions too, when a patch to the last list is smaller (mid-turn, most of them carry over)
    const { actions, ...others } = rest;
    const ap = diffView(prev.actions, actions);
    const actionsPart = !ap ? { actionsPatch: [] } : JSON.stringify(ap).length < JSON.stringify(actions).length ? { actionsPatch: ap } : { actions };
    return { t: 'state', matchId, ...others, ...actionsPart, base: prev.rev, rev, patch: diffView(prev.view, view) ?? [] };
  }

  /** The client couldn't apply a patch (wiz-war-i3m6): its next state is the full view, sent now. */
  resync(guestId: string, matchId: string) {
    this.sentViews.delete(guestId);
    const m = this.matches.get(matchId);
    if (m && this.guests.get(guestId)?.matchId === matchId) this.broadcast(m);
  }

  private mustGuest(id: string): Guest {
    const g = this.guests.get(id);
    if (!g) throw new RuleError(msg('server.unknown-guest'));
    return g;
  }
  private mustMatch(id: string): Match {
    const m = this.matches.get(id);
    if (!m) throw new RuleError(msg('server.no-such-match'));
    return m;
  }
}

/** The E2E_SCENARIO setting (tests only, never set in production), where there is a process environment. */
function e2eScenario(): string | undefined {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.E2E_SCENARIO;
}

/** Analytics and log tags for a match with a custom pack (kept in the stats, filterable: decision 8). */
/** The match's settings as log attributes: on `match.created` and again on `match.started`, where they are final. */
function settingsAttrs(s: MatchSettings): Record<string, string | number | string[]> {
  return {
    'wizwar.match.seats': s.maxPlayers,
    'wizwar.match.ai_fill': s.aiFill ?? 'none',
    'wizwar.match.side': s.side,
    'wizwar.match.victory_points': s.victoryPoints,
    'wizwar.match.disconnect_policy': s.disconnectPolicy,
    'wizwar.match.turn_seconds': s.turnSeconds,
    'wizwar.match.optional_rules': Object.entries(s.optionalRules ?? {})
      .filter(([, v]) => v)
      .map(([k, v]) => (v === true ? k : `${k}=${String(v)}`))
      .sort(),
    'wizwar.match.expansions': [...(s.expansions ?? [])].sort(),
    'wizwar.match.custom_spellbook': s.spellbook ? 'on' : 'off',
    'wizwar.match.deck': s.deck ?? 'schools',
  };
}

function customAttrs(m: Match): Record<string, string | boolean> {
  return {
    ...(m.custom ? { 'wizwar.match.custom_cards': true, 'wizwar.match.custom_pack': m.custom.hash ?? m.settings.customCards?.code ?? '' } : {}),
    ...(m.settings.smoke ? { 'wizwar.match.smoke': true } : {}),
  };
}

/** Chosen schools only from the match's expansions: a school whose expansion is off means 3 random schools. */
export function fitSchools(s: MatchSettings): MatchSettings {
  if (!s.schools) return s;
  const pool = selectableSchools(s.expansions);
  return s.schools.every((x) => pool.includes(x)) ? s : { ...s, schools: null };
}

/** Clean, bounded match settings from untrusted input (a client patch, an uploaded offline result). */
export function sanitizeSettings(p: Partial<MatchSettings>): Partial<MatchSettings> {
  const out: Partial<MatchSettings> = {};
  if (typeof p.name === 'string') out.name = p.name.slice(0, 40) || 'Wiz-War';
  if (p.maxPlayers !== undefined) out.maxPlayers = Math.min(4, Math.max(2, Math.floor(Number(p.maxPlayers))));
  if (p.side === 'A' || p.side === 'B') out.side = p.side;
  if (p.spellbook === null) out.spellbook = null;
  else if (p.spellbook !== undefined) {
    const g = (p.spellbook as { groups?: unknown })?.groups;
    // the host sets the groups; picks come only from draft(), so a patch never carries them
    out.spellbook = { groups: Array.isArray(g) ? g.slice(0, 4).map((x) => (x === 1 ? 1 : 0)) : [], picks: [] };
  }
  if (p.deck === null || p.deck === 'ninth-edition') out.deck = p.deck;
  if (Array.isArray(p.expansions)) out.expansions = EXPANSION_IDS.filter((e) => (p.expansions as unknown[]).includes(e));
  // 3 chosen schools (expansion schools too: checked against the match's expansions in fitSchools), or all 6 base
  // schools (Giant Book of Spells); anything else means 3 random schools
  if (p.schools === null || Array.isArray(p.schools)) {
    const all = selectableSchools(EXPANSION_IDS);
    const valid = Array.isArray(p.schools) ? [...new Set(p.schools.map(String))].filter((x) => all.includes(x)) : [];
    out.schools = valid.length === 3 || (valid.length === SELECTABLE_SCHOOLS.length && valid.every((x) => SELECTABLE_SCHOOLS.includes(x as never))) ? valid : null;
  }
  if (p.optionalRules !== undefined && typeof p.optionalRules === 'object' && p.optionalRules !== null) {
    const keys = ['unclutteredMinds', 'deadlyTreasures', 'heavyItems', 'permanentCreations', 'treasureHunters', 'teleportRule', 'refillHand', 'treasuresOnLair', 'reattackAfterCounter'] as const;
    out.optionalRules = Object.fromEntries(keys.filter((k) => (p.optionalRules as any)[k] === true).map((k) => [k, true]));
    const mc = (p.optionalRules as any).minotaurCharge;
    if (mc === 'always' || mc === 'never') out.optionalRules.minotaurCharge = mc;
  }
  // a blank or non-numeric value means the default, not NaN
  const num = (v: unknown, fallback: number) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? fallback : Math.floor(Number(v)));
  if (p.victoryPoints !== undefined) out.victoryPoints = Math.min(4, Math.max(2, num(p.victoryPoints, DEFAULT_SETTINGS.victoryPoints)));
  if (p.reconnectSeconds !== undefined) out.reconnectSeconds = Math.min(600, Math.max(5, num(p.reconnectSeconds, DEFAULT_SETTINGS.reconnectSeconds)));
  if (p.disconnectPolicy === 'ai' || p.disconnectPolicy === 'forfeit') out.disconnectPolicy = p.disconnectPolicy;
  if (p.responseSeconds !== undefined) out.responseSeconds = Math.min(300, Math.max(0, num(p.responseSeconds, DEFAULT_SETTINGS.responseSeconds)));
  if (p.turnSeconds !== undefined) {
    const t = num(p.turnSeconds, 0);
    out.turnSeconds = !t || t <= 0 ? 0 : Math.min(900, Math.max(30, t));
  }
  if (p.smoke === true) out.smoke = true;
  if (p.aiFill === null || p.aiFill === 'casual' || p.aiFill === 'tactical' || p.aiFill === 'competitive') out.aiFill = p.aiFill;
  if (p.customCards === null) out.customCards = null;
  else if (p.customCards !== undefined) {
    const c = p.customCards as Record<string, unknown>;
    if (!c || typeof c !== 'object' || typeof c.code !== 'string' || !CODE_RE.test(c.code.toUpperCase()) || (c.mode !== 'replaceSchool' && c.mode !== 'addToDeck'))
      throw new RuleError(msg('server.invalid-settings'));
    const replaces = typeof c.replaces === 'string' && SELECTABLE_SCHOOLS.includes(c.replaces as never) ? c.replaces : undefined;
    out.customCards = { code: c.code.toUpperCase(), mode: c.mode, ...(replaces ? { replaces } : {}) };
  }
  return out;
}
