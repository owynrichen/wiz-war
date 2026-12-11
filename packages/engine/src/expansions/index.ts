// The expansion schools' code (Malefic Curses: specs/013-malefic-curses): hex effects, the cards of Hexcraft, Chaos and
// Necromancy, and their hooks. Importing it registers everything and marks the schools ready. The engine core works
// without it; the client imports it on demand (wiz-war-pjh.5), Node eagerly (index.ts).
import './hexDefs.js';
import '../cards/hexcraft.js';
import '../cards/chaos.js';
import '../cards/necromancy.js';
import '../creatures.js';
import '../creatureCards.js';
import '../cards/mythology.js';

export const EXPANSIONS_LOADED = true;
/** English messages that come with the expansion code (the client adds them to its catalogue) */
export { CREATURE_MESSAGES as EXPANSION_MESSAGES } from '../creatures.js';
