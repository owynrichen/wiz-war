// Bestial Forces' code (specs/014-bestial-forces): creatures, the creature rules for base and Malefic Curses cards,
// and the Mythology, Totem and Draconic cards. The client loads it on demand for Bestial Forces matches, Node eagerly.
import '../creatures.js';
import '../creatureCards.js';
import '../cards/mythology.js';
import '../cards/totem.js';
import '../cards/draconic.js';

/** English messages that come with this code (the client adds them to its catalogue) */
export { CREATURE_MESSAGES as EXPANSION_MESSAGES } from '../creatures.js';
