// Display settings (wiz-war-3e3.14.4): high contrast and text size from Settings → Accessibility, applied as
// <html data-contrast> and <html data-text-size>, which swap the colour tokens and scale the rem-based ones
// (tokens.css).
import { getSetting, settings } from '../settings';

export function applyDisplay(): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  if (getSetting('accessibility.highContrast')) html.setAttribute('data-contrast', 'high');
  else html.removeAttribute('data-contrast');
  const size = getSetting('accessibility.textSize');
  if (size === '100') html.removeAttribute('data-text-size');
  else html.setAttribute('data-text-size', size);
}

settings().subscribe(applyDisplay);
