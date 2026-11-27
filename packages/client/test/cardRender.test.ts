import { describe, expect, it } from 'vitest';
import { ALL_CARDS } from '@wizwar/engine';
import { breakLines, fitRules, RULES, type Measure } from '../src/cardRender';
import { cardRulesText, setLocale } from '../src/i18n';

// specs/004-card-system FR-003: every card's rules text fits its box, in English and the pseudo-locale. The real
// check uses the browser's font metrics; this one approximates a book serif (about half an em per character,
// wider for capitals) so it can run in CI without a browser.
const approx: Measure = (text, size) => [...text].reduce((w, ch) => w + (/[A-Z]/.test(ch) ? 0.66 : /[ilj.,'’]/.test(ch) ? 0.3 : 0.5) * size, 0);

describe('card text layout', () => {
  it('breaks lines at the box width and keeps inline icons', () => {
    const lines = breakLines('aaa bbb {icon:los} ccc', 60, 20, approx);
    expect(lines.every((l) => l.width <= 60)).toBe(true);
    expect(lines.flatMap((l) => l.runs).some((r) => 'icon' in r)).toBe(true);
  });

  for (const lang of ['en', 'pseudo']) {
    it(`every card's rules text fits its box (${lang})`, () => {
      setLocale(lang);
      const over = ALL_CARDS.filter((c) => c.type !== 'energy')
        .map((c) => ({ id: c.id, f: fitRules(cardRulesText(c.id), approx) }))
        .filter((x) => !x.f.fits)
        .map((x) => `${x.id} (${x.f.lines.length} lines at ${x.f.size}px > ${RULES.h}px)`);
      expect(over).toEqual([]);
    });
  }
});
