// Reduced motion (specs/007-ui-redesign FR-005): the system setting or the in-app one. The in-app setting sets
// <html data-reduce-motion>, which zeroes every --ui-dur-* token (tokens.css). It is kept in the settings store
// (settings.ts) on this device.
import { useEffect, useState } from 'react';
import { getSetting, setSetting, settings } from '../settings';

const QUERY = '(prefers-reduced-motion: reduce)';

export function reduceMotionSetting(): boolean {
  return getSetting('accessibility.reduceMotion');
}

/** Apply the saved setting to <html> (once at start, and whenever it changes). */
export function applyReduceMotion(on = reduceMotionSetting()): void {
  if (typeof document === 'undefined') return;
  if (on) document.documentElement.setAttribute('data-reduce-motion', '');
  else document.documentElement.removeAttribute('data-reduce-motion');
}

export function setReduceMotion(on: boolean): void {
  setSetting('accessibility.reduceMotion', on);
}

let last: boolean | null = null;
// any change to the setting (here, the settings menu, a reset) updates <html> and the script animations
settings().subscribe(() => {
  const on = reduceMotionSetting();
  if (on === last) return;
  last = on;
  applyReduceMotion(on);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('wizwar-reduce-motion'));
});

export function prefersReducedMotion(): boolean {
  return reduceMotionSetting() || (typeof matchMedia === 'function' && matchMedia(QUERY).matches);
}

/** True while motion should be reduced, for components that animate from script. */
export function useReducedMotion(): boolean {
  const [on, setOn] = useState(prefersReducedMotion);
  useEffect(() => {
    const update = () => setOn(prefersReducedMotion());
    const mq = typeof matchMedia === 'function' ? matchMedia(QUERY) : null;
    mq?.addEventListener('change', update);
    window.addEventListener('wizwar-reduce-motion', update);
    return () => {
      mq?.removeEventListener('change', update);
      window.removeEventListener('wizwar-reduce-motion', update);
    };
  }, []);
  return on;
}
