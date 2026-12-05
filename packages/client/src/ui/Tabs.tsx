import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Panel } from './Panel';
import { animate } from './motion';

export interface TabItem {
  id: string;
  label: ReactNode;
  disabled?: boolean;
  content: ReactNode;
}

/** The tab a key moves to (arrows follow the reading direction; Home/End), skipping disabled tabs; -1 for other keys. */
export function nextTabIndex(items: { disabled?: boolean }[], from: number, key: string, rtl = false): number {
  const n = items.length;
  const step = key === 'ArrowRight' ? (rtl ? -1 : 1) : key === 'ArrowLeft' ? (rtl ? 1 : -1) : key === 'Home' ? 1 : key === 'End' ? -1 : 0;
  if (!step) return -1;
  let i = key === 'Home' ? -1 : key === 'End' ? n : from;
  for (let k = 0; k < n; k++) {
    i = (i + step + n) % n;
    if (!items[i].disabled) return i;
  }
  return from;
}

/** Whether a tab row can scroll toward its start and end (RTL scrollLeft runs from 0 down to negative). */
export function scrollEdges(scrollLeft: number, scrollWidth: number, clientWidth: number): { start: boolean; end: boolean } {
  const at = Math.abs(scrollLeft);
  const max = scrollWidth - clientWidth;
  const start = at > 1;
  const end = max - at > 1;
  return { start, end };
}

export interface TabsProps {
  items: TabItem[];
  selected: string;
  onSelect: (id: string) => void;
  /** names the tab list for screen readers */
  label: string;
}

/**
 * WAI-ARIA tabs: one tab stop, arrow keys move and select, the panel is labelled by its tab. The panel is a framed
 * Panel and the selected tab is joined to it (ui.css). Tabs never wrap: a row too long for its space scrolls
 * sideways, with arrows at the ends that can scroll (pointer helpers; keyboard users move with the arrow keys).
 */
export function Tabs({ items, selected, onSelect, label }: TabsProps) {
  const base = useId();
  const list = useRef<HTMLDivElement>(null);
  const current = Math.max(
    0,
    items.findIndex((t) => t.id === selected),
  );
  const onKey = (e: KeyboardEvent) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const i = nextTabIndex(items, current, e.key, rtl);
    if (i < 0) return;
    e.preventDefault();
    onSelect(items[i].id);
    list.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[i]?.focus();
  };
  const active = items[current];
  const [edges, setEdges] = useState({ start: false, end: false });
  const panel = useRef<HTMLDivElement>(null);
  const [blend, setBlend] = useState<{ start: number; size: number } | null>(null);
  const measure = useCallback(() => {
    const el = list.current;
    if (!el) return;
    const next = scrollEdges(el.scrollLeft, el.scrollWidth, el.clientWidth);
    setEdges((e) => (e.start === next.start && e.end === next.end ? e : next));
    // where the selected tab meets the panel, inside the panel's padding box (inline-start based, RTL-safe)
    const tab = el.querySelector<HTMLElement>('[aria-selected=true]');
    const p = panel.current;
    if (!tab || !p) return setBlend(null);
    const rtl = getComputedStyle(p).direction === 'rtl';
    const tr = tab.getBoundingClientRect();
    const pr = p.getBoundingClientRect();
    const border = parseFloat(getComputedStyle(p).borderTopWidth) || 0;
    const rim = parseFloat(getComputedStyle(tab).getPropertyValue('--ui-frame-rim')) || 0;
    const start = Math.max(0, (rtl ? pr.right - tr.right : tr.left - pr.left) - border + rim);
    const size = Math.max(0, Math.min(tr.width - 2 * rim, pr.width - 2 * border - start));
    setBlend((b) => (b && Math.abs(b.start - start) < 0.5 && Math.abs(b.size - size) < 0.5 ? b : { start, size }));
  }, []);
  useEffect(measure, [measure, selected]);
  // the content crossfades in when the tab changes (not on first show)
  const shown = useRef(active?.id);
  // (on commit, so the fade is under way before anything reads the page)
  useLayoutEffect(() => {
    if (shown.current === active?.id) return;
    shown.current = active?.id;
    animate(panel.current, [{ opacity: 0.2 }, { opacity: 1 }], { dur: 'panel' });
  }, [active?.id]);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    // the row's own size and its tabs' (labels change width with the language and once fonts load)
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const c of el.children) ro.observe(c);
    return () => ro.disconnect();
  }, [measure, items.length]);
  const scroll = (toEnd: boolean) => {
    const el = list.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === 'rtl';
    el.scrollBy({ left: (toEnd !== rtl ? 1 : -1) * el.clientWidth * 0.6, behavior: 'smooth' });
  };
  const arrow = (toEnd: boolean) => (
    <button type="button" className="ui-tabscroll" data-to={toEnd ? 'end' : 'start'} tabIndex={-1} aria-hidden="true" hidden={!(toEnd ? edges.end : edges.start)} onClick={() => scroll(toEnd)}>
      {toEnd ? '›' : '‹'}
    </button>
  );
  return (
    <div className="ui-tabs">
      <div className="ui-tabbar">
        {arrow(false)}
        <div ref={list} role="tablist" aria-label={label} className="ui-tablist" onKeyDown={onKey} onScroll={measure}>
          {items.map((t, i) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${base}-tab-${t.id}`}
              className="ui-tab"
              aria-selected={i === current}
              aria-controls={i === current ? `${base}-panel-${t.id}` : undefined}
              tabIndex={i === current ? 0 : -1}
              disabled={t.disabled}
              onClick={() => onSelect(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {arrow(true)}
      </div>
      {active && (
        <Panel ref={panel} role="tabpanel" id={`${base}-panel-${active.id}`} aria-labelledby={`${base}-tab-${active.id}`} className="ui-tabpanel" tabIndex={0} corners={false}>
          {blend && <span className="ui-tab-blend" style={{ insetInlineStart: blend.start, inlineSize: blend.size }} aria-hidden="true" />}
          {active.content}
        </Panel>
      )}
    </div>
  );
}
