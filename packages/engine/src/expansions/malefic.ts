// Malefic Curses' code (specs/013-malefic-curses): hex effects, the cards of Hexcraft, Chaos and Necromancy, and their
// hooks. The client loads it on demand for Malefic Curses matches (wiz-war-pjh.5), Node eagerly (index.ts).
import './hexDefs.js';
import '../cards/hexcraft.js';
import '../cards/chaos.js';
import '../cards/necromancy.js';

export const MALEFIC_LOADED = true;
