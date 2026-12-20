// The 2D UI's motion layer (specs/007-ui-redesign FR-005, docs/architecture/ui-design-system.md "Motion").
// Reduced motion (the system setting or the in-app one) sets <html data-reduce-motion>; the animation speed setting
// sets <html data-anim-speed>. Both drive --ui-anim-scale in tokens.css, which scales every --ui-dur-* token, so CSS
// animations follow them with no script. Script animations (WAAPI: FLIP cards, life pulses, shakes) read the same
// numbers through dur() below. Only transform and opacity animate, and nothing waits on an animation to finish.
import { useEffect, useState } from 'react';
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
  spring: 'linear(0, 0.78 26%, 1.07 50%, 0.99 80%, 1)',
  bounce: 'linear(0, 1.12 40%, 0.96 65%, 1)',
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
  const vt = (document as Document & { startViewTransition(cb: () => void): unknown }).startViewTransition(() => {
    inViewTransition = true;
    try {
      update();
    } finally {
      inViewTransition = false;
    }
  });
  quietAborts(vt);
}

/**
 * A view transition that is skipped or times out ("Transition was aborted because of timeout in DOM update": a busy
 * or backgrounded page) rejects its ready/finished/updateCallbackDone promises. Nothing waits on them, and the screen
 * change itself still happens, so the rejections must not surface as unhandled page errors (found by the client chaos
 * test, wiz-war-nhll.4).
 */
export function quietAborts(vt: unknown): void {
  const t = vt as Record<string, unknown> | null | undefined;
  for (const k of ['ready', 'finished', 'updateCallbackDone']) (t?.[k] as Promise<unknown> | undefined)?.catch?.(() => undefined);
}

let inViewTransition = false;
/** True while a view transition's update renders: a screen mounted then skips its own CSS entrance. */
export const renderingInViewTransition = (): boolean => inViewTransition;
