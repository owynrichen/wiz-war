// Bestial Forces' code (specs/014-bestial-forces): the creature system and the Mythology, Totem and Draconic cards.
// Node loads it eagerly (index.ts); the client loads each school on demand (schools/*.ts,
// packages/client/src/expansions.ts).
import './schools/mythology.js';
import './schools/totem.js';
import './schools/draconic.js';

export { EXPANSION_MESSAGES } from './bestialCore.js';
