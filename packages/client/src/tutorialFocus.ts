// What the guide is talking about (wiz-war-y5k) and the clicks a lesson's card takes (wiz-war-3e3.4.2.11), shared by
// the tutorial overlay, the 3D camera and the 2D board view. Pure: no React, and the DOM only in readUi().
import { edgeSquares, type BoardState, type Pos, type TutorialFocus, type TutorialHighlight, type TutorialStep } from '@wizwar/engine';
import { formatList, t } from './i18n';

/** The parts of a game state (or view) the focus needs. */
export interface FocusScene {
  board: Pick<BoardState, 'width' | 'height' | 'edges' | 'homes' | 'portals'>;
  players: { id: string; pos: Pos | null; alive?: boolean }[];
  treasures: { id: string; pos: Pos | null }[];
}

const between = (a: Pos, b: Pos): Pos[] => {
  if (a.x !== b.x && a.y !== b.y) return [a, b];
  const n = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const dx = Math.sign(b.x - a.x);
  const dy = Math.sign(b.y - a.y);
  return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + dx * i, y: a.y + dy * i }));
};

/** The board squares a focus covers (null for things off the board: the hand, piles, play areas, life dials). */
export function focusSquares(f: TutorialFocus, s: FocusScene): Pos[] | null {
  const at = (pid: string) => s.players.find((p) => p.id === pid)?.pos ?? null;
  switch (f.kind) {
    case 'wizard': {
      const p = at(f.player);
      return p ? [p] : [];
    }
    case 'home':
      return s.board.homes[f.player] ? [s.board.homes[f.player]] : [];
    case 'treasure': {
      const p = s.treasures.find((x) => x.id === `t-${f.owner}-${f.index}`)?.pos;
      return p ? [p] : [];
    }
    case 'square':
    case 'portal':
      return [f.pos];
    case 'door':
    case 'wall':
      return edgeSquares(f.key);
    case 'los': {
      const a = at(f.from);
      const b = at(f.to);
      return a && b ? between(a, b) : [];
    }
    default:
      return null;
  }
}

/** The board squares of a highlight (none for cards and controls): for framing a lesson card's target. */
export function highlightSquares(h: TutorialHighlight, s: FocusScene): Pos[] {
  switch (h.kind) {
    case 'wizard':
    case 'home':
      return focusSquares(h, s) ?? [];
    case 'treasure':
      return focusSquares(h, s) ?? [];
    case 'square':
      return [h.pos];
    case 'path':
      return h.squares;
    case 'edge':
      return edgeSquares(h.key);
    default:
      return [];
  }
}

/** The step's focus as overlay highlights (rings), for the things on the board. */
export function focusHighlights(focus: TutorialFocus[] | undefined, s: FocusScene): TutorialHighlight[] {
  const out: TutorialHighlight[] = [];
  for (const f of focus ?? []) {
    if (f.kind === 'door' || f.kind === 'wall') out.push({ kind: 'edge', key: f.key });
    else if (f.kind === 'wizard' || f.kind === 'home') out.push({ kind: f.kind, player: f.player });
    else if (f.kind === 'treasure') out.push({ kind: 'treasure', owner: f.owner, index: f.index });
    else if (f.kind === 'square' || f.kind === 'portal') out.push({ kind: 'square', pos: f.pos });
    else if (f.kind === 'los') out.push({ kind: 'path', squares: focusSquares(f, s) ?? [] });
  }
  return out;
}

/** The focus's name for the step's announcement ("the door", "Grimbald's treasure"). */
export function focusLabel(f: TutorialFocus, names: Record<string, string>, human: string): string {
  const who = (pid: string) => names[pid] ?? pid;
  const own = (pid: string, key: string) => t(pid === human ? `tutorial.focus.${key}Yours` : `tutorial.focus.${key}`, { name: who(pid) });
  switch (f.kind) {
    case 'wizard':
      return pidName(f.player, human, who);
    case 'home':
      return own(f.player, 'home');
    case 'treasure':
      return own(f.owner, 'treasure');
    case 'playArea':
      return own(f.player, 'playArea');
    case 'lifeDial':
      return own(f.player, 'lifeDial');
    case 'los':
      return t('tutorial.focus.los', { a: pidName(f.from, human, who), b: pidName(f.to, human, who) });
    case 'pile':
      return t(`tutorial.focus.${f.pile}`);
    default:
      return t(`tutorial.focus.${f.kind}`);
  }
}
const pidName = (pid: string, human: string, who: (p: string) => string) => (pid === human ? t('tutorial.focus.you') : who(pid));

/** "Look: the door and Grimbald." for the live region ('' when the step has no focus). */
export function focusAnnouncement(focus: TutorialFocus[] | undefined, names: Record<string, string>, human: string): string {
  if (!focus?.length) return '';
  return t('tutorial.focus.announce', { things: formatList([...new Set(focus.map((f) => focusLabel(f, names, human)))]) });
}

/** Why a step's focus can't be shown on its scene (empty when it's fine): for the data tests. */
export function focusProblems(focus: TutorialFocus[] | undefined, s: FocusScene): string[] {
  const out: string[] = [];
  const on = (p: Pos) => p.x >= 0 && p.y >= 0 && p.x < s.board.width && p.y < s.board.height;
  const player = (pid: string) => s.players.some((p) => p.id === pid);
  for (const f of focus ?? []) {
    const what = JSON.stringify(f);
    if ('player' in f && !player(f.player)) out.push(`${what}: no such wizard`);
    if (f.kind === 'los' && (!player(f.from) || !player(f.to))) out.push(`${what}: no such wizard`);
    if (f.kind === 'treasure' && !s.treasures.some((x) => x.id === `t-${f.owner}-${f.index}` && x.pos)) out.push(`${what}: no such treasure on the board`);
    if (f.kind === 'door' && s.board.edges[f.key]?.kind !== 'door') out.push(`${what}: not a door`);
    if (f.kind === 'wall' && !edgeSquares(f.key).every(on)) out.push(`${what}: not an edge on the board`);
    if (f.kind === 'portal' && !(s.board.portals ?? []).some((p) => [p.a, p.b].some((e) => e.pos.x === f.pos.x && e.pos.y === f.pos.y))) out.push(`${what}: no portal there`);
    if (f.kind === 'square' && !on(f.pos)) out.push(`${what}: off the board`);
    if (f.kind === 'home' && !s.board.homes[f.player]) out.push(`${what}: no home`);
  }
  return out;
}

/** What the game screen is showing right now, as far as leading the next click goes. */
export interface UiState {
  /** the card selected in the hand (its definition id) */
  selected: string | null;
  /** its panel of actions is open */
  inspect: boolean;
  /** an energy option is chosen in it (other than none) */
  energyChosen: boolean;
  /** aiming the selected card at the board */
  targeting: boolean;
  /** a confirmation dialog (casting, ending the phase) is open */
  confirm: boolean;
  /** the respond prompt is up */
  prompt: boolean;
  /** the counters it offers (definition ids) */
  offered: string[];
  /** the counter chosen in it (its definition id), and what it still asks */
  counter: string | null;
  counterTargets: boolean;
  counterConfirm: boolean;
}

export const IDLE_UI: UiState = {
  selected: null,
  inspect: false,
  energyChosen: false,
  targeting: false,
  confirm: false,
  prompt: false,
  offered: [],
  counter: null,
  counterTargets: false,
  counterConfirm: false,
};

/** The game screen's interaction state, read from its DOM (the overlay doesn't reach into the game's React state). */
export function readUi(doc: Document = document): UiState {
  const prompt = doc.querySelector('.game .overlay .prompt');
  const step = prompt?.querySelector('.respond-step');
  return {
    selected: doc.querySelector<HTMLElement>('.hand .selected[data-def]')?.dataset.def ?? null,
    inspect: !!doc.querySelector('.card-inspect[data-mode="actions"]'),
    energyChosen: !!doc.querySelector('.card-inspect .card-inspect-list [role="group"] .chip.on:not(:first-child)'),
    targeting: !!doc.querySelector('.target-chip'),
    confirm: !!doc.querySelector('dialog[open] .confirm-ok'),
    prompt: !!prompt,
    offered: Array.from(prompt?.querySelectorAll<HTMLElement>('.counter-choice[data-def]') ?? [], (el) => el.dataset.def!),
    counter: step ? (doc.querySelector<HTMLElement>('.game .overlay .prompt .respond-step [data-def]')?.dataset.def ?? '?') : null,
    counterTargets: !!step?.querySelector('.options .menu-item'),
    counterConfirm: !!step?.querySelector('.respond-confirm'),
  };
}

export type SubStepId = 'select' | 'putBack' | 'energy' | 'action' | 'aim' | 'target' | 'confirm' | 'counter' | 'counterBack' | 'counterTarget' | 'counterConfirm';

export interface SubStep {
  id: SubStepId;
  /** what to light up for this click */
  highlight: TutorialHighlight[];
  /** the guide's short line for it (null: the step's own line says it) */
  say: string | null;
}

/**
 * The next click of the lesson's card, from what the screen shows: select it → (an energy option) → its action or
 * Aim → the target on the board → confirm; in a respond prompt: the counter → its target → confirm. A different
 * card selected is put back first. Null when nothing is under way (the step's own highlights stand).
 */
export function subStep(step: Pick<TutorialStep, 'play' | 'highlight'>, ui: UiState): SubStep | null {
  const play = step.play;
  if (ui.confirm) return { id: 'confirm', highlight: [{ kind: 'control', id: 'confirm' }], say: 'tutorial.sub.confirm' };
  if (!play) return null;
  const card = play.card;
  if (play.counter) {
    if (!ui.prompt) return null;
    // a prompt where the lesson's card isn't offered (another spell, a second attack): nothing to lead
    if (!ui.counter && !ui.offered.includes(card)) return null;
    if (!ui.counter) return { id: 'counter', highlight: [{ kind: 'card', card }], say: 'tutorial.sub.counter' };
    if (ui.counter !== card) return { id: 'counterBack', highlight: [{ kind: 'control', id: 'counterBack' }], say: 'tutorial.sub.counterBack' };
    if (ui.counterTargets) return { id: 'counterTarget', highlight: [{ kind: 'control', id: 'counterTarget' }], say: 'tutorial.sub.counterTarget' };
    if (ui.counterConfirm) return { id: 'counterConfirm', highlight: [{ kind: 'control', id: 'counterConfirm' }], say: 'tutorial.sub.counterConfirm' };
    return null;
  }
  if (ui.prompt) return null;
  if (ui.selected && ui.selected !== card && (ui.inspect || ui.targeting)) return { id: 'putBack', highlight: [{ kind: 'control', id: 'putBack' }], say: 'tutorial.sub.putBack' };
  if (ui.selected === card && ui.targeting) return { id: 'target', highlight: play.target ?? [], say: 'tutorial.sub.target' };
  if (ui.selected === card && ui.inspect) {
    if (play.energy && !ui.energyChosen) return { id: 'energy', highlight: [{ kind: 'control', id: 'energyOption' }], say: 'tutorial.sub.energy' };
    if (play.target) return { id: 'aim', highlight: [{ kind: 'control', id: 'aim' }], say: 'tutorial.sub.aim' };
    return { id: 'action', highlight: [{ kind: 'control', id: play.boost ? 'boostAction' : 'cardAction' }], say: play.boost ? 'tutorial.sub.boost' : 'tutorial.sub.action' };
  }
  return null;
}

/** The step's first click, before anything is under way: the card in the hand (the step's line says it). */
export function selectHighlight(step: Pick<TutorialStep, 'play'>): TutorialHighlight[] {
  return step.play && !step.play.counter ? [{ kind: 'card', card: step.play.card }] : [];
}
