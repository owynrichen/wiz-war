// Rules reference (specs/006-rules-reference): sections, search, deep links and cross-links.
import { describe, expect, it } from 'vitest';
import { findEntry } from '../src/libraryData';
import { hasKey, setLocale, t } from '../src/i18n';
import { parseRulesPath, paragraphs, RULES_SECTIONS, searchRules, sectionForPhase } from '../src/rulesData';
import enRules from '../../../data/locales/en.rules.json';

describe('rules reference', () => {
  it('every section has a title and all its paragraphs, and no stray paragraph keys', () => {
    for (const s of RULES_SECTIONS) {
      expect(hasKey(`rules.${s.id}.title`), s.id).toBe(true);
      for (let i = 1; i <= s.paragraphs; i++) expect(hasKey(`rules.${s.id}.p${i}`), `${s.id}.p${i}`).toBe(true);
      expect(hasKey(`rules.${s.id}.p${s.paragraphs + 1}`), `${s.id} has more paragraphs than listed`).toBe(false);
    }
    const sections = new Set(RULES_SECTIONS.map((s) => s.id));
    for (const k of Object.keys(enRules)) {
      const m = k.match(/^rules\.(\w+)\.(title|p\d+)$/);
      if (m) expect(sections.has(m[1] as never), k).toBe(true);
    }
  });

  it('cross-links point at real sections and Library entries', () => {
    const ids = new Set(RULES_SECTIONS.map((s) => s.id));
    for (const s of RULES_SECTIONS) {
      for (const x of s.see) expect(ids.has(x), `${s.id} -> ${x}`).toBe(true);
      for (const l of s.library) expect(findEntry(l.section, l.id), `${s.id} -> ${l.section}/${l.id}`).toBeTruthy();
    }
  });

  it('search matches every word, ignoring case and accents, including the card glossary', () => {
    setLocale('en');
    expect(searchRules('')).toHaveLength(RULES_SECTIONS.length);
    expect(searchRules('DOOR').map((s) => s.id)).toContain('walls');
    expect(searchRules('stun move').map((s) => s.id)).toContain('movement');
    expect(searchRules('line of sight').map((s) => s.id)).toContain('cards');
    expect(searchRules('Lightning').map((s) => s.id)).toEqual(['cards']);
    expect(searchRules('xyzzy')).toEqual([]);
    setLocale('pseudo');
    expect(searchRules('door').map((s) => s.id)).toContain('walls');
    expect(paragraphs(RULES_SECTIONS[0])[0]).toMatch(/^⟦/);
    setLocale('en');
  });

  it('deep links and phase help', () => {
    expect(parseRulesPath('/rules/walls')).toBe('walls');
    expect(parseRulesPath('/rules/nonsense')).toBe('overview');
    expect(parseRulesPath('/rules')).toBe('overview');
    expect(sectionForPhase('moveCast')).toBe('turn');
    expect(sectionForPhase('discardDraw')).toBe('turn');
    expect(sectionForPhase('over')).toBe('treasures');
    expect(t('rules.matches', { n: 2 })).toBe('2 sections match');
  });
});
