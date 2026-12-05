// The 2D UI's motion layer (specs/007-ui-redesign FR-005, docs/architecture/ui-design-system.md "Motion").
// Reduced motion (the system setting or the in-app one) sets <html data-reduce-motion>; the animation speed setting
// sets <html data-anim-speed>. Both drive --ui-anim-scale in tokens.css, which scales every --ui-dur-* token, so CSS
// animations follow them with no script. Script animations (WAAPI: FLIP cards, life pulses, shakes) read the same
// numbers through dur() below. Only transform and opacity animate, and nothing waits on an animation to finish.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ANIM_SPEED, getSetting, setSetting, settings } from '../settings';

const QUERY = '(prefers-reduced-motion: reduce)';

/** The base durations in ms, before the speed scale; tokens.css --ui-dur-* (test/motion.test.ts keeps them in step). */
export const MOTION_MS = { instant: 80, fast: 140, panel: 240, toast: 300, screen: 360, card: 420, feedback: 520, banner: 1400, stagger: 50 } as const;
export type MotionDur = keyof typeof MOTION_MS;
/** tokens.css easings, for WAAPI (which takes the same strings) */
export const EASE = {
  out: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  in: 'cubic-bezier(0.5, 0, 0.75, 0)',
  standard: 'cubic-bezier(0.4, 0, 0.2, 1)',
  spring: 'linear(0, 0.35 12%, 0.78 26%, 1.04 42%, 1.07 52%, 1.02 68%, 0.995 84%, 1)',
  bounce: 'linear(0, 0.5 18%, 1.12 40%, 0.96 62%, 1.02 80%, 1)',
} as const;

export function reduceMotionSetting(): boolean {
  return getSetting('accessibility.reduceMotion');
}

/** The multiplier for every UI duration: 0 under reduced motion, else 1 / the animation speed. */
export function motionScale(reduced = prefersReducedMotion(), speed = getSetting('gameplay.animSpeed')): number {
  return reduced ? 0 : 1 / (ANIM_SPEED[speed] ?? 1);
}

/** A token duration in ms, scaled by the settings (0 under reduced motion). */
export function dur(name: MotionDur, scale = motionScale()): number {
  return Math.round(MOTION_MS[name] * scale);
}

/** Apply the saved settings to <html> (once at start, and whenever they change). */
export function applyReduceMotion(on = reduceMotionSetting()): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (on) root.setAttribute('data-reduce-motion', '');
  else root.removeAttribute('data-reduce-motion');
  const speed = getSetting('gameplay.animSpeed');
  if (speed === 'normal') root.removeAttribute('data-anim-speed');
  else root.setAttribute('data-anim-speed', speed);
}

export function setReduceMotion(on: boolean): void {
  setSetting('accessibility.reduceMotion', on);
}

let last: string | null = null;
// any change to the settings (here, the settings menu, a reset) updates <html> and the script animations
settings().subscribe(() => {
  const on = reduceMotionSetting();
  const key = `${on}|${getSetting('gameplay.animSpeed')}`;
  if (key === last) return;
  last = key;
  applyReduceMotion(on);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('wizwar-reduce-motion'));
});

export function prefersReducedMotion(): boolean {
  return reduceMotionSetting() || (typeof matchMedia === 'function' && matchMedia(QUERY).matches);
}

/** True while motion should be reduced, for components that animate from script. */
export function useReducedMotion(): boolean {
  const [on, setOn] = useState(prefersReducedMotion);
  useEffect(() => {
    const update = () => setOn(prefersReducedMotion());
    const mq = typeof matchMedia === 'function' ? matchMedia(QUERY) : null;
    mq?.addEventListener('change', update);
    window.addEventListener('wizwar-reduce-motion', update);
    return () => {
      mq?.removeEventListener('change', update);
      window.removeEventListener('wizwar-reduce-motion', update);
    };
  }, []);
  return on;
}

export interface MotionOptions {
  dur?: MotionDur;
  ease?: keyof typeof EASE;
  /** in ms, already scaled (e.g. i * dur('stagger')) */
  delay?: number;
}

/**
 * Play a token-timed WAAPI animation, or nothing under reduced motion, off-screen or where WAAPI is missing.
 * No fill: when it ends the element is exactly as its styles say, so nothing can stick half-animated.
 */
export function animate(el: Element | null | undefined, keyframes: Keyframe[], { dur: d = 'panel', ease = 'out', delay = 0 }: MotionOptions = {}): Animation | null {
  const ms = dur(d);
  if (!el || ms <= 0 || typeof (el as HTMLElement).animate !== 'function') return null;
  if (typeof document !== 'undefined' && document.hidden) return null;
  return (el as HTMLElement).animate(keyframes, { duration: ms, easing: EASE[ease], delay, fill: delay > 0 ? 'backwards' : 'none' });
}

/** The invalid-action shake (a short, small side-to-side). */
export function shake(el: Element | null | undefined): Animation | null {
  const x = 'var(--ui-space-2)';
  return animate(el, [{ translate: '0' }, { translate: x }, { translate: `calc(-1 * ${x})` }, { translate: x }, { translate: '0' }], { dur: 'feedback', ease: 'standard' });
}

/** A one-shot attention pulse (life change, energy): scale up and settle. Colour comes from the caller's CSS. */
export function pulse(el: Element | null | undefined): Animation | null {
  return animate(el, [{ scale: '1' }, { scale: '1.3' }, { scale: '1' }], { dur: 'feedback', ease: 'bounce' });
}

/** The difference between where an element was and where it is (layout, ignoring transforms), as a FLIP inversion. */
export function flipDelta(first: DOMRectReadOnly, last: DOMRectReadOnly): { x: number; y: number; sx: number; sy: number } {
  return {
    x: first.left + first.width / 2 - (last.left + last.width / 2),
    y: first.top + first.height / 2 - (last.top + last.height / 2),
    sx: last.width ? first.width / last.width : 1,
    sy: last.height ? first.height / last.height : 1,
  };
}

/**
 * FLIP an element from a previous rect to where it now is. Uses the individual `translate` and `scale` properties,
 * so it composes with the element's own `transform` (the hand's fan) rather than fighting it.
 */
export function flipFrom(el: Element, first: DOMRectReadOnly, opts: MotionOptions & { fade?: boolean } = {}): Animation | null {
  const d = flipDelta(first, el.getBoundingClientRect());
  if (Math.abs(d.x) < 1 && Math.abs(d.y) < 1 && Math.abs(d.sx - 1) < 0.01) return null;
  return animate(
    el,
    [
      { translate: `${d.x}px ${d.y}px`, scale: `${d.sx} ${d.sy}`, ...(opts.fade ? { opacity: 0 } : {}) },
      { translate: '0 0', scale: '1 1', ...(opts.fade ? { opacity: 1 } : {}) },
    ],
    { dur: 'card', ease: 'spring', ...opts },
  );
}

/**
 * Fly a copy of a removed element from its last rect to a target rect and drop it (a card played or discarded).
 * The copy is inert and aria-hidden, sits on the page's top layer of fixed elements, and is gone when it lands.
 */
export function flyGhost(source: Element, from: DOMRectReadOnly, to: DOMRectReadOnly | null, opts: MotionOptions & { lift?: boolean } = {}): void {
  if (dur('card') <= 0 || typeof document === 'undefined') return;
  const ghost = source.cloneNode(true) as HTMLElement;
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.classList.add('ui-ghost');
  Object.assign(ghost.style, { position: 'fixed', left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, margin: '0', transform: 'none' });
  document.body.appendChild(ghost);
  const end = to ?? new DOMRect(from.left, from.top - from.height, from.width, from.height);
  const d = flipDelta(end, from);
  const frames: Keyframe[] = opts.lift
    ? [
        { translate: '0 0', scale: '1', opacity: 1 },
        { translate: `${d.x * 0.4}px ${d.y * 0.4 - from.height * 0.3}px`, scale: '1.12', opacity: 1, offset: 0.35 },
        { translate: `${d.x}px ${d.y}px`, scale: `${d.sx}`, opacity: 0 },
      ]
    : [
        { translate: '0 0', scale: '1', rotate: '0deg', opacity: 1 },
        { translate: `${d.x}px ${d.y}px`, scale: `${d.sx}`, rotate: '-8deg', opacity: 0.2 },
      ];
  const a = animate(ghost, frames, { dur: 'card', ease: opts.lift ? 'out' : 'in', ...opts });
  if (!a) return ghost.remove();
  const done = () => ghost.remove();
  a.onfinish = done;
  a.oncancel = done;
}

export interface FlipOptions {
  /** where a new child flies in from (the deck pile) */
  enterFrom?: () => DOMRectReadOnly | null;
  /** where a removed child flies to (its play area, the discard pile); null: it fades up and away */
  exitTo?: (key: string) => { rect: DOMRectReadOnly | null; lift?: boolean } | null;
}

/**
 * FLIP the keyed children (`data-flip-key`) of a container across renders: moved children glide to their new place,
 * new ones fly in from `enterFrom` (staggered), and removed ones leave as a ghost flying to `exitTo`. Rects are
 * measured once per commit (no layout thrash in between), and nothing runs under reduced motion.
 */
export function useFlip(ref: RefObject<HTMLElement | null>, deps: unknown[], opts: FlipOptions = {}): void {
  const prev = useRef(new Map<string, { el: Element; rect: DOMRectReadOnly }>());
  const optsRef = useRef(opts);
  optsRef.current = opts;
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const now = new Map<string, { el: Element; rect: DOMRectReadOnly }>();
    root.querySelectorAll('[data-flip-key]').forEach((el) => now.set(el.getAttribute('data-flip-key')!, { el, rect: el.getBoundingClientRect() }));
    const old = prev.current;
    prev.current = now;
    if (dur('card') <= 0) return;
    let entering = 0;
    const from = optsRef.current.enterFrom?.() ?? null;
    for (const [key, cur] of now) {
      const was = old.get(key);
      if (was) flipFrom(cur.el, was.rect);
      else if (from) flipFrom(cur.el, from, { fade: true, delay: entering++ * dur('stagger') });
    }
    for (const [key, was] of old) {
      if (now.has(key)) continue;
      const to = optsRef.current.exitTo?.(key);
      if (to !== null && to !== undefined) flyGhost(was.el, was.rect, to.rect, { lift: to.lift });
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Whether this browser can run view transitions (and motion is on). */
export function canViewTransition(): boolean {
  return typeof document !== 'undefined' && 'startViewTransition' in document && dur('screen') > 0;
}

/**
 * Run a screen change inside a view transition (the old screen fades and slides out as the new one comes in, see
 * ui.css), or straight away where unsupported or under reduced motion; the screen's CSS entrance is the fallback.
 * `update` must commit synchronously (wrap React state in flushSync).
 */
export function screenTransition(update: () => void): void {
  if (!canViewTransition()) return update();
  (document as Document & { startViewTransition(cb: () => void): unknown }).startViewTransition(() => {
    inViewTransition = true;
    try {
      update();
    } finally {
      inViewTransition = false;
    }
  });
}

let inViewTransition = false;
/** True while a view transition's update renders: a screen mounted then skips its own CSS entrance. */
export const renderingInViewTransition = (): boolean => inViewTransition;
