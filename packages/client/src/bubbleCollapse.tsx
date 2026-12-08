// The tutor's talk bubble folds away once its line has been said (wiz-war-49z): when the voice ends, or after a
// reading-time estimate when the line isn't heard (muted, captions only, no recording). A small speech button by the
// tutor opens it again; the Accessibility setting "keep the tutor's words open" turns this off. The words stay in the
// live region either way. Folding hides the whole dialog (title and buttons too, wiz-war-7et); only the speech button
// stays, with a dot while the newest line hasn't been reopened, and T toggles it from the keyboard.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from './i18n';
import { useSetting } from './settings';

/** About how long the line takes to read, in ms: ~3 words a second, at least 4 s. */
export function readingMs(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(4000, Math.min(20000, 1500 + words * 330));
}

/** Pause after the voice ends before folding, so the last words can still be glanced at. */
const AFTER_VOICE_MS = 1200;

/**
 * `crowded`: on a phone the guide, even with its words folded, still covers your wizard or what you must click: then
 * it folds away at once (wiz-war-830.7.5.18), the speech button still opening it ("keep the words open" still wins).
 */
export function useBubbleCollapse(lineKey: string, text: string, talking: boolean, voiced: boolean, crowded = false): { collapsed: boolean; fresh: boolean; toggle: () => void; engage: () => void } {
  const [keep] = useSetting('accessibility.keepBubble');
  const [done, setDone] = useState(false);
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState(true);
  const talked = useRef(false);
  // pressed while open (a ref: no render under the finger, which could move what it is pressing)
  const engaged = useRef(false);
  useEffect(() => {
    setDone(false);
    setOpen(false);
    setFresh(true);
    talked.current = false;
    engaged.current = false;
  }, [lineKey]);
  // heard: when the voice stops
  useEffect(() => {
    if (!voiced) return;
    if (talking) {
      talked.current = true;
      return;
    }
    if (!talked.current) return;
    const id = setTimeout(() => setDone(true), AFTER_VOICE_MS);
    return () => clearTimeout(id);
  }, [voiced, talking, lineKey]);
  // not heard: after the time it takes to read
  useEffect(() => {
    if (voiced) return;
    const id = setTimeout(() => setDone(true), readingMs(text));
    return () => clearTimeout(id);
  }, [voiced, text, lineKey]);
  const collapsed = !keep && (crowded || done) && !open && !engaged.current;
  const toggle = () => {
    setFresh(false);
    if (collapsed) setOpen(true);
    else {
      engaged.current = false;
      setOpen(false);
      setDone(true);
    }
  };
  // a finger or pointer pressed on the open bubble: the player is using it, so it stays open for this line rather
  // than folding away under a tap on Next or Leave (wiz-war-3cm)
  const engage = () => {
    if (!collapsed) engaged.current = true;
  };
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 't' && e.key !== 'T') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      toggleRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return { collapsed, fresh: collapsed && fresh, toggle, engage };
}

/** The small speech button by the tutor: opens the folded bubble again (and folds it). */
export function BubbleToggle({ collapsed, fresh, controls, onToggle }: { collapsed: boolean; fresh?: boolean; controls: string; onToggle: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  // folding with focus inside the bubble (Next is focused on every step you read): focus goes to this button rather
  // than being dropped to the page (wiz-war-gm1)
  useLayoutEffect(() => {
    if (collapsed && document.getElementById(controls)?.contains(document.activeElement)) ref.current?.focus();
  }, [collapsed, controls]);
  return (
    <button
      ref={ref}
      type="button"
      className="guide-bubble-toggle"
      aria-expanded={!collapsed}
      aria-controls={controls}
      aria-keyshortcuts="T"
      data-fresh={fresh ? '' : undefined}
      aria-label={t(collapsed ? 'tutorial.bubbleShow' : 'tutorial.bubbleHide')}
      title={t(collapsed ? 'tutorial.bubbleShow' : 'tutorial.bubbleHide')}
      onClick={onToggle}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
        <path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H10l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="currentColor" />
        <circle cx="8" cy="10.5" r="1.3" fill="var(--ui-parchment)" />
        <circle cx="12" cy="10.5" r="1.3" fill="var(--ui-parchment)" />
        <circle cx="16" cy="10.5" r="1.3" fill="var(--ui-parchment)" />
      </svg>
    </button>
  );
}
