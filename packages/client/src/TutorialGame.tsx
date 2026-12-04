// The tutorial (specs/006-rules-reference US3, docs/architecture/tutorial.md): a TutorialRun from the shared engine,
// played entirely in the browser, shown through the normal game screen (Game.tsx) with the guide's overlay in its
// reserved slot. Scripted wizards act one action at a time with a natural delay; steps advance on the run's checks.
// Loaded lazily (App.tsx), with the game screen.
import {
  CARD_DEFS,
  checkMet,
  stepMissed,
  edgeSquares,
  listActions,
  RuleError,
  TUTORIALS,
  TutorialRun,
  viewFor,
  type Action,
  type GameState,
  type TutorialHighlight,
  type TutorialStep,
  type WizardLook,
} from '@wizwar/engine';
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Api, St } from './App';
import { Game } from './Game';
import { guideClip, pointClip, type GuideClip, type Viseme } from './guide';
import { registerMessages, cardName, lang, msgText, t } from './i18n';
import { speak } from './audio';
import { useSetting } from './settings';
import { warn } from './telemetry';
import { navigate } from './rulesData';
import { Button, Dialog, Panel, Toast, ToastRegion, useReducedMotion } from './ui';
import { guideFits, guidePlacement, type Box, type Placement } from './tutorialLayout';
import { talkSeconds } from './tutorialVoice';
import { loadVisemes, visemeAt, voiceLine } from './audio/voiceLines';
import enTutorial from '../../../data/locales/en.tutorial.json';
import './tutorial.css';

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
  useEffect(() => {
    if (!run.scriptedTurn) return;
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
  }, [run, version, bump]);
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
  const shownHint = hint && hint.step === run.stepIndex && !run.missed && !run.fallen ? hint.key : null;
  return { run, version, act, bump, names, error, hint: shownHint, clearError: () => setError(null) };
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

/** The on-screen boxes of a step's highlights (the 2D board's squares, wizards and treasures; cards; controls). */
function highlightBoxes(hl: TutorialHighlight[], homes: Homes): Box[] {
  const out: Box[] = [];
  const add = (el: Element | null | undefined) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) out.push({ x: r.left, y: r.top, w: r.width, h: r.height });
  };
  const all = (sel: string) => document.querySelectorAll(sel).forEach(add);
  const sq = (p: { x: number; y: number }) => document.querySelector(`.board-wrap [data-sq="${p.x},${p.y}"]`);
  for (const h of hl) {
    switch (h.kind) {
      case 'wizard':
        add(document.querySelector(`.board-wrap [data-player="${h.player}"]`));
        break;
      case 'home':
        if (homes[h.player]) add(sq(homes[h.player]));
        break;
      case 'treasure':
        add(document.querySelector(`.board-wrap [data-treasure="t-${h.owner}-${h.index}"]`));
        break;
      case 'square':
        add(sq(h.pos));
        break;
      case 'path':
        h.squares.forEach((p) => add(sq(p)));
        break;
      case 'edge': {
        const [a, b] = edgeSquares(h.key).map((p) => sq(p)?.getBoundingClientRect());
        if (a && b) {
          const cx = (a.left + a.right + b.left + b.right) / 4;
          const cy = (a.top + a.bottom + b.top + b.bottom) / 4;
          const s = Math.min(a.width, a.height) * 0.6;
          out.push({ x: cx - s / 2, y: cy - s / 2, w: s, h: s });
        }
        break;
      }
      case 'card':
        // in the respond prompt when it's up (the hand is behind it), else in the hand
        all(document.querySelector('.game .overlay .prompt') ? `.prompt [data-def="${h.card}"]` : `.hand [data-def="${h.card}"]`);
        break;
      case 'control':
        if (h.id === 'energy') document.querySelectorAll<HTMLElement>('.hand [data-def]').forEach((el) => CARD_DEFS[el.dataset.def!]?.type === 'energy' && add(el));
        else all(`[data-tutorial="${h.id}"]`);
        break;
    }
  }
  return out;
}

/** The boxes, followed as the board pans and the hand changes (checked a few times a second). */
type Homes = GameState['board']['homes'];

/** The game's own pop-ups the guide must not cover: the respond prompt, a card's actions, choices on the board. */
const OBSTACLES = '.game .overlay .prompt, .card-inspect-actions, .square-choice, .stage .hud > .menu';

function useBoxes(hl: TutorialHighlight[], homes: Homes, version: number): { boxes: Box[]; obstacles: Box[] } {
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [obstacles, setObstacles] = useState<Box[]>([]);
  const okey = useRef('');
  const key = useRef('');
  useEffect(() => {
    let alive = true;
    let last = 0;
    let raf = 0;
    const loop = (now: number) => {
      if (!alive) return;
      if (now - last > 120) {
        last = now;
        const b = highlightBoxes(hl, homes).map((x) => ({ x: Math.round(x.x), y: Math.round(x.y), w: Math.round(x.w), h: Math.round(x.h) }));
        const k = JSON.stringify(b);
        if (k !== key.current) {
          key.current = k;
          setBoxes(b);
        }
        const o = Array.from(document.querySelectorAll(OBSTACLES), (el) => el.getBoundingClientRect())
          .filter((r) => r.width && r.height)
          .map((r) => ({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }));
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
  }, [hl, homes, version]);
  return { boxes, obstacles };
}

/** The soft glow rings round the highlights, over a dimmed backdrop with holes; neither takes clicks. */
function Highlights({ boxes }: { boxes: Box[] }) {
  const maskId = `guide-mask-${useId().replace(/[^a-z0-9]/gi, '')}`;
  if (!boxes.length) return null;
  const pad = 6;
  return (
    <svg className="guide-highlights" aria-hidden="true" width="100%" height="100%">
      <defs>
        <mask id={maskId}>
          <rect width="100%" height="100%" fill="white" />
          {boxes.map((b, i) => (
            <rect key={i} x={b.x - pad} y={b.y - pad} width={b.w + pad * 2} height={b.h + pad * 2} rx={12} fill="black" />
          ))}
        </mask>
      </defs>
      <rect className="guide-dim" width="100%" height="100%" mask={`url(#${maskId})`} />
      {boxes.map((b, i) => (
        <rect key={i} className="guide-ring" x={b.x - pad} y={b.y - pad} width={b.w + pad * 2} height={b.h + pad * 2} rx={12} />
      ))}
    </svg>
  );
}

/**
 * Speaks a line when the current locale has a voice for it whose caption matches the text shown (audio/voiceLines.ts);
 * returns the mouth shape and whether the guide is talking. Otherwise no audio (never another language's): the
 * captions (the bubble) and the talk clip only.
 */
function useVoice(key: string | null, shown: string, cue: number): { viseme: Viseme; talking: boolean; voiced: boolean } {
  const [viseme, setViseme] = useState<Viseme>('rest');
  const [talking, setTalking] = useState(false);
  const [voiced, setVoiced] = useState(false);
  // the Audio setting "tutorial voice": off leaves the captions and the talk clip
  const [voiceOn] = useSetting('audio.tutorialVoice');
  useEffect(() => {
    setVoiced(false);
    if (!key) return;
    let alive = true;
    let stop: (() => void) | null = null;
    let raf = 0;
    setTalking(true);
    // without a voice line: the talk clip for about as long as the bubble takes to read
    let fallback: ReturnType<typeof setTimeout> | null = setTimeout(() => alive && setTalking(false), talkSeconds(shown) * 1000);
    const entry = voiceOn ? voiceLine(lang(), key, shown) : null;
    if (entry)
      void (async () => {
        const [keys, line] = await Promise.all([loadVisemes(entry), speak(entry.files)]);
        if (!line || !alive) return line?.stop();
        if (fallback) clearTimeout(fallback);
        fallback = null;
        stop = () => line.stop();
        setVoiced(true);
        const tickMouth = () => {
          const tm = line.time();
          setViseme(visemeAt(keys, tm));
          if (tm === null || tm >= line.duration) setTalking(false);
          else raf = requestAnimationFrame(tickMouth);
        };
        raf = requestAnimationFrame(tickMouth);
      })();
    return () => {
      alive = false;
      if (fallback) clearTimeout(fallback);
      cancelAnimationFrame(raf);
      stop?.();
      setViseme('rest');
    };
  }, [key, shown, cue, voiceOn]);
  return { viseme, talking, voiced };
}

/**
 * Where the game's reserved .tutorial-slot is (its corner follows the stage layout and the reading direction). The
 * guide is drawn there but outside the game's layers, so it stays above the respond prompt and the end screen.
 */
function useSlot(): { style: CSSProperties; start: number; bottom: number; top: number } {
  const [pos, setPos] = useState<{ style: CSSProperties; start: number; bottom: number; top: number }>({ style: {}, start: 16, bottom: 240, top: 8 });
  useEffect(() => {
    const place = () => {
      const r = document.querySelector('.tutorial-slot')?.getBoundingClientRect();
      // never over the hand: the cards overlap the board's lower edge
      const hand = document.querySelector('.stage .hand')?.getBoundingClientRect();
      const bottom = Math.max(r ? innerHeight - r.bottom : 0, hand && hand.height ? innerHeight - hand.top + 8 : 0);
      if (!r) return;
      const start = Math.round(document.dir === 'rtl' ? innerWidth - r.right : r.left);
      // at the top it sits under the turn panel (its buttons: pick up, drop, open a door)
      const top = Math.round((document.querySelector('.stage .game-prompt')?.getBoundingClientRect().bottom ?? 0) + 8);
      setPos((p) =>
        p.start === start && p.bottom === bottom && p.top === top
          ? p
          : { style: { '--guide-start': `${start}px`, '--guide-bottom': `${bottom}px`, '--guide-top': `${top}px` } as CSSProperties, start, bottom, top },
      );
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(document.documentElement);
    // the hand comes and goes (and the game screen loads after the overlay)
    const h = setInterval(place, 500);
    return () => (ro.disconnect(), clearInterval(h));
  }, []);
  return pos;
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
  const homes = run.state.board.homes;
  const ending = !!step.end && run.status === 'playing';
  const hl = useMemo(() => (run.fallen || run.missed ? [] : step.highlight), [step, run.fallen, run.missed]);
  const { boxes, obstacles } = useBoxes(hl, homes, version);
  const params = stepParams(step, names);
  const sayKey = run.fallen ? step.restart!.say : run.missed ? (run.missedSay ?? stepMissed(step)[0].say) : step.say;
  const said = t(sayKey, params);
  // the card names in it, in bold
  const cards = Object.values(step.params ?? {}).flatMap((v) => (typeof v === 'string' && CARD_DEFS[v] ? [cardName(v)] : []));
  const index = run.stepIndex;
  const total = run.tutorial.steps.length;
  const title = run.fallen ? t('tutorial.fallen') : t(step.title);
  const lineCue = run.restarts;
  const { viseme, talking, voiced } = useVoice(sayKey, said, lineCue);
  // the Audio setting "voice captions": only when not voiced hides the words of a line being spoken
  const [captions] = useSetting('audio.captions');
  const captionHidden = captions === 'unvoiced' && voiced;
  const canNext = run.fallen || run.missed || step.complete.kind === 'next';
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
  useEffect(() => {
    const r = guideRef.current?.getBoundingClientRect();
    if (!r) return;
    const args = [{ w: r.width, h: r.height }, anchor.start, anchor.bottom, innerWidth, innerHeight, document.dir === 'rtl', [...boxes, ...obstacles], anchor.top] as const;
    setPlace(guidePlacement(...args));
    // nowhere clear while you aim a card at the board: the bubble folds to its title and buttons (the words stay in
    // the live region) until the card is played or put back
    if (!document.querySelector('.target-chip, .card-inspect-actions')) setFolded(false);
    else if (!folded && !guideFits(...args)) setFolded(true);
  }, [boxes, obstacles, anchor, folded]);
  // where to point: the first highlight, on the viewer's left or right of the guide
  const [guideX, setGuideX] = useState(0);
  useEffect(() => {
    const r = slotRef.current?.getBoundingClientRect();
    if (r) setGuideX(r.left + r.width / 2);
  }, [boxes]);
  const speaking: GuideClip = guideClip(step.clip) === 'idle' ? 'talk' : guideClip(step.clip);
  const clip: GuideClip = run.fallen ? 'surprised' : talking ? speaking : boxes.length ? pointClip(boxes[0].x + boxes[0].w / 2, guideX) : 'idle';

  // each new step (or fall) is announced (the live region) and, when it waits on the bubble, focused there
  const announce = `${t('tutorial.step', { n: index + 1, total })}. ${title}. ${said}`;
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
      <div className="guide-end overlay" data-reduced-motion={reduced ? '' : undefined}>
        <Panel clasp className="panel guide-end-panel" role="dialog" aria-modal="true" aria-labelledby="guide-end-title">
          <div className="guide-end-portrait">
            <Suspense fallback={null}>
              <GuideWizard clip={reduced ? 'idle' : 'cheer'} viseme={viseme} />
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
      <Highlights boxes={boxes} />
      <div
        className="guide"
        ref={guideRef}
        style={anchor.style}
        data-place={place}
        data-folded={folded ? '' : undefined}
        data-reduced-motion={reduced ? '' : undefined}
        data-step={step.id}
        data-fallen={run.fallen ? '' : undefined}
        data-missed={run.missed ? '' : undefined}
      >
        <div className="guide-portrait" ref={slotRef}>
          <Suspense fallback={null}>
            <GuideWizard clip={reduced ? 'idle' : clip} viseme={viseme} cue={index * 100 + lineCue} />
          </Suspense>
        </div>
        <section className={`guide-bubble ${run.fallen ? 'fallen' : ''}`} ref={bubbleRef} aria-labelledby="guide-title">
          <p className="guide-progress small muted">{t('tutorial.step', { n: index + 1, total })}</p>
          <h2 id="guide-title" className="guide-title">
            {title}
          </h2>
          {/* focusable: a long line scrolls inside the bubble on a phone */}
          <p className="guide-say" hidden={folded || captionHidden} tabIndex={0}>
            {richText(said, cards)}
          </p>
          {hint && (
            <p className="guide-hint" data-hint={hint}>
              {t(hint)}
            </p>
          )}
          <div className="sr-only" role="status" aria-live="polite">
            {announce}
            {hint ? ` ${t(hint)}` : ''}
          </div>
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
  const api = useMemo(() => ({ act: tr.act, leave: () => onLeave() }) as unknown as Api, [tr.act, onLeave]);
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
      {guide}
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
