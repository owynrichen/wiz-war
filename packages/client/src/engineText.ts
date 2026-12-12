// The cards' English text and the engine's messages (wiz-war-pjh.5): not on the first screen, loaded with the game,
// Library, rules, Workshop and tutorial, and fetched while the menu is idle (i18n.ts ensureEngineText).
import { ALL_CARDS, EXPANSION_CARDS } from '@wizwar/engine/src/data.js';
import { ENGINE_MESSAGES } from '@wizwar/engine/src/msg.js';
import { installEngineText } from './i18n';

installEngineText(ALL_CARDS, EXPANSION_CARDS, ENGINE_MESSAGES);
