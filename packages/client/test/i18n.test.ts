import { CREATURE_MESSAGES } from '../../engine/src/creatures.js';
import { GRIMOIRE_MESSAGES } from '../../engine/src/cards/grimoire.js';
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

// specs/005-localization FR-001: interface messages with ICU-style placeholders, plurals and select
import { format, keyProblems, registerMessages, t } from '../src/i18n';
import enUi from '../../../data/locales/en.ui.json';
import enLibrary from '../../../data/locales/en.library.json';
import enSettings from '../../../data/locales/en.settings.json';
import enReport from '../../../data/locales/en.report.json';
import enRules from '../../../data/locales/en.rules.json';
import enCredits from '../../../data/locales/en.credits.json';
import { ENGINE_MESSAGES } from '@wizwar/engine';

describe('interface messages', () => {
  it('fills placeholders and formats numbers', () => {
    expect(format('{name} casts {card}', { name: 'Mordrax', card: 'Fireball' })).toBe('Mordrax casts Fireball');
    expect(format('{n} points', { n: 1234 })).toBe('1,234 points');
  });

  it('picks plural forms by the language rules, with exact matches first', () => {
    const msg = 'The wall takes {n, plural, =0 {no cracks} one {# crack} other {# cracks}}.';
    expect(format(msg, { n: 0 })).toBe('The wall takes no cracks.');
    expect(format(msg, { n: 1 })).toBe('The wall takes 1 crack.');
    expect(format(msg, { n: 3 })).toBe('The wall takes 3 cracks.');
  });

  it('selects by value, with nested placeholders', () => {
    const msg = '{kind, select, door {{who} opens the door} other {{who} moves}}';
    expect(format(msg, { kind: 'door', who: 'Zephyria' })).toBe('Zephyria opens the door');
    expect(format(msg, { kind: 'step', who: 'Zephyria' })).toBe('Zephyria moves');
  });

  it('falls back to English and to the key, and pseudo-translates the result', () => {
    setLocale('xx');
    expect(t('lang.label')).toBe('Language');
    expect(t('no.such.key')).toBe('no.such.key');
    setLocale('pseudo');
    expect(t('lang.label')).toMatch(/^⟦Láñgüágé/);
    setLocale('en');
  });

  it('reports missing, extra and changed keys against English', () => {
    // the settings menu's, report, Library and rules chunks' text, as when those chunks have loaded
    registerMessages(enSettings);
    registerMessages(enReport);
    registerMessages(enLibrary);
    registerMessages(enRules);
    registerMessages(enCredits);
    // the creatures' messages come with the expansion code
    registerMessages(CREATURE_MESSAGES);
    registerMessages(GRIMOIRE_MESSAGES);
    const english = Object.fromEntries(
      Object.entries({ ...enUi, ...enSettings, ...enReport, ...enLibrary, ...enRules, ...enCredits, ...ENGINE_MESSAGES }).filter(([k]) => !k.startsWith('_')),
    ) as Record<string, string>;
    expect(keyProblems({ ...english })).toEqual([]);
    const { 'lang.name': _gone, ...rest } = english;
    expect(keyProblems({ ...rest, 'lang.label': 'Sprache {x}', extra: 'x' })).toEqual(['placeholders differ in lang.label', 'missing lang.name', 'extra extra']);
  });
});
