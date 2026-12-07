// Per-match card ids (specs/012-card-creator phase 3): a pack embedded in a match gets ids made from the match's id,
// so two matches (or a match and a player's own drafts) never share an id in the engine's card table, and the
// cards can be released when the match ends. Deterministic: the same match always gets the same ids (restore, replay).
import { CARD_DEFS } from '../data.js';
import { IMPLS } from '../registry.js';
import type { CustomPack } from './schema.js';

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/** 10 id characters from a string (two 32-bit FNV-1a hashes). */
function hash10(s: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 16777619) >>> 0;
    b = Math.imul(b ^ s.charCodeAt(s.length - 1 - i), 2246822519) >>> 0;
  }
  let out = '';
  for (let i = 0; i < 5; i++) out += ALPHABET[(a >>> (i * 5)) & 31] + ALPHABET[(b >>> (i * 5)) & 31];
  return out;
}

/** The pack with every card id scoped to `scope` (a match id). */
export function scopePack(pack: CustomPack, scope: string): CustomPack {
  const ids = new Map(pack.cards.map((c) => [c.id, `u-${hash10(`${scope}:${c.id}`)}`]));
  if (new Set(ids.values()).size !== ids.size) throw new Error('scopePack: id collision');
  return { ...pack, cards: pack.cards.map((c) => ({ ...c, id: ids.get(c.id)! })) };
}

/** Forget installed custom cards (a match has ended). Base cards are never touched. */
export function releaseCustomCards(ids: string[]): void {
  for (const id of ids) {
    if (!CARD_DEFS[id]?.custom) continue;
    delete CARD_DEFS[id];
    delete IMPLS[id];
  }
}
