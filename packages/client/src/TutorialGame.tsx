// The tutorial (specs/006-rules-reference US3, docs/architecture/tutorial.md): a TutorialRun from the shared engine,
// played entirely in the browser, shown through the normal game screen (Game.tsx) with the guide's overlay in its
// reserved slot. Scripted wizards act one action at a time with a natural delay; steps advance on the run's checks.
// Loaded lazily (App.tsx), with the game screen.
import {
  CARD_DEFS,
  checkMet,
  stepMissed,
  edgeSegment,
  edgeSquares,
  listActions,
  RuleError,
  TUTORIALS,
  TutorialRun,
  viewFor,
  type Action,
  type TutorialFocus,
  type TutorialHighlight,
  type TutorialStep,
  type WizardLook,
} from '@wizwar/engine';
import { lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Api, St } from './App';
import { Game } from './Game';
import { guideClip, pointClip, type GuideClip } from './guide';
import { registerMessages, cardName, msgText, t } from './i18n';
import { useSetting } from './settings';
import { uxEvent, warn } from './telemetry';
import { navigate } from './rulesData';
import { Loading, Button, Dialog, Panel, Toast, ToastRegion, useReducedMotion } from './ui';
import { guideFits, guidePlacement, type Box, type Placement } from './tutorialLayout';
import { useGuideVoice } from './guideVoice';
import { Highlights, type Ring as HighlightRing } from './GuideHighlights';
import { clearTutorialFocus, projectPoints, setTutorialFocus, tablePointsOf, type TutorialCameraFocus } from './cameraBus';
import { focusAnnouncement, focusHighlights, focusSquares, highlightSquares, subStep, readUi, type FocusScene, type SubStep } from './tutorialFocus';
import enTutorial from '../../../data/locales/en.tutorial.json';
import './tutorial.css';
import { BubbleToggle, useBubbleCollapse } from './bubbleCollapse';
import { where } from './diagnostics';

const GuideWizard = lazy(() => import('./GuideWizard'));
// the tutorial's text comes with its chunk
registerMessages(enTutorial);

/** Pause before each scripted wizard's action (ms): long enough to follow, short enough not to drag. `?pace=` sets it. */
export function scriptedDelay(): number {
  const q = Number(new URLSearchParams(location.search).get('pace'));
  return Number.isFinite(q) && q >= 0 && location.search.includes('pace=') ? q : 700;
}
/** `?tutorialDebug`: an overlay with the step, its checks and the trace of actions (window.__tutorialDebug too). */
export const tutorialDebug = typeof location !== 'undefined' && new URLSearchParams(location.search).has('tutorialDebug');
/** A guarded action pressed again this soon after its hint is a double click, not a second try (ms). */
const HINT_REPEAT_MS = 600;
/** A guide button pressed this soon after a press on the step before is the end of a double click (ms). */
const NEXT_REPEAT_MS = 350;
/** How long the guide's place must hold still before it first shows (longer than its 500 ms re-check). */
const SETTLE_MS = 600;
/** The longest the guide waits for its corner to hold still before it shows anyway. */
const SETTLE_MAX_MS = 3000;
/** The longest a press holds the guide still (a release the page never sees). */
const HOLD_MAX_MS = 2000;

/** Longest the scripted wizards wait for the table to be ready (as the server's LOAD_TIMEOUT_MS). */
const TABLE_WAIT_MS = 60_000;

/** A scripted action that fails is skipped past after this many retries, so no step waits forever. */
const MAX_TICK_FAILURES = 3;

const DONE_KEY = 'wizwar.tutorial.done';
/** Tutorials finished on this device (the menu marks them; Advanced is always available, Basic is suggested first). */
export function finishedTutorials(): string[] {
  try {
    return JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}
function markFinished(id: string) {
  try {
    localStorage.setItem(DONE_KEY, JSON.stringify([...new Set([...finishedTutorials(), id])]));
  } catch {
    // private mode: nothing to remember
  }
}

/** The run, re-rendered on every change, with its scripted wizards paced on a timer. */
export function useTutorialRun(id: string, name: string, look: WizardLook | undefined) {
  const tut = TUTORIALS[id];
  const names = useMemo(() => {
    const out: Record<string, string> = {};
    for (const p of tut.players) out[p.id] = p.scripted ? t(p.name ?? p.id) : name;
    return out;
  }, [tut, name]);
  const [run] = useState(() => new TutorialRun(tut, names, look, { paced: true }));
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const failures = useRef(0);
  /** the guide's "not yet" hint for an action outside the lesson (shown in the bubble until the next change) */
  const [hint, setHint] = useState<{ key: string; at: number; step: number } | null>(null);
  // the scripted wizards wait until the table is up (the setup veil has lifted), or TABLE_WAIT_MS at most (wiz-war-19o)
  const [tableReady, setTableReady] = useState(false);
  const ready = useCallback(() => setTableReady(true), []);
  useEffect(() => {
    const h = setTimeout(ready, TABLE_WAIT_MS);
    return () => clearTimeout(h);
  }, [ready]);
  useEffect(() => {
    if (!run.scriptedTurn || !tableReady) return;
    const h = setTimeout(() => {
      try {
        run.tick();
        failures.current = 0;
      } catch (e) {
        warn('wizwar.client.tutorial.script', 'scripted action failed', { 'exception.message': (e as Error).message });
        if (++failures.current >= MAX_TICK_FAILURES) {
          failures.current = 0;
          run.skip();
        }
      }
      bump();
    }, scriptedDelay());
    return () => clearTimeout(h);
  }, [run, version, bump, tableReady]);
  const act = useCallback(
    (a: Action) => {
      // a guarded action is held once with a hint; pressing it again (not a double click) goes ahead
      if (hint && hint.step === run.stepIndex && Date.now() - hint.at < HINT_REPEAT_MS) return;
      const h = run.hint(a);
      if (h) {
        setHint({ key: h, at: Date.now(), step: run.stepIndex });
        bump();
        return;
      }
      setHint(null);
      try {
        run.act(a);
        setError(null);
      } catch (e) {
        setError(e instanceof RuleError && e.msg ? msgText(e.msg) : (e as Error).message);
      }
      bump();
    },
    [run, bump, hint],
  );
  useEffect(() => {
    if (!tutorialDebug) return;
    (window as unknown as { __tutorialDebug: unknown }).__tutorialDebug = {
      step: run.step?.id,
      index: run.stepIndex,
      missed: run.missed,
      fallen: run.fallen,
      status: run.status,
      trace: run.trace,
      turn: { player: run.state.players[run.state.turn.active]?.id, phase: run.state.turn.phase },
    };
  }, [run, version]);
  // tutorial funnel (wiz-war-zkq): each step reached, the run completed, or left part way
  const stepId = run.step?.id ?? String(run.stepIndex);
  where.tutorial = { id: run.tutorial.id, step: stepId };
  const funnel = (outcome: string, step = stepId) => uxEvent('wizwar.ux.tutorial', { 'wizwar.tutorial.id': id, 'wizwar.tutorial.step': step, 'wizwar.tutorial.outcome': outcome });
  const lastStep = useRef(stepId);
  lastStep.current = stepId;
  useEffect(() => funnel('reached'), [stepId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (run.status === 'done') funnel('completed');
  }, [run.status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => void (run.status !== 'done' && funnel('left', lastStep.current)), [run]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownHint = hint && hint.step === run.stepIndex && !run.missed && !run.fallen ? hint.key : null;
  return { run, version, act, bump, names, error, hint: shownHint, clearError: () => setError(null), ready, tableReady };
}

/** The step's text params: player ids become their names, card ids the card's name in the language in use. */
export function stepParams(step: TutorialStep, names: Record<string, string>) {
  return Object.fromEntries(Object.entries(step.params ?? {}).map(([k, v]) => [k, typeof v === 'string' ? (names[v] ?? (CARD_DEFS[v] ? cardName(v) : v)) : v]));
}

/** Text with the highlighted cards' names in bold (rich text for card names). */
function richText(text: string, cards: string[]): ReactNode[] {
  const names = [...new Set(cards.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!names.length) return [text];
  const re = new RegExp(`(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  return text.split(re).map((part, i) =>
    names.includes(part) ? (
      <strong key={i} className="guide-card">
        {part}
      </strong>
    ) : (
      part
    ),
  );
}

/** A box on screen, with what it lights up (for tests: `data-kind` on its ring). */
type Ring = HighlightRing;
/** A pop-up the guide must not cover, or (soft) something it keeps off only when it can. */
type Obstacle = Box & { soft?: boolean };

const SQUARE_3D = (p: { x: number; y: number }, tall = 0): [number, number, number][] => [
  [p.x, 0, p.y],
  [p.x + 1, 0, p.y],
  [p.x, 0, p.y + 1],
  [p.x + 1, 0, p.y + 1],
  ...(tall ? ([[p.x + 0.5, tall, p.y + 0.5]] as [number, number, number][]) : []),
];

/** The screen box round some world points, from the 3D camera (null when none is on screen). */
function projectedBox(pts: [number, number, number][]): Box | null {
  const ps = (projectPoints(pts) ?? []).filter((p): p is { x: number; y: number } => !!p);
  if (!ps.length) return null;
  const xs = ps.map((p) => p.x);
  const ys = ps.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  // never smaller than a finger: a far square still gets a ring you can see
  const w = Math.max(28, Math.max(...xs) - x);
  const h = Math.max(28, Math.max(...ys) - y);
  return { x: x - (w - (Math.max(...xs) - x)) / 2, y: y - (h - (Math.max(...ys) - y)) / 2, w, h };
}

/** Controls of the game screen the guide leads, by id (data-tutorial ones are found by that attribute). */
const CONTROLS: Record<string, string> = {
  aim: '.card-inspect .card-target',
  cardAction: '.card-inspect .card-action:not(.card-target)',
  boostAction: '.card-inspect .card-action:not(.card-target)',
  energyOption: '.card-inspect .card-inspect-list [role="group"] .chip',
  putBack: '.card-inspect .card-inspect-cancel, .target-chip .row button.small',
  confirm: 'dialog[open] .confirm-ok',
  counterBack: '.game .overlay .prompt .respond-step > .row:last-child > button:first-child',
  counterTarget: '.game .overlay .prompt .respond-step .options .menu-item',
  counterConfirm: '.game .overlay .prompt .respond-confirm',
};

/**
 * The on-screen boxes of a step's highlights and focus: on the 2D board its squares, wizards and treasures; on the
 * 3D board the same things projected through the camera; cards; controls; the hand, piles, play areas and dials.
 */
function highlightBoxes(hl: TutorialHighlight[], focus: TutorialFocus[], scene: FocusScene): Ring[] {
  const out: Ring[] = [];
  let kind = '';
  const push = (b: Box | null) => b && out.push({ ...b, kind });
  const add = (el: Element | null | undefined) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) push({ x: r.left, y: r.top, w: r.width, h: r.height });
  };
  const all = (sel: string) => document.querySelectorAll(sel).forEach(add);
  const flat = !!document.querySelector('.board-wrap [data-sq]');
  const sqEl = (p: { x: number; y: number }) => document.querySelector(`.board-wrap [data-sq="${p.x},${p.y}"]`);
  const sq = (p: { x: number; y: number }, tall = 0) => (flat ? add(sqEl(p)) : push(projectedBox(SQUARE_3D(p, tall))));
  const at = (pid: string) => scene.players.find((p) => p.id === pid)?.pos ?? null;
  for (const h of hl) {
    kind = h.kind === 'control' ? `control:${h.id}` : h.kind;
    switch (h.kind) {
      case 'wizard': {
        if (flat) add(document.querySelector(`.board-wrap [data-player="${h.player}"]`));
        else if (at(h.player)) sq(at(h.player)!, 1.1);
        break;
      }
      case 'home':
        if (scene.board.homes[h.player]) sq(scene.board.homes[h.player]);
        break;
      case 'treasure': {
        const id = `t-${h.owner}-${h.index}`;
        const pos = scene.treasures.find((x) => x.id === id)?.pos;
        if (flat) add(document.querySelector(`.board-wrap [data-treasure="${id}"]`));
        else if (pos) sq(pos, 0.6);
        break;
      }
      case 'square':
        sq(h.pos);
        break;
      case 'path':
        h.squares.forEach((p) => sq(p));
        break;
      case 'edge': {
        if (!flat) {
          const [a, b] = edgeSegment(h.key);
          push(
            projectedBox([
              [a.x, 0, a.y],
              [b.x, 0, b.y],
              [a.x, 0.9, a.y],
              [b.x, 0.9, b.y],
            ]),
          );
          break;
        }
        const [a, b] = edgeSquares(h.key).map((p) => sqEl(p)?.getBoundingClientRect());
        if (a && b) {
          const cx = (a.left + a.right + b.left + b.right) / 4;
          const cy = (a.top + a.bottom + b.top + b.bottom) / 4;
          const s = Math.min(a.width, a.height) * 0.6;
          push({ x: cx - s / 2, y: cy - s / 2, w: s, h: s });
        }
        break;
      }
      case 'card':
        // in the respond prompt when it's up (the hand is behind it), else in the hand
        all(document.querySelector('.game .overlay .prompt') ? `.prompt [data-def="${h.card}"]` : `.hand [data-def="${h.card}"]`);
        break;
      case 'control':
        if (h.id === 'energy') document.querySelectorAll<HTMLElement>('.hand [data-def]').forEach((el) => CARD_DEFS[el.dataset.def!]?.type === 'energy' && add(el));
        else if (CONTROLS[h.id]) add(document.querySelector(CONTROLS[h.id]));
        else all(`[data-tutorial="${h.id}"]`);
        break;
    }
  }
  // the focus's things off the board: the hand, and in 3D the piles, play areas and life dials on the table
  for (const f of focus) {
    kind = `focus:${f.kind}`;
    if (f.kind === 'hand') add(document.querySelector('.stage .hand'));
    else if (f.kind === 'pile' || f.kind === 'playArea' || f.kind === 'lifeDial') {
      if (!flat) push(projectedBox(tablePointsOf(f).flatMap((p) => SQUARE_3D({ x: p[0] - 0.5, y: p[2] - 0.5 }))));
      else if (f.kind === 'pile') add(document.querySelector('[data-tutorial="draw"]'));
      else {
        const i = scene.players.findIndex((p) => p.id === f.player);
        add(document.querySelectorAll('.panel.players .player')[i]);
      }
    }
  }
  return out;
}

/** The game's own pop-ups the guide must not cover: the respond prompt, a card's actions, choices on the board. */
const OBSTACLES = '.game .overlay .prompt, .stage .game-prompt button, .stage .action-bar button, .card-inspect-actions, .square-choice, .stage .hud > .menu';

/**
 * The rings for the step, followed as the board pans and the hand changes (checked a few times a second), and the
 * click the lesson's card is at (wiz-war-3e3.4.2.11): while it's under way only that click is lit; when it's put
 * back or cancelled the step's own highlights come back.
 */
/** Your wizard on the 2D board: the guide keeps off it when it can (wiz-war-830.7.5.18). */
const YOU = '.board-wrap [data-player="you"]';

function useBoxes(step: TutorialStep, active: boolean, scene: FocusScene, version: number): { boxes: Ring[]; obstacles: Obstacle[]; sub: SubStep | null } {
  const [boxes, setBoxes] = useState<Ring[]>([]);
  const [obstacles, setObstacles] = useState<Obstacle[]>([]);
  const [sub, setSub] = useState<SubStep | null>(null);
  const okey = useRef('');
  const key = useRef('');
  const skey = useRef('');
  useEffect(() => {
    let alive = true;
    let last = 0;
    let raf = 0;
    const loop = (now: number) => {
      if (!alive) return;
      if (now - last > 120) {
        last = now;
        const s = active ? subStep(step, readUi()) : null;
        const sk = JSON.stringify(s);
        if (sk !== skey.current) {
          skey.current = sk;
          setSub(s);
        }
        // while a click is under way it's lit instead of the step's own highlights; what the step talks about stays lit
        // nothing is lit on the 3D board while it is still veiled (wiz-war-av3): the camera hasn't framed it yet
        const shown = active && !document.querySelector('.board3d-setup');
        const own = !shown ? [] : highlightBoxes(s ? s.highlight : step.highlight, [], scene);
        const about = shown ? highlightBoxes(focusHighlights(step.focus, scene), step.focus ?? [], scene) : [];
        const b = [...own, ...about.map((x) => ({ ...x, kind: x.kind.startsWith('focus:') ? x.kind : `focus:${x.kind}` }))].map((x) => ({
          kind: x.kind,
          x: Math.round(x.x),
          y: Math.round(x.y),
          w: Math.round(x.w),
          h: Math.round(x.h),
        }));
        const k = JSON.stringify(b);
        if (k !== key.current) {
          key.current = k;
          setBoxes(b);
        }
        const o = Array.from(document.querySelectorAll(`${OBSTACLES}, ${YOU}`), (el) => [el, el.getBoundingClientRect()] as const)
          .filter(([, r]) => r.width && r.height)
          .map(([el, r]) => ({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), soft: el.matches(YOU) }));
        const ok = JSON.stringify(o);
        if (ok !== okey.current) {
          okey.current = ok;
          setObstacles(o);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [step, active, scene, version]);
  return { boxes, obstacles, sub };
}

/**
 * The soft glow rings round the highlights, over a dimmed backdrop with holes, and a pointer from the guide to the
 * first one; none of it takes clicks.
 */
/**
 * Where the game's reserved .tutorial-slot is (its corner follows the stage layout and the reading direction). The
 * guide is drawn there but outside the game's layers, so it stays above the respond prompt and the end screen.
 */
function useSlot(): { style: CSSProperties; start: number; bottom: number; top: number; placed: boolean } {
  const [pos, setPos] = useState<{ style: CSSProperties; start: number; bottom: number; top: number }>({ style: {}, start: 16, bottom: 240, top: 8 });
  // the hand and the bars settle for a moment after the game appears: until the guide's place has held still once it
  // is not shown and takes no taps, so it never jumps out from under a first tap on Next (wiz-war-3cm)
  const [placed, setPlaced] = useState(false);
  useEffect(() => {
    if (placed) return;
    const id = setTimeout(() => setPlaced(true), SETTLE_MS);
    return () => clearTimeout(id);
  }, [pos, placed]);
  useEffect(() => {
    const place = () => {
      const r = document.querySelector('.tutorial-slot')?.getBoundingClientRect();
      // never over the hand: the cards overlap the board's lower edge
      const hand = document.querySelector('.stage .hand')?.getBoundingClientRect();
      // nor the phone's action bar (its Draw choices can sit over the hand in WebKit: wiz-war-6rm)
      // (and on larger screens since the hand peeks from the bottom edge: the bar then stands above it, wiz-war-n7h)
      const bar = document.querySelector('.stage .action-bar')?.getBoundingClientRect();
      const bottom = Math.max(r ? innerHeight - r.bottom : 0, hand && hand.height ? innerHeight - hand.top + 8 : 0, bar && bar.height ? innerHeight - bar.top + 8 : 0);
      if (!r) return;
      const start = Math.round(document.dir === 'rtl' ? innerWidth - r.right : r.left);
      // at the top it sits under the top bar and the turn line (its buttons: pick up, drop, open a door) (wiz-war-n7h);
      // a phone has no room for that, so there it goes over the bar (wiz-war-6rm)
      const prompt = document.querySelector('.stage .game-prompt')?.getBoundingClientRect();
      const top = Math.round((innerWidth <= 600 ? 0 : (prompt?.bottom ?? 0)) + 8);
      setPos((p) =>
        p.start === start && p.bottom === bottom && p.top === top
          ? p
          : { style: { '--guide-start': `${start}px`, '--guide-bottom': `${bottom}px`, '--guide-top': `${top}px` } as CSSProperties, start, bottom, top },
      );
    };
    // the hand and the action bar are watched too: the hand settles a frame or two after a step appears, and a guide
    // that followed only on the next poll jumped under a tap on Next half a second later (wiz-war-3cm)
    const ro = new ResizeObserver(place);
    const watched = new Set<Element>();
    const watch = () => {
      for (const el of [document.documentElement, ...document.querySelectorAll('.tutorial-slot, .stage .hand, .stage .action-bar')])
        if (!watched.has(el)) {
          watched.add(el);
          ro.observe(el);
        }
    };
    watch();
    place();
    // the hand comes and goes (and the game screen loads after the overlay)
    const h = setInterval(() => (watch(), place()), 500);
    return () => (ro.disconnect(), clearInterval(h));
  }, []);
  return useMemo(() => ({ ...pos, placed }), [pos, placed]);
}

/** The guide's corner overlay: the animated guide, the speech bubble and its buttons, and the highlights. */
export function GuideOverlay({
  run,
  version,
  names,
  onNext,
  onSkip,
  onLeave,
  onChoice,
  hint,
}: {
  run: TutorialRun;
  version: number;
  /** the "not yet" hint for an action outside the lesson, if one is showing */
  hint?: string | null;
  names: Record<string, string>;
  onNext: () => void;
  onSkip: () => void;
  onLeave: () => void;
  onChoice: (id: 'advanced' | 'match' | 'rules') => void;
}) {
  const step = run.step!;
  const reduced = useReducedMotion();
  const anchor = useSlot();
  const [confirmLeave, setConfirmLeave] = useState(false);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const ending = !!step.end && run.status === 'playing';
  const active = !run.fallen && !run.missed;
  const scene = useMemo<FocusScene>(
    () => ({ board: run.state.board, players: run.state.players.map((p) => ({ id: p.id, pos: p.pos, alive: p.alive })), treasures: run.state.treasures }),
    [run, version], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const { boxes, obstacles, sub } = useBoxes(step, active, scene, version);
  // the camera frames what the guide is talking about for the step (3D glides, the 2D board zooms and pans)
  const focusKey = `${run.tutorial.id}:${run.stepIndex}:${run.restarts}`;
  // while you aim the lesson's card, the camera frames its target instead (it may be under the hand or off screen)
  const aiming = active && sub?.id === 'target' && sub.highlight.length > 0;
  useEffect(() => {
    if (aiming) {
      const key = `${focusKey}:target`;
      setTutorialFocus({ key, squares: sub!.highlight.flatMap((h) => highlightSquares(h, scene)), table: [], player: run.human });
      return () => clearTutorialFocus(key);
    }
    if (!active || !step.focus?.length) return;
    const table = step.focus.filter((f): f is TutorialCameraFocus['table'][number] & TutorialFocus => f.kind === 'pile' || f.kind === 'playArea' || f.kind === 'lifeDial');
    setTutorialFocus({ key: focusKey, squares: step.focus.flatMap((f) => focusSquares(f, scene) ?? []), table, player: run.human });
    return () => clearTutorialFocus(focusKey);
  }, [focusKey, active, aiming]); // eslint-disable-line react-hooks/exhaustive-deps
  const params = stepParams(step, names);
  const sayKey = run.fallen ? step.restart!.say : run.missed ? (run.missedSay ?? stepMissed(step)[0].say) : step.say;
  const said = t(sayKey, params);
  // the card names in it, in bold
  const cards = Object.values(step.params ?? {}).flatMap((v) => (typeof v === 'string' && CARD_DEFS[v] ? [cardName(v)] : []));
  const index = run.stepIndex;
  const total = run.tutorial.steps.length;
  const title = run.fallen ? t('tutorial.fallen') : t(step.title);
  const lineCue = run.restarts;
  const [guide] = useSetting('gameplay.guide');
  const { viseme, talking, voiced, recorded } = useGuideVoice(sayKey, said, lineCue, guide);
  // the Audio setting "voice captions": only when not voiced hides the words of a line being spoken
  const [captions] = useSetting('audio.captions');
  const captionHidden = captions === 'unvoiced' && voiced;
  const canNext = run.fallen || run.missed || step.complete.kind === 'next';
  // the words fold away once said; the speech button by the tutor opens them again (wiz-war-49z)
  // on a phone, folded and still over your wizard or a click: the whole bubble folds away for this click
  const [crowded, setCrowded] = useState(false);
  const { collapsed, fresh, toggle, engage } = useBubbleCollapse(`${index}:${run.missed}:${run.fallen}:${lineCue}:${sayKey}`, said, talking, voiced, crowded && !hint && !run.fallen && !run.missed);
  const sayId = useId();
  // the bubble's buttons move when the step changes: the second click of a double click must not press what slid
  // under the pointer (a press soon after a press on the step before is ignored)
  const stepKey = `${index}:${run.missed}:${run.fallen}`;
  const lastPress = useRef({ key: '', at: 0 });
  const settled =
    <A extends unknown[]>(fn: (...a: A) => void) =>
    (...a: A) => {
      const now = Date.now();
      if (lastPress.current.key !== stepKey && now - lastPress.current.at < NEXT_REPEAT_MS) return;
      lastPress.current = { key: stepKey, at: now };
      fn(...a);
    };

  // the guide moves to the other bottom corner, or the top, when it would cover a highlight or the game's pop-ups
  const guideRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Placement>('home');
  const [folded, setFolded] = useState(false);
  const [over, setOver] = useState(false);
  // the guide's size: placed and measured again whenever it changes (a fold, a wrapped row of buttons, a late font)
  const [size, setSize] = useState('');
  useEffect(() => {
    const el = guideRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize(`${Math.round(r.width)}x${Math.round(r.height)}`);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // the clicks the step asks for weigh more than what it talks about: the guide covers a lit square before a click
  const clicks = useMemo(() => boxes.filter((b) => !b.kind.startsWith('focus:')), [boxes]);
  // folded for this step's click: opened again when the click (or the step) changes
  const foldKey = `${stepKey}:${sub?.id ?? ''}`;
  // the places the guide has left for this click (wiz-war-rdq)
  const left = useRef<Placement[]>([]);
  useEffect(() => {
    setFolded(false);
    setCrowded(false);
    left.current = [];
  }, [foldKey]);
  useEffect(() => {
    if (!folded || canNext || innerWidth > 600) return;
    const check = () => {
      const g = guideRef.current?.querySelector('.guide-bubble:not([hidden])')?.getBoundingClientRect();
      const you = document.querySelector(YOU)?.getBoundingClientRect();
      const keep = [...clicks, ...(you && you.width ? [{ x: you.left, y: you.top, w: you.width, h: you.height }] : [])];
      if (g && keep.some((b) => b.x < g.right && b.x + b.w > g.left && b.y < g.bottom && b.y + b.h > g.top)) setCrowded(true);
    };
    check();
    const id = setInterval(check, 250);
    return () => clearInterval(id);
  }, [folded, canNext, clicks]);
  useEffect(() => {
    const r = guideRef.current?.getBoundingClientRect();
    if (!r) return;
    // what you must click and the game's pop-ups come first; what the step talks about and your wizard only break ties
    const soft = [...boxes.filter((b) => b.kind.startsWith('focus:')), ...obstacles.filter((o) => o.soft)];
    const hard = [...clicks, ...obstacles.filter((o) => !o.soft)];
    const args = [{ w: r.width, h: r.height }, anchor.start, anchor.bottom, innerWidth, innerHeight, document.dir === 'rtl', hard, anchor.top] as const;
    setPlace((now) => {
      const next = guidePlacement(...args, soft, left.current);
      if (next !== now && !left.current.includes(now)) left.current.push(now);
      return next;
    });
    // nowhere clear of what you must click (a lit square, the card's target): the bubble folds to its title and
    // buttons (the words stay in the live region) until the click or the step changes. Steps you read stay open.
    // still over a lit click after folding (a long line, a small screen): fade and let the click through
    // on a phone your wizard counts too: the guide spans the width there, and folded it is short enough to clear it
    const you = innerWidth <= 600 ? obstacles.filter((o) => o.soft) : [];
    if (!folded && !canNext && !guideFits(args[0], args[1], args[2], args[3], args[4], args[5], [...hard, ...you], args[7])) setFolded(true);
  }, [boxes, clicks, obstacles, anchor, folded, canNext, collapsed, size]);
  // its corner holds still too before the guide first shows: the highlights it keeps off arrive (and move, while the
  // board frames them) after the slot settles, and a guide that then jumped to the top went from under a tap on Leave
  // (wiz-war-mbbd); at most SETTLE_MAX_MS after it appears
  const [steady, setSteady] = useState(false);
  const shownAt = useRef(Date.now());
  useEffect(() => {
    if (steady || !anchor.placed) return;
    const id = setTimeout(() => setSteady(true), Math.max(0, Math.min(SETTLE_MS, shownAt.current + SETTLE_MAX_MS - Date.now())));
    return () => clearTimeout(id);
  }, [place, boxes, steady, anchor.placed]);
  // a finger or pointer down on the guide holds it where it is until released: a guide that moved under a press (its
  // corner or its place changing as the board frames the highlights) took the release with it, and the tap was lost
  // on the board beneath (wiz-war-mbbd, wiz-war-nv6f). Its bubble doesn't fold under the press either: a fold timer or a
  // new line due between press and release hid Next under the finger (wiz-war-qvys)
  const [held, setHeld] = useState<{ style: CSSProperties; place: Placement; over: boolean; collapsed: boolean } | null>(null);
  const shut = held ? held.collapsed : collapsed;
  useEffect(() => {
    if (!held) return;
    const release = () => setHeld(null);
    // a release the page never sees (the pointer left the window) lets go anyway
    const id = setTimeout(release, HOLD_MAX_MS);
    addEventListener('pointerup', release, true);
    addEventListener('pointercancel', release, true);
    return () => {
      clearTimeout(id);
      removeEventListener('pointerup', release, true);
      removeEventListener('pointercancel', release, true);
    };
  }, [held]);
  // measured where the guide is now (after a move or a fold; phones place it by CSS): over a lit click, it lets it through
  // checked a few times a second (it may still be gliding, or grow when its buttons wrap); once over, it stays out of
  // the way until the click or the step changes (moved off on a phone, it would no longer hit and so would come back)
  const checkOver = useRef<() => void>(() => {});
  useEffect(() => {
    setOver(false);
    const buttons = () => [...(guideRef.current?.querySelectorAll<HTMLElement>('.guide-actions .ui-btn') ?? [])];
    const hits = (g: DOMRect) => clicks.some((b) => b.x < g.right && b.x + b.w > g.left && b.y < g.bottom && b.y + b.h > g.top);
    if (canNext) return void (checkOver.current = () => {});
    const check = () => {
      const g = guideRef.current?.getBoundingClientRect();
      if (g && hits(g)) setOver(true);
      // a button of the faded guide over the click lets it through too: a long label (a long language) could sit
      // right over the wizard you must click (wiz-war-6yyo)
      for (const b of buttons()) b.toggleAttribute('data-through', hits(b.getBoundingClientRect()));
    };
    checkOver.current = check;
    check();
    const id = setInterval(check, 250);
    return () => {
      checkOver.current = () => {};
      clearInterval(id);
      for (const b of buttons()) b.removeAttribute('data-through');
    };
  }, [clicks, canNext, foldKey]);
  // and at once whenever the guide moves or changes size, before it is drawn there: a guide that jumped onto the lit
  // click took the tap meant for it until the next check (its Why? button opened the rules mid-lesson, wiz-war-8230)
  useLayoutEffect(() => checkOver.current(), [place, folded, shut, size, anchor, held]);
  // where to point: the first highlight, on the viewer's left or right of the guide
  const [guideAt, setGuideAt] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const r = slotRef.current?.getBoundingClientRect();
    if (r && r.width) setGuideAt((g) => (g && g.x === r.left + r.width / 2 && g.y === r.top + r.height / 2 ? g : { x: r.left + r.width / 2, y: r.top + r.height / 2 }));
  }, [boxes, place]);
  const guideX = guideAt?.x ?? 0;
  const speaking: GuideClip = guideClip(step.clip) === 'idle' ? 'talk' : guideClip(step.clip);
  const clip: GuideClip = run.fallen ? 'surprised' : talking ? speaking : boxes.length ? pointClip(boxes[0].x + boxes[0].w / 2, guideX) : 'idle';

  // each new step (or fall) is announced (the live region) and, when it waits on the bubble, focused there
  const looking = active ? focusAnnouncement(step.focus, names, run.human) : '';
  const announce = `${t('tutorial.step', { n: index + 1, total })}. ${title}. ${said}${looking ? ` ${looking}` : ''}`;
  const subSay = active && sub?.say ? t(sub.say) : '';
  useEffect(() => {
    if (canNext && !ending) bubbleRef.current?.querySelector<HTMLElement>('.guide-next')?.focus();
  }, [index, run.fallen, run.missed, canNext, ending]);

  const why = step.rules[0];
  const leaveDialog = (
    <Dialog
      open={confirmLeave}
      onClose={() => setConfirmLeave(false)}
      title={t('tutorial.leaveTitle')}
      actions={
        <>
          <Button onClick={() => setConfirmLeave(false)}>{t('common.cancel')}</Button>
          <Button className="primary guide-leave-confirm" onClick={onLeave}>
            {t('tutorial.leave')}
          </Button>
        </>
      }
    >
      <p>{t('tutorial.leaveConfirm')}</p>
    </Dialog>
  );

  if (ending)
    return (
      <div className="guide-end overlay" data-guide={guide} data-reduced-motion={reduced ? '' : undefined}>
        <Panel clasp className="panel guide-end-panel" role="dialog" aria-modal="true" aria-labelledby="guide-end-title">
          <div className="guide-end-portrait">
            <Suspense fallback={<Loading variant="inline" />}>
              <GuideWizard model={guide} clip={reduced ? 'idle' : 'cheer'} viseme={viseme} />
            </Suspense>
          </div>
          <h2 id="guide-end-title">{title}</h2>
          <p className="guide-say" aria-live="polite">
            {said}
          </p>
          <div className="guide-end-choices">
            {step.end!.choices.map((c, i) => (
              <Button key={c.id} className={i === 0 ? 'primary' : ''} data-choice={c.id} autoFocus={i === 0} onClick={() => onChoice(c.id)}>
                {t(c.label)}
              </Button>
            ))}
            <Button size="sm" onClick={onLeave}>
              {t('tutorial.backToMenu')}
            </Button>
          </div>
        </Panel>
      </div>
    );

  return (
    <>
      <Highlights boxes={boxes} sub={sub} from={guideAt} />
      <div
        className="guide"
        ref={guideRef}
        style={held?.style ?? anchor.style}
        data-place={held?.place ?? place}
        onPointerDownCapture={() => setHeld((h) => h ?? { style: anchor.style, place, over, collapsed })}
        data-unplaced={anchor.placed && steady ? undefined : ''}
        data-folded={folded ? '' : undefined}
        data-collapsed={shut ? '' : undefined}
        data-over={(held?.over ?? over) ? '' : undefined}
        data-reduced-motion={reduced ? '' : undefined}
        data-step={step.id}
        data-guide={guide}
        data-voiced={voiced ? '' : undefined}
        data-recorded={recorded ? '' : undefined}
        data-fallen={run.fallen ? '' : undefined}
        data-missed={run.missed ? '' : undefined}
      >
        <div className="guide-portrait" ref={slotRef}>
          <Suspense fallback={<Loading variant="inline" />}>
            <GuideWizard model={guide} clip={reduced ? 'idle' : clip} viseme={viseme} cue={index * 100 + lineCue} />
          </Suspense>
          {(!folded || shut) && <BubbleToggle collapsed={shut} fresh={fresh} controls="guide-dialog" onToggle={toggle} />}
        </div>
        <section id="guide-dialog" className={`guide-bubble ${run.fallen ? 'fallen' : ''}`} ref={bubbleRef} aria-labelledby="guide-title" hidden={shut} onPointerDown={engage}>
          <p className="guide-progress small muted">{t('tutorial.step', { n: index + 1, total })}</p>
          <h2 id="guide-title" className="guide-title">
            {title}
          </h2>
          {/* focusable: a long line scrolls inside the bubble on a phone */}
          <p className="guide-say" id={sayId} hidden={folded || captionHidden} tabIndex={0}>
            {richText(said, cards)}
          </p>
          {subSay && (
            <p className="guide-substep" data-sub={sub!.id}>
              {subSay}
            </p>
          )}
          {hint && (
            <p className="guide-hint" data-hint={hint}>
              {t(hint)}
            </p>
          )}
          <div className="guide-actions">
            {canNext && (
              <Button size="sm" className="primary guide-next" onClick={settled(onNext)}>
                {t(run.fallen ? 'tutorial.tryAgain' : 'tutorial.next')}
              </Button>
            )}
            {why && (
              <Button size="sm" className="guide-why" onClick={settled(() => navigate(`/rules/${why}`))}>
                {t('tutorial.why')}
              </Button>
            )}
            {!run.fallen && (
              <Button size="sm" className="guide-skip" onClick={onSkip}>
                {t('tutorial.skip')}
              </Button>
            )}
            <Button size="sm" className="guide-leave" onClick={settled(() => setConfirmLeave(true))}>
              {t('tutorial.leave')}
            </Button>
          </div>
        </section>
        <div className="sr-only" role="status" aria-live="polite">
          {announce}
          {subSay ? ` ${subSay}` : ''}
          {hint ? ` ${t(hint)}` : ''}
        </div>
        {leaveDialog}
      </div>
    </>
  );
}

/** `?tutorialDebug`: the step, its goal and missed checks (met or not), and the latest actions, newest last. */
function TutorialDebug({ run, version }: { run: TutorialRun; version: number }) {
  const step = run.step;
  void version;
  if (!step) return null;
  const met = (c: Parameters<typeof checkMet>[1], since: number) => t(checkMet(run.state, c, since) ? 'tutorial.debug.met' : 'tutorial.debug.notMet');
  const flags = [run.status, run.missed && 'missed', run.fallen && 'fallen', `${run.state.players[run.state.turn.active]?.id}/${run.state.turn.phase}`].filter(Boolean).join(' · ');
  return (
    <aside className="tutorial-debug" aria-label={t('tutorial.debug.title')} data-step={step.id}>
      <strong>{t('tutorial.debug.step', { n: run.stepIndex + 1, id: step.id })}</strong>
      <div>
        {t('tutorial.debug.state')}: <code>{flags}</code>
      </div>
      <div>
        {t('tutorial.debug.complete')} ({step.complete.kind === 'next' ? 'next' : met(step.complete, run.lessonSeq)}): <code>{JSON.stringify(step.complete)}</code>
      </div>
      {stepMissed(step).map((m, i) => (
        <div key={i}>
          {t('tutorial.debug.missed')} ({met(m.when, run.stepSeq)}): <code>{JSON.stringify(m.when)}</code>
        </div>
      ))}
      <div>{t('tutorial.debug.log')}:</div>
      <ol className="tutorial-debug-log">
        {run.trace.slice(-14).map((e, i) => (
          <li key={i} data-who={e.who} data-scripted={e.scripted ? '' : undefined}>
            <code>
              #{e.seq} [{e.step}] {e.who}
              {e.scripted ? '*' : ''}: {e.what}
            </code>
          </li>
        ))}
      </ol>
    </aside>
  );
}

/** A tutorial on the game screen. */
export default function TutorialGame({
  id,
  name,
  look,
  view3d,
  controls,
  onLeave,
  onStart,
  onRules,
}: {
  id: string;
  name: string;
  look?: WizardLook;
  view3d: boolean;
  controls?: ReactNode;
  /** back to the main menu (`play`: on the new-match sheet) */
  onLeave: (to?: 'play') => void;
  onStart: (id: string) => void;
  onRules: () => void;
}) {
  const tr = useTutorialRun(id, name, look);
  const { run, version } = tr;
  const human = run.human;
  useEffect(() => {
    if (run.state.winner === human) markFinished(id);
  }, [run, version, human, id]);
  const st = useMemo<St>(
    () => ({
      connected: true,
      guestId: 'tutorial',
      name,
      look: look ?? null,
      lookChosen: true,
      serverVersion: null,
      servedClientVersion: null,
      lobby: [],
      match: null,
      seat: human,
      view: viewFor(run.state, human),
      actions: run.status === 'playing' && !run.fallen ? listActions(run.state, human) : [],
      error: null,
      timer: null,
      version,
    }),
    [run, version, human, name, look],
  );
  const api = useMemo(() => ({ act: tr.act, leave: () => onLeave(), ready: tr.ready }) as unknown as Api, [tr.act, onLeave, tr.ready]);
  const guide = (
    <GuideOverlay
      run={run}
      version={version}
      names={tr.names}
      hint={tr.hint}
      onNext={() => {
        run.next();
        if (run.status === 'done') onLeave();
        tr.bump();
      }}
      onSkip={() => {
        uxEvent('wizwar.ux.tutorial', { 'wizwar.tutorial.id': id, 'wizwar.tutorial.step': run.step?.id ?? String(run.stepIndex), 'wizwar.tutorial.outcome': 'skipped' });
        run.skip();
        tr.bump();
      }}
      onLeave={() => {
        run.leave();
        onLeave();
      }}
      onChoice={(c) => {
        run.leave();
        if (c === 'advanced') onStart('advanced');
        else if (c === 'rules') onRules();
        else onLeave('play');
      }}
    />
  );
  return (
    <>
      <Game st={st} api={api} view3d={view3d} controls={controls} tutorial />
      {/* the tutor (bubble, voice, intro) starts once the table is up, not under the setup veil (wiz-war-ea7) */}
      {tr.tableReady && guide}
      {tutorialDebug && <TutorialDebug run={run} version={version} />}
      <ToastRegion>
        {tr.error && (
          <Toast tone="error" onDismiss={tr.clearError}>
            {tr.error}
          </Toast>
        )}
      </ToastRegion>
    </>
  );
}
