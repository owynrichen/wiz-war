import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import { prefersReducedMotion } from './motion';

const HINT_PREFIX = 'wizwar.scrollHint.';

/**
 * A row of controls that scrolls sideways when it doesn't fit (wiz-war-n7h), and shows that it does: the edges fade
 * where there is more, the next control peeks in, chevron buttons scroll a page each way, and the first time a row
 * overflows it nudges along and back (not with reduced motion). Every control stays in the tab order (focus scrolls
 * it into view); the chevrons are labelled buttons for pointer and screen reader users and skipped by Tab, since
 * Tab already walks the row. The chevrons (‹ ›) are bidi-mirrored characters, so they point the right way right to left.
 */
export function ScrollRow({ id, label, className, trackClassName, children }: { id: string; label: string; className?: string; trackClassName?: string; children: ReactNode }) {
  const track = useRef<HTMLDivElement>(null);
  const trackId = useId();
  const [edges, setEdges] = useState({ back: false, more: false });
  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      const at = Math.abs(el.scrollLeft);
      const next = { back: max > 1 && at > 1, more: max > 1 && at < max - 1 };
      setEdges((e) => (e.back === next.back && e.more === next.more ? e : next));
    };
    measure();
    // a focused control comes fully into view, clear of the faded edges and the chevrons
    const reveal = (e: FocusEvent) => {
      const r = (e.target as HTMLElement).getBoundingClientRect();
      const t = el.getBoundingClientRect();
      const room = Math.min(48, t.width / 6);
      const dx = r.left < t.left + room ? r.left - t.left - room : r.right > t.right - room ? r.right - t.right + room : 0;
      // at once: Safari drops a smooth scroll started while it moves focus
      if (dx) el.scrollBy({ left: dx });
    };
    el.addEventListener('focusin', reveal);
    el.addEventListener('scroll', measure, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    for (const c of Array.from(el.children)) ro?.observe(c);
    return () => {
      el.removeEventListener('focusin', reveal);
      el.removeEventListener('scroll', measure);
      ro?.disconnect();
    };
  }, []);
  // the first time this row overflows: a nudge along and back, so the scroll is seen
  useEffect(() => {
    const el = track.current;
    if (!el || !edges.more || prefersReducedMotion()) return;
    try {
      if (localStorage.getItem(HINT_PREFIX + id)) return;
      localStorage.setItem(HINT_PREFIX + id, '1');
    } catch {
      return;
    }
    const rtl = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
    // only from the start, and back only from where the nudge left it: a row someone else scrolled (a swipe, a
    // screen reader, focus) is left alone, so no control slides away from under a tap (wiz-war-2xy)
    let moving = false;
    const go = setTimeout(() => {
      if (Math.abs(el.scrollLeft) > 1) return;
      moving = true;
      el.scrollBy({ left: 56 * rtl, behavior: 'smooth' });
    }, 500);
    const back = setTimeout(() => {
      if (moving && Math.abs(Math.abs(el.scrollLeft) - 56) <= 2) el.scrollBy({ left: -56 * rtl, behavior: 'smooth' });
    }, 1200);
    // the player got there first: no nudge, and one under way stops where it is
    const stop = () => {
      clearTimeout(go);
      clearTimeout(back);
      if (moving) el.scrollTo({ left: el.scrollLeft });
      moving = false;
    };
    // the whole row: a press on a chevron counts too (wiz-war-2xy)
    const row = el.parentElement ?? el;
    row.addEventListener('focusin', stop);
    row.addEventListener('pointerdown', stop);
    return () => {
      stop();
      row.removeEventListener('focusin', stop);
      row.removeEventListener('pointerdown', stop);
    };
  }, [edges.more, id]);
  const page = (dir: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
    el.scrollBy({ left: dir * rtl * el.clientWidth * 0.75, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  };
  return (
    <div className={['ui-scrollrow', className].filter(Boolean).join(' ')} data-back={edges.back ? '' : undefined} data-more={edges.more ? '' : undefined}>
      <button
        type="button"
        className="ui-scrollrow-btn ui-scrollrow-back"
        tabIndex={-1}
        aria-controls={trackId}
        aria-label={t('ui.scroll.back', { label })}
        hidden={!edges.back}
        onClick={() => page(-1)}
      >
        <span aria-hidden="true">‹</span>
      </button>
      <div ref={track} id={trackId} className={['ui-scrollrow-track', trackClassName].filter(Boolean).join(' ')}>
        {children}
      </div>
      <button
        type="button"
        className="ui-scrollrow-btn ui-scrollrow-more"
        tabIndex={-1}
        aria-controls={trackId}
        aria-label={t('ui.scroll.more', { label })}
        hidden={!edges.more}
        onClick={() => page(1)}
      >
        <span aria-hidden="true">›</span>
      </button>
    </div>
  );
}
