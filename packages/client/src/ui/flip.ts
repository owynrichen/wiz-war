// Card FLIP motion (docs/architecture/ui-design-system.md "Motion"): only the game imports it, so it stays out of
// the first screen's bundle.
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { animate, dur, type MotionOptions } from './motion';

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
