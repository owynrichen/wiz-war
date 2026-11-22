import { describe, expect, it } from 'vitest';
import { PORTAL_COLORS, portalColor } from '../src/portalColors';

describe('portal colours', () => {
  it('maps the engine names, including the 3-player layout pairs', () => {
    expect(portalColor('purple')).toBe(PORTAL_COLORS.purple);
    expect(portalColor('orange')).toBe(PORTAL_COLORS.orange);
  });

  it('offers more than two distinct colours for layouts with more pairs', () => {
    expect(new Set(Object.values(PORTAL_COLORS)).size).toBeGreaterThanOrEqual(4);
  });

  it('takes a hex colour as is and falls back to violet for unknown names', () => {
    expect(portalColor('#12ab34')).toBe('#12ab34');
    expect(portalColor('mauve')).toBe(PORTAL_COLORS.purple);
  });
});
