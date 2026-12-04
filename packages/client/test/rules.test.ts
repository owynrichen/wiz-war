// Rules reference (specs/006-rules-reference): sections, search, deep links and cross-links.
import { describe, expect, it } from 'vitest';
import { findEntry } from '../src/libraryData';
import { hasKey, setLocale, t } from '../src/i18n';
import { CALLOUTS, EXAMPLE_CARD, parseRulesPath, paragraphs, RULES_FIGURES, RULES_SECTIONS, rulesIcons, searchRules, sectionForPhase } from '../src/rulesData';
import { CARD_DEFS } from '@wizwar/engine';
import { existsSync } from 'node:fs';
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

  it('every illustration exists: painted icons, example cards (in the Library) and their captions', () => {
    for (const id of rulesIcons()) expect(existsSync(new URL(`../../../assets/cards/icons/${id}.webp`, import.meta.url)), id).toBe(true);
    expect(CARD_DEFS[EXAMPLE_CARD]).toBeTruthy();
    for (const c of CALLOUTS) expect(hasKey(`rules.cards.callout.${c.id}`), c.id).toBe(true);
    const sections = new Set(RULES_SECTIONS.map((s) => s.id));
    for (const [section, figs] of Object.entries(RULES_FIGURES)) {
      expect(sections.has(section as never), section).toBe(true);
      for (const c of figs!.cards) {
        expect(CARD_DEFS[c], c).toBeTruthy();
        expect(findEntry('cards', c), `Library entry ${c}`).toBeTruthy();
        expect(hasKey(`rules.fig.card.${c}`), c).toBe(true);
      }
      for (const b of figs!.boards) for (const k of [`rules.fig.board.${b}`, `rules.fig.board.${b}.alt`]) expect(hasKey(k), k).toBe(true);
    }
    // and no caption is left over from a figure that was removed
    const used = new Set(
      Object.values(RULES_FIGURES).flatMap((f) => [...f!.cards.map((c) => `rules.fig.card.${c}`), ...f!.boards.flatMap((b) => [`rules.fig.board.${b}`, `rules.fig.board.${b}.alt`])]),
    );
    for (const k of Object.keys(enRules)) if (/^rules\.fig\.(card|board)\./.test(k)) expect(used.has(k), k).toBe(true);
  });
});
