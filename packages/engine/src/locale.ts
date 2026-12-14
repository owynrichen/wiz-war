// Display text by language (specs/004-card-system, FR-004). Card names, rules text and traits, and the labels a
// card shows, keyed by card id and label kind; rules text marks inline icons as {icon:<name>}. English is built
// from the card data (the source text), into data/locales/en.json; other languages are translations of it.
import { TRAITS, EXTRA_TRAITS, CARD_TYPES, DURATIONS, RANGES } from './cardSchema.js';
import type { CardData } from './types.js';

export interface Locale {
  /** BCP 47 tag, e.g. "en", "fr", "ar" */
  locale: string;
  /** the language's own name, for a language picker */
  name: string;
  direction: 'ltr' | 'rtl';
  labels: {
    type: Record<string, string>;
    range: Record<string, string>;
    duration: Record<string, string>;
    /** "Energy" on energy cards and the energy badge */
    energy: string;
  };
  traits: Record<string, string>;
  /** by card id: its name and rules text; missing entries fall back to English */
  cards: Record<string, { name: string; text: string }>;
}

const RANGE_NAMES: Record<(typeof RANGES)[number], string> = { caster: 'Caster', adjacent: 'Adjacent', los: 'Line of sight', anywhere: 'Anywhere' };
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Source text to locale text: inline icons written [LOS] become {icon:los}. */
export function toLocaleText(text: string): string {
  return text.replace(/\[([A-Z]+)\]/g, (_, name: string) => `{icon:${name.toLowerCase()}}`);
}

/** The English locale, from the card data. */
export function englishLocale(cards: CardData[]): Locale {
  return {
    locale: 'en',
    name: 'English',
    direction: 'ltr',
    labels: {
      type: { ...Object.fromEntries(CARD_TYPES.map((t) => [t, title(t)])), creatureAttack: 'Creature Attack' },
      range: { ...Object.fromEntries(RANGES.map((r) => [r, RANGE_NAMES[r]])), sector: 'Same sector' },
      duration: Object.fromEntries(DURATIONS.map((d) => [d, title(d)])),
      energy: 'Energy',
    },
    traits: Object.fromEntries([...TRAITS, ...EXTRA_TRAITS].map((t) => [t, t])),
    cards: Object.fromEntries(cards.map((c) => [c.id, { name: c.name, text: toLocaleText(c.text) }])),
  };
}
