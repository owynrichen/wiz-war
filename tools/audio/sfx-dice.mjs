// The big die's roll sound, from recordings (wiz-war-bw5m): dice shaken in a hand or cup, then thrown, hitting and
// tumbling on a wooden table. Owyn turned down the Stable Audio one (PR #161). Every source is a CC0 recording on
// Freesound; `node tools/audio-process.mjs fetch-freesound` downloads each one's high-quality preview (the originals
// need a login) into audio/raw/freesound/<id>.mp3 on the share. `PICK` (sfx-dice-pick.json) chooses the candidate that
// goes into the sfx-dice sheet; `node tools/audio-process.mjs dice-review` writes review/audio/dice/index.html with all
// of them. Each candidate is about 1 s of shake and then the throw onto the table (`hit`: seconds to the first hit).
import { readFileSync } from 'node:fs';

export const CC0 = { name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' };

/** Freesound recordings by id: title, author, and the high-quality preview's path on cdn.freesound.org */
export const FREESOUND = {
  707911: { title: 'Shaking and Throwing Plastic Dice on a Wooden Table SFX', author: 'AnikadeBeer_231312', preview: '707/707911_14714075-hq.mp3', licence: CC0 },
  618973: { title: 'Dice shaking rollin on the table.mp3', author: 'mrrap4food', preview: '618/618973_781461-hq.mp3', licence: CC0 },
  854521: {
    title: 'Games, misc, dice, plastic-dice, twenty-sided, shake-in-wooden-cup, roll-on-wooden-board, dice-x3',
    author: 'Oldome',
    preview: '854/854521_12380230-hq.mp3',
    licence: CC0,
  },
  629983: { title: 'Dice Shaking in Hand', author: 'Flem0527', preview: '629/629983_12715066-hq.mp3', licence: CC0 },
  629982: { title: 'Dice Rolling on Table', author: 'Flem0527', preview: '629/629982_12715066-hq.mp3', licence: CC0 },
  185984: { title: 'Dice (6) in cup in hand.wav', author: '2BACH', preview: '185/185984_878622-hq.mp3', licence: CC0 },
  662320: { title: 'Rolling Dice_ wooden surface.wav', author: 'ARodLRU2018', preview: '662/662320_14526387-hq.mp3', licence: CC0 },
};
export const freesoundUrl = (id) => `https://freesound.org/s/${id}/`;
/** one source's credit: title, author, link and licence */
export const credit = (id) => `"${FREESOUND[id].title}" by ${FREESOUND[id].author} (${freesoundUrl(id)}, ${FREESOUND[id].licence.name} ${FREESOUND[id].licence.url})`;

const fs = (id, o = {}) => ({ fs: id, ...o });
const one = (layers, hit, note) => ({ layers, lufs: -14, rev: 0.06, fadeIn: 0.06, fadeOut: 0.15, tail: -50, hit, note });
/** the candidates: layers of Freesound sources (trim: [start, duration] in seconds; delay in seconds) */
export const DICE = {
  // Owyn's pick (2026-12-12): its first table hit is 0.94 s in, where the big die lands (TUMBLE_MAX_MS in DiceRoll.tsx)
  anikadebeer: one([fs(707911, { trim: [0.9, 2.1] })], 0.94, 'plastic dice shaken in the hand and thrown onto a wooden table, one take'),
  mrrap4food: one([fs(618973, { trim: [0.9, 1.9] })], 1.1, 'dice shaken and rolled on a table, one take'),
  oldome: one([fs(854521, { trim: [0.8, 1.6] })], 1.0, 'three dice shaken in a wooden cup and rolled on a wooden board, one take'),
  flem: one([fs(629983), fs(629982, { delay: 0.95 })], 1.0, "shaken in the hand, then rolled on a table (the same recordist's pair, joined)"),
  'cup-table': one([fs(185984, { trim: [0, 0.85] }), fs(662320, { delay: 0.8 })], 0.7, 'six dice in a cup held in the hand, then dice rolled on a wooden surface (two recordists, joined)'),
};
export const sourcesOf = (r) => [...new Set(r.layers.filter((l) => l.fs).map((l) => l.fs))];

export const PICK = JSON.parse(readFileSync(new URL('./sfx-dice-pick.json', import.meta.url), 'utf8')).pick;
