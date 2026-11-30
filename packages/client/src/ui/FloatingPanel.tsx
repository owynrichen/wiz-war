import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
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
  const set = (next: boolean) => {
    onOpenChange?.(next);
    if (controlled !== undefined) return;
    if (group) group.setOpen(next ? id : group.open === id ? null : group.open);
    else {
      setOwn(next);
      savePanelOpen(id, next);
    }
  };
  useEffect(() => {
    if (open && focusBody.current) body.current?.focus();
    focusBody.current = false;
  }, [open]);
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !open) return;
    e.stopPropagation();
    set(false);
    tab.current?.focus();
  };
  const style = { ...(top ? { ['--ui-floating-top' as string]: top } : {}), ...(width ? { ['--ui-floating-w' as string]: width } : {}) };
  return (
    <div className="ui-floating" data-edge={edge} data-open={open ? '' : undefined} style={style} onKeyDown={onKey}>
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
