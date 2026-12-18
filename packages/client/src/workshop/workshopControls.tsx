// The Workshop's controls (specs/020-workshop-redesign): on the emerald form kit and the option A chips. A toggle
// chip (aria-pressed), a segmented or chip choice (a radio group: one tab stop, arrows move and choose), and a
// switch (a native checkbox with role=switch, painted by controls.css).
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { nextTabIndex } from '../ui';
import './workshopControls.css';

export function ToggleChip({ pressed, onChange, children, disabled }: { pressed: boolean; onChange: (on: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" className="chip wr-chip" aria-pressed={pressed} disabled={disabled} onClick={() => onChange(!pressed)}>
      {children}
    </button>
  );
}

/** The key's step in a radio group: arrows follow the reading direction, Down and Up go on and back. */
export function radioKey(key: string, rtl: boolean): string {
  return key === 'ArrowDown' ? (rtl ? 'ArrowLeft' : 'ArrowRight') : key === 'ArrowUp' ? (rtl ? 'ArrowRight' : 'ArrowLeft') : key;
}

export interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: readonly T[];
  name: (v: T) => ReactNode;
  onChange: (v: T) => void;
  /** pills in one joined track (a few short options), or separate chips (many, or long) */
  variant?: 'segmented' | 'chips' | 'grid' | 'swatches';
  /** a spoken name and tooltip for a choice whose content is a picture */
  describe?: (v: T) => string;
  disabled?: (v: T) => boolean;
  small?: boolean;
}

export function Choice<T extends string>({ label, value, options, name, onChange, variant = 'segmented', describe, disabled, small }: ChoiceProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const items = options.map((o) => ({ disabled: disabled?.(o) }));
  const at = Math.max(0, options.indexOf(value));
  const onKey = (e: KeyboardEvent) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const i = nextTabIndex(items, at, radioKey(e.key, rtl), rtl);
    if (i < 0) return;
    e.preventDefault();
    onChange(options[i]);
    ref.current?.querySelectorAll<HTMLButtonElement>('[role=radio]')[i]?.focus();
  };
  return (
    <div ref={ref} role="radiogroup" aria-label={label} className={`wr-choice ${variant} ${small ? 'sm' : ''}`} onKeyDown={onKey}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          data-value={o}
          aria-label={describe?.(o)}
          title={describe?.(o)}
          className={variant === 'chips' ? 'chip wr-chip' : undefined}
          aria-checked={o === value}
          tabIndex={o === value ? 0 : -1}
          disabled={disabled?.(o)}
          onClick={() => onChange(o)}
        >
          {name(o)}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, children, describedBy }: { checked: boolean; onChange: (on: boolean) => void; children: ReactNode; describedBy?: string }) {
  return (
    <label className="wr-switch">
      <input type="checkbox" role="switch" checked={checked} aria-describedby={describedBy} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

/** A section of the editor: numbered, collapsible, and its choices in one line while closed (native details). */
export function Section({ n, title, summary, problems = 0, open, children }: { n: number; title: string; summary: ReactNode; problems?: number; open?: boolean; children: ReactNode }) {
  return (
    <details className="wr-sec" open={open}>
      <summary>
        <span className={`wr-num ${problems ? 'bad' : ''}`} aria-hidden="true">
          {n}
        </span>
        <h3>{title}</h3>
        <span className={`wr-sum ${problems ? 'workshop-error' : ''}`}>{summary}</span>
      </summary>
      <div className="wr-sec-body">{children}</div>
    </details>
  );
}
