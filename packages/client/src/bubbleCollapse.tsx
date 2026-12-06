// The tutor's talk bubble folds away once its line has been said (wiz-war-49z): when the voice ends, or after a
// reading-time estimate when the line isn't heard (muted, captions only, no recording). A small speech button by the
// tutor opens it again; the Accessibility setting "keep the tutor's words open" turns this off. The words stay in the
// live region either way, and Next/Back stay in the folded bubble.
import { useEffect, useRef, useState } from 'react';
import { t } from './i18n';
import { useSetting } from './settings';

/** About how long the line takes to read, in ms: ~3 words a second, at least 4 s. */
export function readingMs(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(4000, Math.min(20000, 1500 + words * 330));
}

/** Pause after the voice ends before folding, so the last words can still be glanced at. */
const AFTER_VOICE_MS = 1200;

export function useBubbleCollapse(lineKey: string, text: string, talking: boolean, voiced: boolean): { collapsed: boolean; toggle: () => void } {
  const [keep] = useSetting('accessibility.keepBubble');
  const [done, setDone] = useState(false);
  const [open, setOpen] = useState(false);
  const talked = useRef(false);
  useEffect(() => {
    setDone(false);
    setOpen(false);
    talked.current = false;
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
  const collapsed = !keep && done && !open;
  return { collapsed, toggle: () => (collapsed ? setOpen(true) : (setOpen(false), setDone(true))) };
}

/** The small speech button by the tutor: opens the folded bubble again (and folds it). */
export function BubbleToggle({ collapsed, controls, onToggle }: { collapsed: boolean; controls: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="guide-bubble-toggle"
      aria-expanded={!collapsed}
      aria-controls={controls}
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
