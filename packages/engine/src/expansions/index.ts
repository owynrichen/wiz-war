// The expansion schools' code (Malefic Curses: specs/013-malefic-curses): hex effects, the cards of Hexcraft, Chaos and
// Necromancy, and their hooks. Importing it registers everything and marks the schools ready. The engine core works
// without it; the client imports it on demand (wiz-war-pjh.5), Node eagerly (index.ts).
import './hexDefs.js';
import '../cards/hexcraft.js';
import '../cards/chaos.js';
import '../cards/necromancy.js';

export const EXPANSIONS_LOADED = true;
