import alchemy from '../../../data/cards/schools/alchemy.json';
import cantrip from '../../../data/cards/schools/cantrip.json';
import conjuring from '../../../data/cards/schools/conjuring.json';
import elemental from '../../../data/cards/schools/elemental.json';
import mentalism from '../../../data/cards/schools/mentalism.json';
import mutation from '../../../data/cards/schools/mutation.json';
import thaumaturgy from '../../../data/cards/schools/thaumaturgy.json';
import sectorsJson from '../../../data/boards/sectors.json';
import type { CardData } from './types.js';
import type { SectorData } from './board.js';

export const BASE_SCHOOLS = [
  'White Cantrip',
  'Alchemy',
  'Conjuring',
  'Elemental',
  'Mentalism',
  'Mutation',
  'Thaumaturgy',
] as const;

/** Schools a match may choose from besides White Cantrip (always included). */
export const SELECTABLE_SCHOOLS = BASE_SCHOOLS.filter((s) => s !== 'White Cantrip');

export const ALL_CARDS: CardData[] = [
  ...cantrip,
  ...alchemy,
  ...conjuring,
  ...elemental,
  ...mentalism,
  ...mutation,
  ...thaumaturgy,
] as CardData[];

export const CARD_DEFS: Record<string, CardData> = Object.fromEntries(ALL_CARDS.map((c) => [c.id, c]));

export const SECTORS: SectorData[] = (sectorsJson as unknown as { sectors: SectorData[] }).sectors;

export const COLORS = ['red', 'blue', 'green', 'yellow', 'purple'] as const;
