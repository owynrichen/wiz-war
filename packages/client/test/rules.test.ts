// Rules reference (specs/006-rules-reference): sections, search, deep links and cross-links.
import { describe, expect, it } from 'vitest';
import { findEntry } from '../src/libraryData';
import { hasKey, setLocale, t } from '../src/i18n';
import { CALLOUTS, EXAMPLE_CARD, parseRulesPath, paragraphs, RULES_FIGURES, RULES_HEADINGS, RULES_SECTIONS, rulesIcons, searchRules, sectionForPhase } from '../src/rulesData';
import { CARD_DEFS } from '@wizwar/engine';
import { existsSync } from 'node:fs';
import enRules from '../../../data/locales/en.rules.json';
import enRulesFigures from '../../../data/locales/en.rules-figures.json';
import tablePoints from '../../../assets/rules/table.json';
import { CAMERA_CONTROLS, CAMERA_PRESETS, figureIcons, GOAL_STEPS, TABLE_MARKERS, TURN_STEPS } from '../src/rulesFiguresData';
import { KEY_ACTIONS } from '../src/keyNames';
import artManifest from '../../../data/art/manifest.json';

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

  it('sub-headings: text, ordered, unique anchors that never clash with paragraph anchors, alt text and approved pictures only', () => {
    const slug = (k: string) =>
      k
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
    const approved = new Set(artManifest.entries.filter((e) => e.kind === 'illustration' && e.status === 'approved').map((e) => e.id));
    for (const s of RULES_SECTIONS) {
      const hs = RULES_HEADINGS[s.id];
      let last = 0;
      const ids = new Set<string>();
      for (const h of hs) {
        expect(h.at, `${s.id}.${h.id} order`).toBeGreaterThan(last);
        expect(h.at, `${s.id}.${h.id} in range`).toBeLessThanOrEqual(s.paragraphs);
        last = h.at;
        expect(ids.has(h.id) || /^p\d+$/.test(h.id), `${s.id}.${h.id} anchor`).toBe(false);
        ids.add(h.id);
        expect(hasKey(`rules.${s.id}.h.${h.id}`), `${s.id}.${h.id}`).toBe(true);
        if (h.images?.length) expect(hasKey(`rules.${s.id}.h.${h.id}.alt`), `${s.id}.${h.id}.alt`).toBe(true);
        for (const img of h.images ?? []) {
          if ('icon' in img) expect(existsSync(new URL(`../../../assets/cards/icons/${img.icon}.webp`, import.meta.url)), img.icon).toBe(true);
          else expect(approved.has(slug(CARD_DEFS[img.card]?.illustration ?? '')), `${img.card} illustration approved`).toBe(true);
        }
      }
    }
    setLocale('en');
    expect(searchRules('Seam portals').map((s) => s.id)).toContain('classicGrimoire');
  });

  it('the match rules list links Custom Spellbook and the 9th edition deck to their own paragraphs', () => {
    setLocale('en');
    expect(t('rules.optional.p12')).toMatch(/^Custom Spellbook/);
    expect(t('rules.optional.p13')).toMatch(/^The 9th edition deck/);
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

  it('Overview, Turn structure and the 3D table (wiz-war-3e3.4.4): every figure, key and caption exists', () => {
    setLocale('en');
    for (const id of figureIcons()) expect(existsSync(new URL(`../../../assets/cards/icons/${id}.webp`, import.meta.url)), id).toBe(true);
    const keys = [
      'rules.fig.board.home',
      'rules.fig.board.home.alt',
      ...GOAL_STEPS.map((g) => `rules.fig.goal.${g.id}`),
      ...TURN_STEPS.flatMap((id) => [`rules.fig.turn.${id}`, `rules.fig.turn.${id}.note`]),
      'rules.fig.turn.counter',
      'rules.fig.table.alt',
      ...TABLE_MARKERS.map((m) => `rules.fig.table.${m}`),
      ...CAMERA_PRESETS.flatMap((p) => [`camera.${p.id}`, `rules.fig.camera.${p.id}`, `rules.fig.camera.${p.id}.alt`]),
      ...CAMERA_CONTROLS.flatMap((c) => [`rules.fig.controls.${c.id}`, `rules.fig.controls.${c.id}.how`]),
    ];
    for (const k of keys) expect(hasKey(k), k).toBe(true);
    // no key in the figures' file is left unused
    const used = new Set([
      ...keys,
      'rules.fig.goal.title',
      'rules.fig.goal.plus',
      'rules.fig.schools',
      'rules.fig.cantrip',
      'rules.fig.cardTypes',
      'rules.fig.turn.title',
      'rules.fig.table.title',
      'rules.fig.controls.title',
      'rules.fig.controls.rebind',
    ]);
    for (const k of Object.keys(enRulesFigures)) if (!k.startsWith('_')) expect(used.has(k), k).toBe(true);
    // the pictures (tools/rules-shots.mjs) and every numbered marker on the table picture, inside it
    for (const name of ['table', ...CAMERA_PRESETS.map((p) => `camera-${p.id}`)]) expect(existsSync(new URL(`../../../assets/rules/${name}.webp`, import.meta.url)), name).toBe(true);
    for (const m of TABLE_MARKERS) {
      const p = (tablePoints as Record<string, { x: number; y: number }>)[m];
      expect(p, m).toBeTruthy();
      for (const v of [p.x, p.y]) expect(v >= 0 && v <= 1, `${m} on the picture`).toBe(true);
    }
    // every key reference is a bindable action (keymap.ts), each preset's the matching view key
    for (const c of CAMERA_CONTROLS) for (const a of c.keys) expect(KEY_ACTIONS).toContain(a);
    expect(CAMERA_PRESETS.map((p) => p.key)).toEqual(['viewTop', 'viewAngle', 'viewFollow', 'viewFirst']);
    // their text is searchable
    expect(searchRules('discard pile').map((s) => s.id)).toContain('board3d');
    expect(searchRules('Thaumaturgy').map((s) => s.id)).toContain('overview');
  });
});
