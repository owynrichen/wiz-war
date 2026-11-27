import { describe, expect, it } from 'vitest';
import { cardName, cardRulesText, pseudo, pseudoLocale, setLocale, textParts, untranslated } from '../src/i18n';

// specs/004-card-system FR-004: card text by language, English fallback, pseudo-locale for layout testing
describe('card text by language', () => {
  it('English names and rules text come from the locale bundle', () => {
    setLocale('en');
    expect(cardName('elemental-fireball')).toBe('Fireball');
    expect(cardRulesText('elemental-fireball')).toMatch(/magical fire damage/);
  });

  it('unknown languages and unknown cards fall back', () => {
    setLocale('xx');
    expect(cardName('elemental-fireball')).toBe('Fireball');
    expect(cardName('no-such-card')).toBe('no-such-card');
  });

  it('the pseudo-locale translates every card string, lengthens it, and keeps placeholders', () => {
    const p = pseudoLocale();
    expect(untranslated(p)).toEqual([]);
    expect(pseudo('Deal {icon:los} damage')).toContain('{icon:los}');
    const en = 'Searing flames inflict 5 magical fire damage to target object, wizard, or creature.';
    expect(pseudo(en).length).toBeGreaterThan(en.length * 1.3);
    setLocale('pseudo');
    expect(cardName('elemental-fireball')).toMatch(/^⟦.*⟧$/);
  });

  it('splits rules text into words and inline icons', () => {
    expect(textParts('Cast through {icon:los} walls')).toEqual([{ text: 'Cast through ' }, { icon: 'los' }, { text: ' walls' }]);
  });
});
