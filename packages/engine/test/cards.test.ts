import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_CARDS, englishLocale, playableCards, validateCard } from '../src/index.js';

// specs/004-card-system: cards are data (FR-002) and their display text lives in locales (FR-004)
describe('card data', () => {
  it('every card definition is valid', () => {
    expect(ALL_CARDS.flatMap((c) => validateCard(c as never))).toEqual([]);
  });

  it('the validator reports a broken card', () => {
    const bad = { ...ALL_CARDS[0], id: 'Bad Id', type: 'spell', ranges: [], copies: 0, illustration: '' };
    const problems = validateCard(bad as never);
    expect(problems.some((p) => p.includes('id must be'))).toBe(true);
    expect(problems.some((p) => p.includes('type must be'))).toBe(true);
    expect(problems.some((p) => p.includes('copies'))).toBe(true);
    expect(problems.some((p) => p.includes('illustration'))).toBe(true);
  });

  it('cards that show two type or range icons list both', () => {
    const golem = ALL_CARDS.find((c) => c.id === 'mutation-golem-form')!;
    expect(golem.ranges).toEqual(['caster', 'los']);
    const flood = ALL_CARDS.find((c) => c.id === 'elemental-flood')!;
    expect(flood.types).toEqual(['neutral', 'counter']);
  });

  it('data/locales/en.json is up to date with the card data (run npm run locale:extract)', () => {
    const file = JSON.parse(readFileSync(new URL('../../../data/locales/en.json', import.meta.url), 'utf8'));
    expect(file).toEqual(englishLocale(playableCards()));
  });
});
