// Malefic Curses' code (specs/013-malefic-curses): hex effects, the cards of Hexcraft, Chaos and Necromancy, and their
// hooks. Node loads it eagerly (index.ts); the client loads each school on demand (schools/*.ts,
// packages/client/src/expansions.ts).
import './schools/hexcraft.js';
import './schools/chaos.js';
import './schools/necromancy.js';

export const MALEFIC_LOADED = true;
