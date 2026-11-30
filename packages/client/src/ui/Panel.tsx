import { useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode, type Ref } from 'react';

/** Below these sizes the ornaments are left off (KIT.md): corners under 160 px, the clasp under 240 px wide. */
export const CORNER_MIN = 160;
export const CLASP_MIN = 240;

export function ornamentFlags(width: number, height: number): { small: boolean; narrow: boolean } {
  return { small: Math.min(width, height) < CORNER_MIN, narrow: width < CLASP_MIN };
}

export interface PanelProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'aside' | 'header' | 'nav' | 'form';
  /** corner flourishes (dropped automatically on small panels) */
  corners?: boolean;
  /** the clasp on the top edge (dropped automatically on narrow panels) */
  clasp?: boolean;
  /** the glass frame for panels floating over the board: translucent parchment, true alpha outside the rim */
  glass?: boolean;
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

/** A painted 9-slice parchment panel with ornament overlays at the KIT.md anchors. */
export function Panel({ ref: outer, as: Tag = 'div', corners = true, clasp = false, glass = false, className, children, ...rest }: PanelProps) {
  const ref = useRef<HTMLElement>(null);
  const [flags, setFlags] = useState({ small: false, narrow: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || (!corners && !clasp)) return;
    const measure = () => {
      const next = ornamentFlags(el.offsetWidth, el.offsetHeight);
      setFlags((f) => (f.small === next.small && f.narrow === next.narrow ? f : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [corners, clasp]);
  return (
    <Tag
      ref={(el: HTMLElement | null) => {
        ref.current = el;
        if (typeof outer === 'function') outer(el as HTMLDivElement | null);
        else if (outer) outer.current = el as HTMLDivElement | null;
      }}
      className={['ui-panel', glass && 'ui-panel-glass', className].filter(Boolean).join(' ')}
      data-small={flags.small ? '' : undefined}
      data-narrow={flags.narrow ? '' : undefined}
      {...rest}
    >
      {corners &&
        (['tl', 'tr', 'bl', 'br'] as const).map((c) => <span key={c} className={`ui-orn ui-orn-corner ui-orn-${c}`} aria-hidden="true" />)}
      {clasp && <span className="ui-orn ui-orn-clasp" aria-hidden="true" />}
      {children}
    </Tag>
  );
}
