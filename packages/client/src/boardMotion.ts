// The 2D board's CSS animations follow Settings → Gameplay → Animation speed (wiz-war-ce5): every finite animation and
// transition created inside the board (found after each DOM change, before its delay runs out) gets its playbackRate set to the speed, so durations and delays scale by
// the clock (time-based, as the 3D scene clock does) without touching the many durations in play.css. Looping ambient
// glows keep their pace, and the sector turn is already timed by spinMs. Under reduced motion a finite animation
// jumps straight to its end state.
import { useEffect, type RefObject } from 'react';
import { ANIM_SPEED, getSetting } from './settings';
import { prefersReducedMotion } from './ui/motion';

/** animations timed elsewhere (sectorSpin.ts scales the turn's duration itself) */
const OWN_CLOCK = new Set(['sector-spin', 'sector-fade']);

export function boardSpeed(): number {
  return ANIM_SPEED[getSetting('gameplay.animSpeed')] ?? 1;
}

/** Applies the speed (or reduced motion) to one animation; returns what it did, for tests. */
export function paceAnimation(a: Animation, speed = boardSpeed(), reduced = prefersReducedMotion()): 'skip' | 'finish' | 'rate' | 'none' {
  const name = (a as Animation & { animationName?: string }).animationName;
  if (name && OWN_CLOCK.has(name)) return 'skip';
  const iterations = a.effect?.getTiming().iterations;
  if (iterations === Infinity) return 'skip';
  if (reduced) {
    try {
      a.finish();
    } catch {
      // not finishable (no end): leave it
    }
    return 'finish';
  }
  if (speed === 1) return 'none';
  a.playbackRate = speed;
  return 'rate';
}

/** Pace every CSS animation and transition that starts inside the element. */
export function useBoardAnimSpeed(ref: RefObject<Element | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof el.getAnimations !== 'function') return;
    const paced = new WeakSet<Animation>();
    const pace = () => {
      const speed = boardSpeed();
      const reduced = prefersReducedMotion();
      for (const a of el.getAnimations({ subtree: true })) {
        if (paced.has(a)) continue;
        paced.add(a);
        paceAnimation(a, speed, reduced);
      }
    };
    // a new element or class makes its animations at the next style pass, which getAnimations() forces
    const mo = new MutationObserver(pace);
    mo.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
    // transitions start from a style change that may come from outside (a hover): catch them as they run
    el.addEventListener('transitionrun', pace, true);
    el.addEventListener('animationstart', pace, true);
    pace();
    return () => {
      mo.disconnect();
      el.removeEventListener('transitionrun', pace, true);
      el.removeEventListener('animationstart', pace, true);
    };
  }, [ref]);
}
