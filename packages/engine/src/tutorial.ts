// Tutorials (specs/006-rules-reference, US3): step data, scripted wizards and step completion checks. A tutorial is a
// normal match built from a MatchConfig with a fixed scenario (scenario.ts); the rules are unchanged. Text lives in
// data/locales/en.tutorial.json under the keys the steps name.
import advanced from '../../../data/tutorial/advanced.json';
import basic from '../../../data/tutorial/basic.json';
import maleficCurses from '../../../data/tutorial/malefic-curses.json';
import bestialForces from '../../../data/tutorial/bestial-forces.json';
import { applyActionMut, maxDraw } from './engine.js';
import { CARD_DEFS } from './data.js';
import { implKey } from './registry.js';
import { baseSpeed, canSee } from './rules.js';
import { newGameFromConfig } from './setup.js';
import { applyStepSetup, type StepSetupPlayer } from './scenario.js';
import type { WizardLook } from './look.js';
import type { Action, Dir, ExpansionId, GameEvent, GameState, MatchConfig, Modifier, PlayerId, Pos, Scenario, Target } from './types.js';

/** A condition on the game, checked after every action while a step is current. */
export type TutorialCheck =
  /** the player presses Next in the guide's bubble */
  | { kind: 'next' }
  /** a log event since the step began (`count` of them, default 1); `card` matches a card id or its rules key (e.g. 'fireball') */
  | { kind: 'event'; type: string; player?: PlayerId; card?: string; data?: Record<string, unknown>; minEnergy?: number; count?: number }
  /** carrying a treasure (of `owner`, if given) */
  | { kind: 'carrying'; player: PlayerId; owner?: PlayerId }
  | { kind: 'hasItem'; player: PlayerId; card: string }
  | { kind: 'speed'; player: PlayerId; atLeast: number }
  | { kind: 'life'; player: PlayerId; atMost?: number; atLeast?: number }
  /** standing on a square */
  | { kind: 'at'; player: PlayerId; pos: Pos }
  /** none of `from` (the living ones) can see the wizard */
  | { kind: 'hidden'; player: PlayerId; from: PlayerId[] }
  /** whether a lasting spell (`card`) cast by the wizard is in play */
  | { kind: 'effect'; player: PlayerId; card: string; present: boolean }
  /** whose turn it is (and in which phase, if given) */
  | { kind: 'turn'; player: PlayerId; phase?: GameState['turn']['phase'] }
  /** nothing on the stack and no decisions waiting */
  | { kind: 'settled' }
  | { kind: 'winner'; player: PlayerId }
  | { kind: 'dead'; player: PlayerId }
  /** a card in the wizard's hand: by definition id or rules key (`card`), or any card of a type (`type`, e.g. 'energy') */
  | { kind: 'holds'; player: PlayerId; card?: string; type?: string }
  | { kind: 'not'; of: TutorialCheck }
  | { kind: 'all'; of: TutorialCheck[] }
  | { kind: 'any'; of: TutorialCheck[] };

/** A way a step can no longer be done as asked: when `when` is met, the guide says `say` and Next moves on. */
export interface TutorialMissed {
  when: TutorialCheck;
  say: string;
}

/**
 * Guard rails: an action outside the lesson's intent ('endTurn': ending Move & Cast; 'pass': passing on a respond
 * prompt) is held once with a gentle "not yet" hint while the step isn't done (and `when`, if given, holds); doing it
 * again goes ahead, so the legal game is never blocked.
 */
export interface TutorialGuard {
  action: 'endTurn' | 'pass';
  when?: TutorialCheck;
}

/** One line of the run's trace (?tutorialDebug, tests): who did what during which step. */
export interface TutorialTraceEntry {
  seq: number;
  step: string;
  who: PlayerId | 'guide';
  scripted: boolean;
  what: string;
}

/** What the board and controls light up during a step. */
export type TutorialHighlight =
  | { kind: 'wizard'; player: PlayerId }
  | { kind: 'home'; player: PlayerId }
  | { kind: 'treasure'; owner: PlayerId; index: number }
  | { kind: 'square'; pos: Pos }
  | { kind: 'path'; squares: Pos[] }
  | { kind: 'edge'; key: string }
  | { kind: 'card'; card: string }
  /** a control in the interface, e.g. 'endMoveCast', 'draw', 'respond', 'pickUp', 'energy' */
  | { kind: 'control'; id: string };

/**
 * What the guide is talking about (wiz-war-y5k): lit up on the board in 2D and 3D, framed by the camera for the
 * step, named in the step's announcement. Board things carry their coordinates; table things name their owner.
 */
export type TutorialFocus =
  | { kind: 'wizard'; player: PlayerId }
  | { kind: 'home'; player: PlayerId }
  | { kind: 'treasure'; owner: PlayerId; index: number }
  | { kind: 'square'; pos: Pos }
  /** a door (the edge key) */
  | { kind: 'door'; key: string }
  /** a wall, or the edge a wall is about to go on */
  | { kind: 'wall'; key: string }
  /** a portal marker's square */
  | { kind: 'portal'; pos: Pos }
  /** the line of sight between two wizards (the squares between them) */
  | { kind: 'los'; from: PlayerId; to: PlayerId }
  | { kind: 'hand' }
  | { kind: 'pile'; pile: 'deck' | 'discard' }
  | { kind: 'playArea'; player: PlayerId }
  | { kind: 'lifeDial'; player: PlayerId };

/**
 * The card a lesson asks you to play, so the guide can lead each click (wiz-war-3e3.4.2.11): select it in the hand,
 * choose the action in its panel (`boost`: a Boost action; `energy`: pick an energy option first), aim and pick the
 * `target` on the board, confirm; or, with `counter`, pick it in the respond prompt, its target, and confirm.
 */
export interface TutorialPlay {
  card: string;
  target?: TutorialHighlight[];
  counter?: boolean;
  boost?: boolean;
  energy?: boolean;
}

export interface TutorialStep {
  id: string;
  /** locale keys (data/locales/en.tutorial.json) */
  title: string;
  say: string;
  /**
   * placeholders for `say` (and `missed`, `restart`): values naming a player id in `players` become that wizard's
   * name, values naming a card definition id become the card's name in the reader's language (the card helper)
   */
  params?: Record<string, string | number>;
  highlight: TutorialHighlight[];
  /** what the guide is talking about: highlighted, framed by the camera and announced (wiz-war-y5k) */
  focus?: TutorialFocus[];
  /** the card the lesson plays, led click by click (wiz-war-3e3.4.2.11) */
  play?: TutorialPlay;
  /** rules reference sections (data/locales/en.rules.json) behind the Why? button */
  rules: string[];
  /** the guide wizard's clip while speaking (data/art/clips.json) */
  clip: string;
  /**
   * The step's goal. Its event checks look back to the start of the tutorial, so a goal reached early (while the
   * guide was still talking, or out of order) still counts and the step moves straight on.
   */
  complete: TutorialCheck;
  /** the step can no longer be done as asked (event checks look from the step's start): say this and move on */
  missed?: TutorialMissed | TutorialMissed[];
  guard?: TutorialGuard[];
  /** wizards who can die during this step: their scenario minLife is lifted until the step ends */
  mortal?: PlayerId[];
  /**
   * A snapshot is taken as the step begins. When `when` is met (e.g. the human died) the game stops, the guide says
   * `say`, and Next (or restart()) puts the game back to the snapshot to try the step again.
   */
  restart?: { when: TutorialCheck; say: string };
  /** applied as the step begins, before its snapshot: cards the wizards must hold and their life */
  setup?: Record<PlayerId, StepSetupPlayer>;
  /** the last step: offers what to do next instead of a Next button */
  end?: { choices: { id: 'advanced' | 'match' | 'rules'; label: string }[] };
}

/** A scripted action: like an Action, but cards are named by definition id and found in the wizard's hand. */
export type ScriptAction =
  | { type: 'move'; dir: Dir }
  | { type: 'cast'; card: string; target: Target; energy?: string[]; modifiers?: Modifier[]; params?: Record<string, unknown> }
  | { type: 'useItem'; card: string; target: Target; energy?: string[]; params?: Record<string, unknown> }
  | { type: 'boost'; card: string }
  | { type: 'pickUp'; treasureOwner?: PlayerId }
  | { type: 'drop'; treasure: true }
  | { type: 'punch'; target: Target }
  | { type: 'endMoveCast' };

/** One turn of a scripted wizard: its actions in order (any that are not legal when reached are skipped). */
export interface ScriptTurn {
  actions: ScriptAction[];
  /** cards to draw in Discard & Draw (default 0, which keeps the stacked deck for the player) */
  draw?: number;
}

export interface WizardScript {
  /** turns in order, the first being the wizard's first turn in the tutorial; later turns idle */
  turns: ScriptTurn[];
  /** counters to play, in order, each time the wizard is asked to respond (on anyone's turn); then it passes */
  /** `target` defaults to the spell being responded to */
  respond?: { card: string; target?: Target; params?: Record<string, unknown> }[];
}

export interface TutorialPlayer {
  id: PlayerId;
  /** a locale key for scripted wizards' names; the human's name comes from the player */
  name?: string;
  scripted: boolean;
  look?: WizardLook;
}

export interface Tutorial {
  id: string;
  title: string;
  /** whether a wizard may die (the basic tutorial keeps everyone alive with minLife) */
  deathAllowed: boolean;
  players: TutorialPlayer[];
  /** `expansions`: the expansion lessons' match options (specs/013-malefic-curses) */
  match: { seed: number | string; side: 'A' | 'B'; schools: string[]; victoryPoints: number; expansions?: ExpansionId[] };
  scenario: Scenario;
  scripts: Record<PlayerId, WizardScript>;
  steps: TutorialStep[];
}

export const TUTORIALS: Record<string, Tutorial> = {
  basic: basic as unknown as Tutorial,
  advanced: advanced as unknown as Tutorial,
  'malefic-curses': maleficCurses as unknown as Tutorial,
  'bestial-forces': bestialForces as unknown as Tutorial,
};

/** The human player in a tutorial. */
export function tutorialHuman(t: Tutorial): PlayerId {
  return t.players.find((p) => !p.scripted)!.id;
}

/** The MatchConfig for a tutorial. `names` maps player ids to display names (scripted wizards' names translated). */
export function tutorialConfig(t: Tutorial, names: Record<PlayerId, string>, look?: WizardLook): MatchConfig {
  return {
    seed: t.match.seed,
    side: t.match.side,
    schools: t.match.schools,
    victoryPoints: t.match.victoryPoints,
    ...(t.match.expansions ? { expansions: t.match.expansions } : {}),
    players: t.players.map((p) => {
      const l = p.scripted ? p.look : look;
      return { id: p.id, name: names[p.id] ?? p.id, ...(l ? { look: l } : {}) };
    }),
    scenario: structuredClone(t.scenario),
  };
}

function cardMatches(defId: string | undefined, card: string): boolean {
  return !!defId && (defId === card || implKey(defId) === card);
}

function subset(have: unknown, want: unknown): boolean {
  if (want === null || typeof want !== 'object') return have === want;
  if (have === null || typeof have !== 'object') return false;
  return Object.entries(want as Record<string, unknown>).every(([k, v]) => subset((have as Record<string, unknown>)[k], v));
}

function eventMatches(ev: GameEvent, c: Extract<TutorialCheck, { kind: 'event' }>): boolean {
  if (ev.type !== c.type) return false;
  if (c.player && ev.playerId !== c.player) return false;
  if (c.card && !cardMatches(ev.data?.defId, c.card)) return false;
  if (c.data && !subset(ev.data, c.data)) return false;
  if (c.minEnergy !== undefined && !((ev.data?.energy ?? 1) >= c.minEnergy)) return false;
  return true;
}

/** Whether a check holds, looking at log events after `sinceSeq`. A 'next' check is never met by the game. */
export function checkMet(s: GameState, c: TutorialCheck, sinceSeq: number): boolean {
  const pl = (id: PlayerId) => s.players.find((p) => p.id === id);
  switch (c.kind) {
    case 'next':
      return false;
    case 'event':
      return s.log.filter((ev) => ev.seq > sinceSeq && eventMatches(ev, c)).length >= (c.count ?? 1);
    case 'carrying': {
      const t = pl(c.player)?.treasure;
      return !!t && (!c.owner || s.treasures.find((x) => x.id === t)?.ownerId === c.owner);
    }
    case 'hasItem':
      return !!pl(c.player)?.items.some((id) => cardMatches(s.cards[id]?.defId, c.card));
    case 'speed': {
      const p = pl(c.player);
      return !!p && baseSpeed(s, p) >= c.atLeast;
    }
    case 'life': {
      const p = pl(c.player);
      return !!p && p.alive && (c.atMost === undefined || p.life <= c.atMost) && (c.atLeast === undefined || p.life >= c.atLeast);
    }
    case 'at': {
      const p = pl(c.player);
      return !!p && p.alive && p.pos.x === c.pos.x && p.pos.y === c.pos.y;
    }
    case 'hidden': {
      const p = pl(c.player);
      return (
        !!p &&
        p.alive &&
        c.from.every((id) => {
          const o = pl(id);
          return !o?.alive || !canSee(s, o.pos, p.pos);
        })
      );
    }
    case 'effect':
      return s.effects.some((e) => e.casterId === c.player && cardMatches(e.defId, c.card)) === c.present;
    case 'turn':
      return s.players[s.turn.active]?.id === c.player && (!c.phase || s.turn.phase === c.phase);
    case 'settled':
      return !s.stack.length && !s.pending.length;
    case 'winner':
      return s.winner === c.player;
    case 'dead':
      return pl(c.player)?.alive === false;
    case 'holds':
      return !!pl(c.player)?.hand.some((id) => (!c.card || cardMatches(s.cards[id]?.defId, c.card)) && (!c.type || CARD_DEFS[s.cards[id]?.defId]?.type === c.type));
    case 'not':
      return !checkMet(s, c.of, sinceSeq);
    case 'all':
      return c.of.every((x) => checkMet(s, x, sinceSeq));
    case 'any':
      return c.of.some((x) => checkMet(s, x, sinceSeq));
  }
}

function findCard(s: GameState, pid: PlayerId, card: string, where: 'hand' | 'items' = 'hand'): string | undefined {
  const p = s.players.find((x) => x.id === pid)!;
  return p[where].find((id) => cardMatches(s.cards[id].defId, card));
}

/** Turn an action from a script into an engine Action, or null if the wizard lacks the card or treasure. */
export function resolveScriptAction(s: GameState, pid: PlayerId, a: ScriptAction): Action | null {
  switch (a.type) {
    case 'move':
    case 'punch':
    case 'endMoveCast':
      return a;
    case 'drop':
      return { type: 'drop', treasure: true };
    case 'boost': {
      const cardId = findCard(s, pid, a.card);
      return cardId ? { type: 'boost', cardId } : null;
    }
    case 'pickUp': {
      const p = s.players.find((x) => x.id === pid)!;
      const t = s.treasures.find((x) => !x.carriedBy && x.pos && x.pos.x === p.pos.x && x.pos.y === p.pos.y && (!a.treasureOwner || x.ownerId === a.treasureOwner));
      return t ? { type: 'pickUp', treasureId: t.id } : null;
    }
    case 'cast':
    case 'useItem': {
      const cardId = findCard(s, pid, a.card, a.type === 'cast' ? 'hand' : 'items');
      if (!cardId) return null;
      const energyCardIds: string[] = [];
      for (const e of a.energy ?? []) {
        const id = s.players.find((x) => x.id === pid)!.hand.find((c) => cardMatches(s.cards[c].defId, e) && !energyCardIds.includes(c) && c !== cardId);
        if (!id) return null;
        energyCardIds.push(id);
      }
      const base = { cardId, target: a.target, ...(energyCardIds.length ? { energyCardIds } : {}), ...(a.params ? { params: a.params } : {}) };
      return a.type === 'cast' ? { type: 'cast', ...base, ...(a.modifiers ? { modifiers: a.modifiers } : {}) } : { type: 'useItem', ...base };
    }
  }
}

/** Where each scripted wizard is in its script. Kept beside the game state (it is the script's, not the rules'). */
export type ScriptCursors = Record<PlayerId, { turn: number; next: number; responded: number }>;

/** The next action a scripted wizard takes now, or null when the game waits on someone who isn't scripted. */
export function nextScriptedAction(s: GameState, t: Tutorial, cursors: ScriptCursors): { playerId: PlayerId; action: Action; scripted: boolean } | null {
  if (s.winner) return null;
  const scripted = new Set(t.players.filter((p) => p.scripted).map((p) => p.id));
  const initial = (pid: PlayerId) => t.scenario.players?.[pid]?.turnsTaken ?? 0;
  const turnOf = (pid: PlayerId) => {
    const n = s.turnsTaken[pid] - initial(pid) - 1;
    const c = (cursors[pid] ??= { turn: n, next: 0, responded: 0 });
    if (c.turn !== n) Object.assign(c, { turn: n, next: 0 });
    return { c, script: t.scripts[pid]?.turns[n] };
  };
  const pend = s.pending[0];
  if (pend) {
    if (!scripted.has(pend.playerId)) return null;
    const pid = pend.playerId;
    if (pend.kind === 'respond') {
      const { c } = turnOf(pid);
      const r = t.scripts[pid]?.respond?.[c.responded];
      if (r) {
        c.responded++;
        const cardId = findCard(s, pid, r.card);
        if (cardId)
          return { playerId: pid, action: { type: 'respond', cardId, target: r.target ?? { kind: 'spell', frameId: pend.frameId }, ...(r.params ? { params: r.params } : {}) }, scripted: true };
      }
      return { playerId: pid, action: { type: 'respond', cardId: null }, scripted: false };
    }
    if (pend.kind === 'discardToLimit') {
      const p = s.players.find((x) => x.id === pid)!;
      return { playerId: pid, action: { type: 'discard', cardIds: p.hand.slice(0, pend.count) }, scripted: false };
    }
    return { playerId: pid, action: { type: 'choose', optionIds: pend.options.slice(0, pend.min ?? pend.pick ?? 1).map((o) => o.id) }, scripted: false };
  }
  const active = s.players[s.turn.active];
  if (!scripted.has(active.id) || s.stack.length) return null;
  const { c, script } = turnOf(active.id);
  if (s.turn.phase === 'moveCast') {
    while (script && c.next < script.actions.length) {
      const action = resolveScriptAction(s, active.id, script.actions[c.next++]);
      if (action) return { playerId: active.id, action, scripted: true };
    }
    return { playerId: active.id, action: { type: 'endMoveCast' }, scripted: false };
  }
  if (s.turn.phase === 'discardDraw') {
    return { playerId: active.id, action: { type: 'draw', count: Math.min(script?.draw ?? 0, maxDraw(s, active)) }, scripted: false };
  }
  return null;
}

export type TutorialStatus = 'playing' | 'done' | 'left';

/** The step's ways to be missed, as a list. */
export function stepMissed(st: TutorialStep): TutorialMissed[] {
  return !st.missed ? [] : Array.isArray(st.missed) ? st.missed : [st.missed];
}

/** A short description of an action for the trace. */
function describe(a: Action): string {
  switch (a.type) {
    case 'move':
      return `move ${a.dir}`;
    case 'respond':
      return a.cardId ? `respond ${a.cardId}` : 'pass';
    case 'cast':
    case 'useItem':
      return `${a.type} ${a.cardId} → ${JSON.stringify(a.target)}${a.energyCardIds?.length ? ` +${a.energyCardIds.join(',')}` : ''}`;
    case 'draw':
      return `draw ${a.count}`;
    default:
      return a.type;
  }
}

const TRACE_MAX = 300;

/**
 * A tutorial in progress: the game, the current step and the scripted wizards. The human acts with act(); the
 * scripted wizards then play until the human is needed, and the current step advances when its check is met.
 *
 * Staying in step with the player (wiz-war-3e3.4.2.10): a step's goal counts if it was reached at any time in the
 * tutorial (early, or while the guide talked), so the guide never asks for something already done; a step that can
 * no longer be done as asked is `missed` (the guide says so, the scripted wizards wait, Next moves on); a won game
 * jumps to the end; scripted wizards never act while the guide talks; and guards hold an action outside the lesson
 * once with a hint (hint()).
 */
export class TutorialRun {
  readonly tutorial: Tutorial;
  readonly human: PlayerId;
  state: GameState;
  stepIndex = 0;
  /** log sequence when the current step began (its missed and restart checks look after this) */
  stepSeq = 0;
  /** log sequence when the tutorial began (step goals look after this) */
  readonly lessonSeq: number;
  /** the current step was missed: the guide says `missedSay` and Next moves on */
  missed = false;
  missedSay: string | null = null;
  status: TutorialStatus = 'playing';
  cursors: ScriptCursors = {};
  /** every action applied, for replays (the engine is deterministic); a restart drops the actions it undoes */
  actions: { playerId: PlayerId; action: Action }[] = [];
  /** the current step's restart condition was met (e.g. the human died): Next restarts the step */
  fallen = false;
  /** how many times a step has been restarted */
  restarts = 0;
  /** every action and step change, newest last (the last 300), for ?tutorialDebug and tests */
  trace: TutorialTraceEntry[] = [];
  /** guards already shown in this step (a second try goes ahead) */
  private warned = new Set<string>();
  /** the game as the current step began, for steps that can restart */
  private snapshot: { state: GameState; cursors: ScriptCursors; actions: number; stepSeq: number } | null = null;

  /**
   * Paced runs (the client) don't play the scripted wizards straight away: the caller calls tick() for each of their
   * actions, with a natural delay between them. Unpaced runs (tests, tools) settle at once.
   */
  readonly paced: boolean;

  constructor(t: Tutorial, names: Record<PlayerId, string>, look?: WizardLook, opts: { paced?: boolean } = {}) {
    this.paced = !!opts.paced;
    this.tutorial = t;
    this.human = tutorialHuman(t);
    this.state = newGameFromConfig(tutorialConfig(t, names, look));
    this.stepSeq = this.lessonSeq = this.state.seq;
    this.note('guide', `step ${this.step?.id}`);
    this.beginStep();
    this.settle();
  }

  get step(): TutorialStep | null {
    return this.tutorial.steps[this.stepIndex] ?? null;
  }

  /** The human's action. Throws the engine's RuleError when it isn't legal. */
  act(action: Action) {
    this.apply(this.human, action, false);
    this.settle();
  }

  /**
   * Whether the human's action is outside the current step's intent: the "not yet" hint's locale key the first time
   * (the caller shows it and doesn't act), null otherwise (and on the second try, which goes ahead).
   */
  hint(action: Action): string | null {
    const st = this.step;
    if (!st?.guard || this.status !== 'playing' || this.missed || this.fallen) return null;
    const kind = action.type === 'endMoveCast' ? 'endTurn' : action.type === 'respond' && !action.cardId ? 'pass' : null;
    if (!kind) return null;
    const g = st.guard.find((x) => x.action === kind);
    if (!g || this.warned.has(kind)) return null;
    if (st.complete.kind !== 'next' && checkMet(this.state, st.complete, this.lessonSeq)) return null;
    if (g.when && !checkMet(this.state, g.when, this.stepSeq)) return null;
    // passing on your own spell (the stack's top is yours) is never held
    if (kind === 'pass' && this.state.stack.at(-1)?.casterId === this.human) return null;
    this.warned.add(kind);
    this.note('guide', `hint ${kind}`);
    return `tutorial.guard.${kind}`;
  }

  /** Next in the guide's bubble: finishes a read-only step, moves on from a missed one, or restarts after a fall. */
  next() {
    const st = this.step;
    if (!st || this.status !== 'playing') return;
    if (this.fallen) return this.restart();
    if (st.complete.kind !== 'next' && !this.missed) return;
    this.note('guide', this.missed ? 'next (missed)' : 'next');
    if (st.end) {
      this.status = 'done';
      return;
    }
    this.advanceStep();
    this.settle();
  }

  /** Skip the current step, whatever its check. */
  skip() {
    if (this.status !== 'playing') return;
    if (this.fallen) this.restart();
    this.note('guide', 'skip');
    if (this.step?.end) this.status = 'done';
    else this.advanceStep();
    this.settle();
  }

  leave() {
    this.status = 'left';
  }

  /** Put the game back to how it was as the current step began (only for steps with `restart`). */
  restart() {
    if (this.status !== 'playing' || !this.snapshot) return;
    const snap = this.snapshot;
    this.state = structuredClone(snap.state);
    this.cursors = structuredClone(snap.cursors);
    this.actions.length = snap.actions;
    this.stepSeq = snap.stepSeq;
    this.missed = false;
    this.missedSay = null;
    this.fallen = false;
    this.warned.clear();
    this.restarts++;
    this.note('guide', `restart ${this.step?.id}`);
    this.settle();
  }

  private note(who: PlayerId | 'guide', what: string, scripted = false) {
    this.trace.push({ seq: this.state.seq, step: this.step?.id ?? '', who, scripted, what });
    if (this.trace.length > TRACE_MAX) this.trace.splice(0, this.trace.length - TRACE_MAX);
  }

  private apply(playerId: PlayerId, action: Action, scripted: boolean) {
    applyActionMut(this.state, { playerId, action });
    this.actions.push({ playerId, action: structuredClone(action) });
    this.note(playerId, describe(action), scripted);
  }

  private advanceStep() {
    this.stepIndex = Math.min(this.stepIndex + 1, this.tutorial.steps.length - 1);
    this.stepSeq = this.state.seq;
    this.missed = false;
    this.missedSay = null;
    this.fallen = false;
    this.warned.clear();
    this.note('guide', `step ${this.step?.id}`);
    this.beginStep();
  }

  /** Lift minLife for the step's mortal wizards (restoring the scenario's for the rest) and take a snapshot if needed. */
  private beginStep() {
    const st = this.step;
    const mortal = new Set(st?.mortal ?? []);
    for (const [pid, sp] of Object.entries(this.tutorial.scenario.players ?? {})) {
      if (sp.minLife === undefined) continue;
      const floors = (this.state.minLife ??= {});
      if (mortal.has(pid)) delete floors[pid];
      else floors[pid] = sp.minLife;
    }
    if (st?.setup) applyStepSetup(this.state, st.setup);
    this.snapshot = st?.restart ? { state: structuredClone(this.state), cursors: structuredClone(this.cursors), actions: this.actions.length, stepSeq: this.stepSeq } : null;
  }

  /** Mark the current step done or missed if its check is met; returns true if the step changed. */
  private evaluate(): boolean {
    const st = this.step;
    if (!st || this.missed || this.fallen || st.end) return false;
    if (st.restart && checkMet(this.state, st.restart.when, this.stepSeq)) {
      this.fallen = true;
      this.note('guide', 'fallen');
      return false;
    }
    if (st.complete.kind !== 'next' && checkMet(this.state, st.complete, this.lessonSeq)) {
      this.advanceStep();
      return true;
    }
    // the game is over (won early, out of order): on to the end, through any steps it completes
    if (this.state.winner) {
      this.note('guide', `resync (won) from ${st.id}`);
      this.advanceStep();
      return true;
    }
    const m = stepMissed(st).find((x) => checkMet(this.state, x.when, this.stepSeq));
    if (m) {
      this.missed = true;
      this.missedSay = m.say;
      this.note('guide', `missed: ${m.say}`);
    }
    return false;
  }

  /** Whether a scripted wizard is due to act (the guide isn't talking and the game waits on a scripted wizard). */
  get scriptedTurn(): boolean {
    while (this.evaluate());
    const st = this.step;
    if (this.status !== 'playing' || !st || st.complete.kind === 'next' || this.missed || this.fallen) return false;
    return !!nextScriptedAction(structuredClone(this.state), this.tutorial, structuredClone(this.cursors));
  }

  /** One scripted wizard's action (paced runs); returns false when none was due. Steps are checked after it. */
  tick(): boolean {
    while (this.evaluate());
    const st = this.step;
    if (this.status !== 'playing' || !st || st.complete.kind === 'next' || this.missed || this.fallen) return false;
    const n = nextScriptedAction(this.state, this.tutorial, this.cursors);
    if (!n) return false;
    try {
      this.apply(n.playerId, n.action, true);
    } catch (e) {
      // a scripted move that isn't legal (the board changed): skip it; a fallback that fails is a script bug
      this.note(n.playerId, `skipped ${describe(n.action)}`, true);
      if (!n.scripted) throw e;
    }
    while (this.evaluate());
    return true;
  }

  /** Run scripted wizards and step checks until the human is needed (paced runs only check the steps). */
  private settle() {
    if (this.paced) {
      while (this.evaluate());
      return;
    }
    for (let guard = 0; guard < 500; guard++) if (!this.tick()) return;
    throw new Error('tutorial scripts did not settle');
  }
}
