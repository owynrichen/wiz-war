// The 2D board version of a Library effect (wiz-war-txh.3-6): a small board with a caster and a target three
// squares apart, and the log event that makes the 2D board play the effect over it.
import { ALL_CARDS, newGame, viewFor, type GameEvent, type GameView, type Target } from '@wizwar/engine';
import { cardSlug, ITEM_EFFECTS, ON_EDGE, SPELL_EFFECTS, spellForLibrary, type SpellEffect } from './spellFxData';
import { PROJECTILES } from './fxArt';

export const CASTER = { x: 2, y: 2 };
export const TARGET = { x: 5, y: 2 };
/** The slice of the board shown, in squares. */
export const CROP = { x: 0.5, y: 0, w: 6, h: 5 };

// Classic Grimoire's cards are only in ALL_CARDS once its school is loaded
const defFor = (slug: string) => ALL_CARDS.find((c) => cardSlug(c.id) === slug)?.id ?? (GRIMOIRE_SLUGS.has(slug) ? `grimoire-${slug}` : undefined);
const GRIMOIRE_SLUGS = new Set(['wall-of-water', 'wall-of-shadow', 'remove-lock', 'drag', 'reflection', 'ugly', 'power-run', 'teleport-foe']);

const COUNTERS: SpellEffect[] = ['shield', 'full-shield', 'ward', 'negate', 'anti-anti', 'absorb', 'backlash', 'mirror-flash', 'fools-gold', 'featherweight', 'pain-link'];
const ON_SQUARE: SpellEffect[] = ['dust-cloud', 'glue', 'vines', 'thorns', 'stone-block', 'trap-set'];

/** The board the sample plays on, with no log yet. */
export function sampleView(withDrake = false): GameView {
  const s = newGame({
    seed: 1,
    side: 'A',
    players: [
      { id: 'p0', name: 'A' },
      { id: 'p1', name: 'B' },
    ],
  });
  s.players[0].pos = { ...CASTER };
  s.players[1].pos = { ...TARGET };
  const v = viewFor(s, 'p0');
  // a Grimoire match, so the seam portal markers show
  const drake = { id: 'drake-sample', kind: 'drake', controller: 'p0', summoner: 'p0', pos: { ...CASTER }, life: 8, stun: 0, effectId: 'x' };
  return { ...v, ...(withDrake ? { creatures: [drake] } : {}), schools: [...(v.schools ?? []), 'Grimoire'], log: [] };
}

/** The event that plays a Library effect on the 2D board, or null if it has no 2D version. */
export function sampleEvent(effect: string, seq: number): GameEvent | null {
  const base = { seq, turn: 1, playerId: 'p0', text: '' };
  const foe: Target = { kind: 'wizard', playerId: 'p1' };
  if (PROJECTILES.includes(effect as never) || effect === 'fireball') {
    const defId = defFor(effect);
    return defId ? { ...base, type: 'cast', data: { defId, target: foe } } : null;
  }
  if (effect === 'drake-breath') return { ...base, type: 'creatureAttack', data: { creatureId: 'drake-sample', attack: 0, target: foe } };
  const spell = spellForLibrary(effect);
  if (!spell) return null;
  if (spell === 'boost') return { ...base, type: 'boost' };
  if (spell === 'cast') return { ...base, type: 'cast', data: { defId: defFor('strength'), target: { kind: 'self' } } };
  // the sector turning (as the 'rotate' event the engine logs when it resolves)
  if (spell === 'rotate-sector') return { ...base, type: 'rotate', data: { sector: 0, rot: 1 } };
  // the Grimoire effects that play when the card resolves
  if (spell === 'sector-slide') return { ...base, type: 'swapSectors', data: { a: 0, b: 1 } };
  if (spell === 'lair-swirl') return { ...base, type: 'tradeLairs', data: { with: 'p1' } };
  if (spell === 'seam-close') return { ...base, type: 'global', data: { seam: 'we' } };
  if (spell === 'seam-open') return { ...base, type: 'global', msg: { key: 'grimoire.renew.log' } };
  if (spell === 'mark') return { ...base, type: 'cast', data: { defId: defFor('adrenaline'), target: foe } };
  const defId = defFor(SPELL_EFFECTS.find((e) => e.id === spell)!.cards[0]);
  if (!defId) return null;
  if (ITEM_EFFECTS.includes(spell))
    return {
      ...base,
      type: 'use',
      data: { defId, target: spell === 'tacks' ? { kind: 'square', pos: { x: TARGET.x - 1, y: TARGET.y } } : spell === 'gem-pulse' || spell === 'null-powder' ? { kind: 'none' } : foe },
    };
  if (spell === 'solvent') return { ...base, type: 'use', data: { defId, target: { kind: 'edge', key: `v:${TARGET.x - 1},${TARGET.y}` } } };
  if (COUNTERS.includes(spell)) return { ...base, type: 'counter', data: { defId, target: { kind: 'spell', frameId: 'sample' }, against: 'p1' } };
  const target: Target = ON_EDGE.includes(spell)
    ? { kind: 'edge', key: `v:${TARGET.x - 1},${TARGET.y}` }
    : ON_SQUARE.includes(spell)
      ? { kind: 'square', pos: { x: TARGET.x - 1, y: TARGET.y + 1 } }
      : ['share-life', 'ka-bong', 'powerthrust', 'brain-burn', 'yoink', 'thought-steal', 'swap', 'heave-ho', 'drop-object', 'stone-dead', 'spectral-chain', 'foe-tint'].includes(spell)
        ? foe
        : { kind: 'none' };
  return { ...base, type: 'cast', data: { defId, target } };
}
