// Card definition schema (specs/004-card-system, FR-002): what every card in data/cards/schools/*.json must have,
// so new cards (and expansions) can be added as data and drawn by the card component without image work.
import type { CardData } from './types.js';

export const CARD_TYPES = ['attack', 'counter', 'neutral', 'item', 'energy'] as const;
export const RANGES = ['caster', 'adjacent', 'los', 'anywhere'] as const;
export const DURATIONS = ['instant', 'temporary', 'permanent'] as const;
export const TRAITS = ['Creation', 'Curse', 'Fire', 'Global', 'Lightning', 'Magic Stone', 'Mundane', 'Thrown Weapon', 'Transformation', 'Trinket', 'Water', 'Weapon'] as const;
/** Traits only expansion cards (and player-made items) carry: Relic (Bestial Forces' one-relic rule). */
export const EXTRA_TRAITS = ['Relic'] as const;
export const SCHOOLS = ['White Cantrip', 'Black Cantrip', 'Alchemy', 'Conjuring', 'Elemental', 'Mentalism', 'Mutation', 'Thaumaturgy'] as const;
/** Inline icons rules text may use, written [LOS] in the source text (see locales: {icon:los}). */
export const INLINE_ICONS = ['LOS'] as const;

/** Problems with one card definition (empty when valid). */
export function validateCard(c: Partial<CardData> & Record<string, unknown>): string[] {
  const out: string[] = [];
  const need = (ok: boolean, msg: string) => ok || out.push(`${c.id ?? '?'}: ${msg}`);
  const isIn = <T extends readonly unknown[]>(list: T, v: unknown) => (list as readonly unknown[]).includes(v);
  need(typeof c.id === 'string' && /^[a-z]+(-[a-z0-9]+)+$/.test(c.id), 'id must be "<school>-<slug>"');
  need(typeof c.name === 'string' && c.name.trim().length > 0, 'name is required');
  need(isIn(SCHOOLS, c.school), `school must be one of ${SCHOOLS.join(', ')}`);
  need(isIn(CARD_TYPES, c.type), `type must be one of ${CARD_TYPES.join(', ')}`);
  need(Array.isArray(c.types) && c.types.length > 0 && c.types.every((t) => isIn(CARD_TYPES, t)) && c.types.includes(c.type as never), 'types must list the card type icons, including its type');
  const energy = c.type === 'energy';
  need(energy ? c.range === null : isIn(RANGES, c.range), energy ? 'energy cards have no range' : `range must be one of ${RANGES.join(', ')}`);
  need(
    Array.isArray(c.ranges) && c.ranges.every((r) => isIn(RANGES, r)) && (energy ? c.ranges.length === 0 : c.ranges.includes(c.range as never)),
    'ranges must list the range icons, including its range',
  );
  need(energy ? c.duration === null : isIn(DURATIONS, c.duration), energy ? 'energy cards have no duration' : `duration must be one of ${DURATIONS.join(', ')}`);
  need(Array.isArray(c.traits) && c.traits.every((t) => isIn(TRAITS, t)), `traits must be from ${TRAITS.join(', ')}`);
  need(c.energyValue === null || (Number.isInteger(c.energyValue) && (c.energyValue as number) > 0), 'energyValue is a positive whole number or null');
  need(!energy || c.energyValue !== null, 'energy cards need an energyValue');
  need(typeof c.text === 'string' && (energy || c.text.trim().length > 0), 'text (rules text) is required');
  for (const m of (c.text ?? '').matchAll(/\[([A-Z]+)\]/g)) need(isIn(INLINE_ICONS, m[1]), `unknown inline icon [${m[1]}] in text`);
  need(Number.isInteger(c.copies) && (c.copies as number) > 0, 'copies is a positive whole number');
  need(typeof c.illustration === 'string' && c.illustration.length > 0, 'illustration (painting key) is required');
  return out;
}
