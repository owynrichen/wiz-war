// Rules reference (specs/006-rules-reference): sections, their text (data/locales/en.rules.json) and links to
// other sections and Library entries; search over the text in the active language.
import type { LibSection } from './libraryData';
import { label, t, traitName } from './i18n';
import en from '../../../data/locales/en.json';

export type RulesSection = 'overview' | 'turn' | 'movement' | 'walls' | 'attacks' | 'spells' | 'energy' | 'durations' | 'treasures' | 'optional' | 'cards' | 'board3d';

export interface RulesSectionDef {
  id: RulesSection;
  /** number of paragraphs: rules.<id>.p1 .. pN */
  paragraphs: number;
  see: RulesSection[];
  library: { section: LibSection; id: string }[];
}

export const RULES_SECTIONS: RulesSectionDef[] = [
  { id: 'overview', paragraphs: 3, see: ['turn', 'treasures'], library: [{ section: 'boards', id: 'layout-4' }] },
  { id: 'turn', paragraphs: 5, see: ['movement', 'durations', 'spells'], library: [] },
  {
    id: 'movement',
    paragraphs: 4,
    see: ['energy', 'walls'],
    library: [
      { section: 'objects', id: 'stone-block' },
      { section: 'cards', id: 'alchemy-speedstone' },
    ],
  },
  {
    id: 'walls',
    paragraphs: 4,
    see: ['movement'],
    library: [
      { section: 'boards', id: 'wall' },
      { section: 'boards', id: 'door' },
      { section: 'boards', id: 'portal' },
    ],
  },
  {
    id: 'attacks',
    paragraphs: 4,
    see: ['spells', 'treasures'],
    library: [
      { section: 'cards', id: 'elemental-fireball' },
      { section: 'table', id: 'stun' },
    ],
  },
  { id: 'spells', paragraphs: 3, see: ['energy', 'durations', 'cards'], library: [{ section: 'cards', id: 'cantrip-full-shield' }] },
  { id: 'energy', paragraphs: 2, see: ['movement', 'spells'], library: [{ section: 'cards', id: 'alchemy-energy-4' }] },
  { id: 'durations', paragraphs: 3, see: ['turn', 'optional'], library: [{ section: 'cards', id: 'cantrip-dispel' }] },
  { id: 'treasures', paragraphs: 3, see: ['overview', 'optional'], library: [{ section: 'objects', id: 'treasure' }] },
  { id: 'optional', paragraphs: 6, see: ['treasures', 'durations'], library: [] },
  { id: 'cards', paragraphs: 1, see: ['spells', 'energy'], library: [{ section: 'cards', id: 'elemental-fireball' }] },
  { id: 'board3d', paragraphs: 3, see: ['attacks', 'durations'], library: [] },
];

export const CARD_TYPES = ['attack', 'counter', 'neutral', 'item', 'energy'] as const;
export const CARD_RANGES = ['caster', 'adjacent', 'los', 'anywhere'] as const;
export const CARD_DURATIONS = ['instant', 'temporary', 'permanent'] as const;
export const CARD_TRAITS = Object.keys(en.traits);

export const isRulesSection = (id: string | undefined): id is RulesSection => RULES_SECTIONS.some((s) => s.id === id);
export const rulesSection = (id: RulesSection): RulesSectionDef => RULES_SECTIONS.find((s) => s.id === id)!;
export const sectionTitle = (id: RulesSection) => t(`rules.${id}.title`);
export const paragraphs = (s: RulesSectionDef): string[] => Array.from({ length: s.paragraphs }, (_, i) => t(`rules.${s.id}.p${i + 1}`));

/** All the text of a section in the active language (the card glossary included), for search. */
export function sectionText(s: RulesSectionDef): string {
  const parts = [sectionTitle(s.id), ...paragraphs(s)];
  if (s.id === 'cards') {
    for (const k of CARD_TYPES) parts.push(label('type', k), t(`rules.cards.type.${k}`));
    for (const k of CARD_RANGES) parts.push(label('range', k), t(`rules.cards.range.${k}`));
    for (const k of CARD_DURATIONS) parts.push(label('duration', k), t(`rules.cards.duration.${k}`));
    parts.push(...CARD_TRAITS.map(traitName), t('rules.cards.traitsNote'));
  }
  return parts.join('\n');
}

const fold = (x: string) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Sections matching every word of `query` (case- and accent-insensitive); all of them for an empty query. */
export function searchRules(query: string): RulesSectionDef[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return RULES_SECTIONS;
  return RULES_SECTIONS.filter((s) => {
    const text = fold(sectionText(s));
    return words.every((w) => text.includes(w));
  });
}

/** The section that explains a turn phase (for the game screen's "?" link). */
export function sectionForPhase(phase: string): RulesSection {
  return phase === 'over' ? 'treasures' : 'turn';
}

/** Route: /rules/<section> (unknown or missing sections open the overview). */
export function parseRulesPath(path: string): RulesSection {
  const id = path.split('/')[2];
  return isRulesSection(id) ? id : 'overview';
}

/** Go to an in-app path (the app listens for popstate to switch screens). */
export function navigate(path: string): void {
  history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
