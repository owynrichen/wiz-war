// The Classic Grimoire's code (specs/019-classic-grimoire): one school. Node loads it eagerly (index.ts); the client
// loads the school on demand (schools/grimoire.ts, packages/client/src/expansions.ts).
import './schools/grimoire.js';

export const GRIMOIRE_LOADED = true;
