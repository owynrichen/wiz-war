// Every expansion's code (Node: server, AI, tools, tests load it eagerly). The client loads each expansion's module on
// demand instead (malefic.ts, bestial.ts; packages/client/src/expansions.ts).
import './malefic.js';
import './bestial.js';
import './grimoire.js';

export const EXPANSIONS_LOADED = true;
export { EXPANSION_MESSAGES } from './bestial.js';
