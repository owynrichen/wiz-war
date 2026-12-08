import { useEffect, useRef, type CSSProperties } from 'react';
import { dur, pulse } from './motion';
import { t } from '../i18n';

export interface PortraitWizard {
  id: string;
  name: string;
  life: number;
  /** the wizard's team colour (from the game's palette, e.g. a seat colour token) */
  colour?: string;
  /** the team pattern over the colour, a CSS image (teamPatterns.ts patternImage) */
  pattern?: string;
  /** a portrait image URL; the name's first letter if none */
  image?: string;
  /** whose turn it is */
  active?: boolean;
  /** out of the game */
  out?: boolean;
}

export interface PortraitStripProps {
  wizards: PortraitWizard[];
  /** names the list for screen readers */
  label: string;
  size?: 'sm' | 'md' | 'lg';
  orientation?: 'vertical' | 'horizontal';
  /** makes each portrait a button */
  onSelect?: (id: string) => void;
}

/** The accessible name of one portrait: name, life, and turn or out. */
export function portraitLabel(w: PortraitWizard): string {
  const parts = [t('ui.portrait.label', { name: w.name, life: w.life })];
  if (w.active) parts.push(t('ui.portrait.active'));
  if (w.out) parts.push(t('ui.portrait.out'));
  return parts.join(', ');
}

/** Small wizard portraits in gold rings with life badges (spec 007, "From Sapphire"). */
export function PortraitStrip({ wizards, label, size = 'md', orientation = 'vertical', onSelect }: PortraitStripProps) {
  return (
    <ul className="ui-portraits" aria-label={label} data-size={size} data-orientation={orientation}>
      {wizards.map((w) => {
        const face = (
          <>
            {/* the initial and life are drawn from attributes (CSS content), so the accessible name is the only text */}
            <span
              className="ui-portrait-face"
              data-initial={w.image ? undefined : Array.from(w.name)[0]}
              data-pattern={w.pattern ? '' : undefined}
              style={w.colour ? ({ '--ui-portrait-colour': w.colour, ...(w.pattern ? { '--ui-portrait-pattern': w.pattern } : {}) } as CSSProperties) : undefined}
              aria-hidden="true"
            >
              {w.image && <img src={w.image} alt="" />}
            </span>
            <span className="ui-portrait-ring" aria-hidden="true" />
            <LifeBadge life={w.life} />
          </>
        );
        return (
          <li key={w.id} className="ui-portrait" data-active={w.active ? '' : undefined} data-out={w.out ? '' : undefined}>
            {onSelect ? (
              <button type="button" className="ui-portrait-btn" aria-label={portraitLabel(w)} aria-current={w.active || undefined} onClick={() => onSelect(w.id)}>
                {face}
              </button>
            ) : (
              <span className="ui-portrait-btn" role="img" aria-label={portraitLabel(w)}>
                {face}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The life badge: on a change it counts to the new value and pulses, red for damage and gold for healing (the
 * tint clears when the count lands). Under reduced motion it just shows the new number.
 */
function LifeBadge({ life }: { life: number }) {
  const el = useRef<HTMLSpanElement>(null);
  const shown = useRef(life);
  useEffect(() => {
    const node = el.current;
    const from = shown.current;
    if (!node || from === life) return;
    const ms = dur('feedback');
    node.dataset.delta = life < from ? 'damage' : 'heal';
    pulse(node);
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const k = ms > 0 ? Math.min(1, (now - start) / ms) : 1;
      const v = Math.round(from + (life - from) * k);
      shown.current = v;
      node.dataset.life = String(v);
      if (k < 1) raf = requestAnimationFrame(step);
      else delete node.dataset.delta;
    };
    if (ms > 0) raf = requestAnimationFrame(step);
    else step(start);
    return () => {
      cancelAnimationFrame(raf);
      shown.current = life;
      node.dataset.life = String(life);
      delete node.dataset.delta;
    };
  }, [life]);
  return <span ref={el} className="ui-portrait-life" data-life={shown.current} aria-hidden="true" />;
}
