// The game's art lookups (wiz-war-czh.29): the first screen bundles only the menu's art (ui, and audio but the voice
// lines) from the art manifest; this module adds every other entry (cards, illustrations, boards, tokens, models, fx,
// voice lines) from its own lazy
// chunk (art-index), so the board, game and 3D chunks import artFor and the rest from here, never from the engine.
import game from '../../../data/art/manifest.json?game';
import { addArt, type ArtEntry } from '@wizwar/engine';

addArt(game.entries as ArtEntry[]);

export { ART_MANIFEST, artFor, artUrl, sourceArt } from '@wizwar/engine';
