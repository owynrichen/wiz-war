import { dur } from './motion';
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { play } from '../audio';
import { Panel } from './Panel';

const PREFIX = 'wizwar.ui.panel.';

/** The remembered open state of a panel, or `fallback` if none was saved. */
export function loadPanelOpen(id: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(PREFIX + id);
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}

export function savePanelOpen(id: string, open: boolean): void {
  try {
    localStorage.setItem(PREFIX + id, open ? '1' : '0');
  } catch {
    // storage blocked: remembered for this page only
  }
}

/** The panel's physical side that meets its tab (for the clip-path notch, which has no logical form). */
export function joinSide(edge: 'start' | 'end', rtl: boolean): 'left' | 'right' {
  return (edge === 'start') !== rtl ? 'left' : 'right';
}

interface Group {
  open: string | null;
  setOpen: (id: string | null) => void;
}
const GroupContext = createContext<Group | null>(null);

/** Floating panels in a group: at most one is open at a time (spec 007 "Gameplay"). */
export function FloatingPanelGroup({ children, storageKey }: { children: ReactNode; storageKey?: string }) {
  const [open, setOpenState] = useState<string | null>(() => {
    if (!storageKey) return null;
    try {
      return localStorage.getItem(PREFIX + storageKey) || null;
    } catch {
      return null;
    }
  });
  const setOpen = useCallback(
    (id: string | null) => {
      setOpenState(id);
      if (!storageKey) return;
      try {
        if (id) localStorage.setItem(PREFIX + storageKey, id);
        else localStorage.removeItem(PREFIX + storageKey);
      } catch {
        // storage blocked
      }
    },
    [storageKey],
  );
  return <GroupContext.Provider value={{ open, setOpen }}>{children}</GroupContext.Provider>;
}

export interface FloatingPanelProps {
  /** stable id: remembers the open state (outside a group) and names the group's open panel */
  id: string;
  /** the edge tab's text and the panel's accessible name */
  title: string;
  edge?: 'start' | 'end';
  defaultOpen?: boolean;
  /** controlled open state (overrides the group and storage) */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** offset from the top of the positioned parent */
  top?: string;
  /** the panel's width */
  width?: string;
  children: ReactNode;
}

/**
 * A panel floating over the board's edge that collapses to a painted edge tab with a gem pull. The tab is a
 * disclosure button (aria-expanded); Esc in the panel closes it and returns focus to the tab.
 */
export function FloatingPanel({ id, title, edge = 'start', defaultOpen = false, open: controlled, onOpenChange, top, width, children }: FloatingPanelProps) {
  const group = useContext(GroupContext);
  const [own, setOwn] = useState(() => loadPanelOpen(id, defaultOpen));
  const open = controlled ?? (group ? group.open === id : own);
  const bodyId = useId();
  const tab = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const focusBody = useRef(false);
  // the tab keeps its joined look until the panel has folded back into it
  const [closing, setClosing] = useState(false);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) setClosing(true);
    if (open) setClosing(false);
    wasOpen.current = open;
    if (open) return;
    // the fold's animationend clears it; this covers no animation (motion.css not loaded yet)
    const h = setTimeout(() => setClosing(false), dur('panel') + 100);
    return () => clearTimeout(h);
  }, [open]);
  const set = (next: boolean) => {
    if (next !== open) void play(next ? 'ui-open' : 'ui-close');
    onOpenChange?.(next);
    if (controlled !== undefined) return;
    if (group) group.setOpen(next ? id : group.open === id ? null : group.open);
    else {
      setOwn(next);
      savePanelOpen(id, next);
    }
  };
  // where the tab meets the panel, for the notch that opens the panel's rim under it (ui.css)
  const wrap = useRef<HTMLDivElement>(null);
  const [join, setJoin] = useState<{ side: 'left' | 'right'; top: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const w = wrap.current;
    const t = tab.current;
    const b = body.current;
    if (!w || !t || !b) return;
    const measure = () => {
      const next = { side: joinSide(edge, getComputedStyle(w).direction === 'rtl'), top: t.offsetTop - b.offsetTop, h: t.offsetHeight };
      setJoin((j) => (j && j.side === next.side && j.top === next.top && j.h === next.h ? j : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(t);
    ro.observe(b);
    return () => ro.disconnect();
  }, [edge]);
  useEffect(() => {
    if (open && focusBody.current) body.current?.focus();
    focusBody.current = false;
  }, [open]);
  // the visible height (Safari's toolbars, an on-screen keyboard) caps an open panel, as for dialogs
  useEffect(() => {
    const vv = window.visualViewport;
    const w = wrap.current;
    if (!open || !vv || !w) return;
    const fit = () => w.style.setProperty('--ui-vvh', `${vv.height}px`);
    fit();
    vv.addEventListener('resize', fit);
    return () => vv.removeEventListener('resize', fit);
  }, [open]);
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !open) return;
    e.stopPropagation();
    set(false);
    tab.current?.focus();
  };
  const style = {
    ...(top ? { ['--ui-floating-top' as string]: top } : {}),
    ...(width ? { ['--ui-floating-w' as string]: width } : {}),
    ...(join ? { ['--ui-join-top' as string]: `${join.top}px`, ['--ui-join-h' as string]: `${join.h}px` } : {}),
  };
  return (
    <div
      ref={wrap}
      className="ui-floating"
      data-panel={id}
      data-edge={edge}
      data-join={join?.side}
      data-open={open ? '' : undefined}
      data-closing={closing && !open ? '' : undefined}
      style={style}
      onKeyDown={onKey}
      onAnimationEnd={(e) => {
        if (e.animationName.startsWith('ui-conceal')) setClosing(false);
      }}
    >
      <button
        ref={tab}
        type="button"
        className="ui-edgetab"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => {
          focusBody.current = !open;
          set(!open);
        }}
      >
        <span className="ui-edgetab-label">{title}</span>
      </button>
      <div ref={body} id={bodyId} className="ui-floating-body" role="region" aria-label={title} tabIndex={-1} inert={!open}>
        <Panel glass>{children}</Panel>
      </div>
    </div>
  );
}
