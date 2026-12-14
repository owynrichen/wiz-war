// Rules reference (specs/006-rules-reference): sections, their text (data/locales/en.rules.json) and links to
// other sections and Library entries; search over the text in the active language.
import type { LibSection } from './libraryData';
import { label, t, traitName } from './i18n';
import './rulesText';
import { TRAITS } from '@wizwar/engine/src/cardSchema.js';

export type RulesSection =
  'overview' | 'turn' | 'movement' | 'walls' | 'attacks' | 'spells' | 'energy' | 'durations' | 'treasures' | 'optional' | 'cards' | 'board3d' | 'maleficCurses' | 'bestialForces' | 'classicGrimoire';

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
  { id: 'optional', paragraphs: 11, see: ['treasures', 'durations'], library: [] },
  { id: 'cards', paragraphs: 1, see: ['spells', 'energy'], library: [{ section: 'cards', id: 'elemental-fireball' }] },
  { id: 'board3d', paragraphs: 3, see: ['attacks', 'durations'], library: [] },
  {
    id: 'maleficCurses',
    paragraphs: 16,
    see: ['energy', 'spells', 'movement', 'optional'],
    library: [
      { section: 'cards', id: 'hexcraft-hex-of-pain' },
      { section: 'cards', id: 'chaos-random-energy-2' },
      { section: 'cards', id: 'necromancy-boneyard' },
      { section: 'malefic-curses', id: 'school-hexcraft' },
    ],
  },
  {
    id: 'bestialForces',
    paragraphs: 15,
    see: ['attacks', 'movement', 'durations', 'maleficCurses'],
    library: [
      { section: 'bestial-forces', id: 'creature-grendel' },
      { section: 'bestial-forces', id: 'spirit-of-the-bear' },
      { section: 'bestial-forces', id: 'mythology-eye-of-horus' },
      { section: 'bestial-forces', id: 'school-mythology' },
    ],
  },
  {
    id: 'classicGrimoire',
    paragraphs: 6,
    see: ['walls', 'attacks', 'optional'],
    library: [
      { section: 'classic-grimoire', id: 'school-grimoire' },
      { section: 'cards', id: 'grimoire-abolish-portals' },
      { section: 'cards', id: 'grimoire-drag' },
    ],
  },
];

/** Board snippets drawn from a real game: 2D tokens in context (RulesFigures.tsx). */
export type BoardSnippet = 'movement' | 'los' | 'walls' | 'portals' | 'home' | 'hexes' | 'teleport' | 'creatures' | 'spirits';

/**
 * The illustrations beside a section's text (wiz-war-3e3.4.3): example cards (drawn, zoomable, linking to the
 * Library; caption rules.fig.card.<id>) and board snippets (caption rules.fig.board.<id>, alt
 * rules.fig.board.<id>.alt).
 */
export const RULES_FIGURES: Partial<Record<RulesSection, { cards: string[]; boards: BoardSnippet[] }>> = {
  movement: { cards: ['alchemy-speedstone', 'mutation-golem-form'], boards: ['movement'] },
  walls: { cards: ['cantrip-destroy-wall', 'thaumaturgy-seal-door'], boards: ['walls', 'portals'] },
  attacks: { cards: ['elemental-fireball', 'thaumaturgy-wizardblade'], boards: ['los'] },
  spells: { cards: ['cantrip-full-shield', 'mentalism-absorb-spell'], boards: [] },
  energy: { cards: ['alchemy-energy-4', 'cantrip-pick-lock'], boards: [] },
  durations: { cards: ['conjuring-glue', 'elemental-stone-block', 'cantrip-dispel'], boards: [] },
  treasures: { cards: ['conjuring-ward', 'cantrip-drop-object'], boards: [] },
  maleficCurses: {
    cards: ['hexcraft-hex-of-pain', 'hexcraft-flash-energy-6', 'chaos-random-energy-2', 'chaos-prismatic-mist', 'necromancy-boneyard', 'necromancy-skull-servant'],
    boards: ['hexes', 'teleport'],
  },
  bestialForces: {
    cards: ['mythology-summon-grendel', 'draconic-flame-breath', 'mythology-eye-of-horus', 'totem-spirit-of-the-bear', 'totem-spiritual-infusion', 'draconic-summon-drake'],
    boards: ['creatures', 'spirits'],
  },
};

/** "Reading a card": the annotated example, and where each numbered callout sits (card units, 670 x 1052, beside each part
 * rather than over it; the explanation is rules.cards.callout.<id>, its icon one of the painted card icons). */
export const EXAMPLE_CARD = 'elemental-waterbolt';
export const CALLOUTS: { id: string; x: number; y: number; icon?: string }[] = [
  { id: 'school', x: 136, y: 52, icon: 'school-elemental' },
  { id: 'name', x: 330, y: 40 },
  { id: 'range', x: 640, y: 52, icon: 'range-los' },
  { id: 'art', x: 62, y: 198 },
  { id: 'traits', x: 120, y: 560, icon: 'trait-water' },
  { id: 'text', x: 37, y: 760 },
  { id: 'type', x: 140, y: 935, icon: 'type-attack' },
  { id: 'energy', x: 390, y: 935, icon: 'energy-badge' },
  { id: 'duration', x: 640, y: 935, icon: 'duration-instant' },
];

export const CARD_TYPES = ['attack', 'counter', 'neutral', 'item', 'energy'] as const;
export const CARD_RANGES = ['caster', 'adjacent', 'los', 'anywhere'] as const;
export const CARD_DURATIONS = ['instant', 'temporary', 'permanent'] as const;
export const CARD_TRAITS: string[] = [...TRAITS];

/** The painted icon (assets/cards/icons/<id>.webp) beside each glossary entry. */
export const glossaryIcon = (kind: 'type' | 'range' | 'duration', key: string) => `${kind}-${key}`;
export const traitIcon = (trait: string) => `trait-${trait.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

/** More searchable text for a section, from figures that load with the rules screen (rulesFiguresData.ts). */
export const FIGURE_TEXT: Partial<Record<RulesSection, () => string[]>> = {};

/** Every painted icon the rules show. */
export function rulesIcons(): string[] {
  return [
    ...CARD_TYPES.map((k) => glossaryIcon('type', k)),
    ...CARD_RANGES.map((k) => glossaryIcon('range', k)),
    ...CARD_DURATIONS.map((k) => glossaryIcon('duration', k)),
    ...CARD_TRAITS.map(traitIcon),
    ...CALLOUTS.flatMap((c) => (c.icon ? [c.icon] : [])),
  ];
}

export const isRulesSection = (id: string | undefined): id is RulesSection => RULES_SECTIONS.some((s) => s.id === id);
export const rulesSection = (id: RulesSection): RulesSectionDef => RULES_SECTIONS.find((s) => s.id === id)!;
export const sectionTitle = (id: RulesSection) => t(`rules.${id}.title`);
export const paragraphs = (s: RulesSectionDef): string[] => Array.from({ length: s.paragraphs }, (_, i) => t(`rules.${s.id}.p${i + 1}`));

/** All the text of a section in the active language (the card glossary included), for search. */
export function sectionText(s: RulesSectionDef): string {
  const parts = [sectionTitle(s.id), ...paragraphs(s)];
  const figs = RULES_FIGURES[s.id];
  if (figs) parts.push(...figs.cards.map((c) => t(`rules.fig.card.${c}`)), ...figs.boards.map((b) => t(`rules.fig.board.${b}`)));
  parts.push(...(FIGURE_TEXT[s.id]?.() ?? []));
  if (s.id === 'cards') {
    for (const k of CARD_TYPES) parts.push(label('type', k), t(`rules.cards.type.${k}`));
    for (const k of CARD_RANGES) parts.push(label('range', k), t(`rules.cards.range.${k}`));
    for (const k of CARD_DURATIONS) parts.push(label('duration', k), t(`rules.cards.duration.${k}`));
    parts.push(...CARD_TRAITS.map(traitName), t('rules.cards.traitsNote'), t('rules.cards.energyBadge'));
    parts.push(...CALLOUTS.map((c) => t(`rules.cards.callout.${c.id}`)));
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
