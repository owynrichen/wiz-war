import { describe, expect, it } from 'vitest';
import { shouldShowTour } from '../src/menuTourState';
import script from '../../../data/tutorial/menu-tour.json';
import en from '../../../data/locales/en.tutorial.json';

const base = { seen: null, automated: false, asked: false, deepLink: false };

describe('menu tour', () => {
  it('shows once, not over a deep link, and to automation only when asked', () => {
    expect(shouldShowTour(base)).toBe(true);
    expect(shouldShowTour({ ...base, seen: 'seen' })).toBe(false);
    expect(shouldShowTour({ ...base, deepLink: true })).toBe(false);
    expect(shouldShowTour({ ...base, automated: true })).toBe(false);
    expect(shouldShowTour({ ...base, automated: true, asked: true })).toBe(true);
  });
  it('has text for every step', () => {
    const text = en as Record<string, string>;
    for (const s of script.steps) {
      expect(text[s.title], s.title).toBeTypeOf('string');
      expect(text[s.say], s.say).toBeTypeOf('string');
    }
  });
});
