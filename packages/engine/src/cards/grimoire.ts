// Classic Grimoire (specs/019-classic-grimoire, wiz-war-420k): our own 16 cards in the 9th edition's spirit, one
// school. Each card bead (420k.8, .9, .10, .14) registers its cards here; the school is marked ready, and so joins
// decks and the lobby, only once every card in data/cards/expansions/grimoire.json is implemented.
import grimoire from '../../../../data/cards/expansions/grimoire.json';
import grimoireMessages from '../../../../data/locales/engine/en.grimoire.json';
import { readyExpansionSchool } from '../data.js';
import { ENGINE_MESSAGES } from '../msg.js';
import { hasImpl } from '../registry.js';

export const GRIMOIRE_MESSAGES: Record<string, string> = Object.fromEntries(Object.entries(grimoireMessages as Record<string, string>).filter(([k]) => !k.startsWith('_')));
Object.assign(ENGINE_MESSAGES, GRIMOIRE_MESSAGES);

// the card beads register their rules above this line
/** The Grimoire cards still without rules code (empty once the school is built). */
export const GRIMOIRE_MISSING = (grimoire as { id: string; name: string }[]).filter((c) => !hasImpl(c.name)).map((c) => c.id);
if (!GRIMOIRE_MISSING.length) readyExpansionSchool('Grimoire', grimoire);
