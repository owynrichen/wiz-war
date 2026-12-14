// Which spell effect each cast, counter and boost plays (specs/003-special-effects; wiz-war-txh.3, .4, .5, .6),
// and where, as anchors the 3D board (SpellFx.tsx) and the 2D board (Fx2D.tsx) each place their own way.
// Kept free of three.js so the Library's data and the 2D board can use it.
import type { GameEvent, GameView, Pos, Target } from '@wizwar/engine';
import { CARD_DEFS } from '@wizwar/engine';
import { hasProjectileArt } from './fxArt';
import { fxColor, fxNone, playsAs } from './cardFx';

export type SpellEffect =
  // txh.6 casting and countering
  | 'cast'
  | 'mark'
  | 'shield'
  | 'full-shield'
  | 'ward'
  | 'negate'
  | 'anti-anti'
  | 'absorb'
  | 'backlash'
  | 'dispel'
  | 'shatter'
  | 'fools-gold'
  | 'featherweight'
  | 'boost'
  | 'add'
  | 'meditate'
  // txh.3 area spells
  | 'psychic-storm'
  | 'globe-of-pain'
  | 'gravity'
  | 'rotate-sector'
  | 'stone-spikes'
  | 'disease'
  | 'slow-death'
  | 'pain-link'
  | 'share-life'
  // txh.5 clouds, weather and auras
  | 'dust-cloud'
  | 'fog'
  | 'flood'
  | 'mist-body'
  | 'windrider'
  | 'invisible'
  | 'astral'
  | 'mad-dash'
  | 'fire-cloak'
  // txh.4 walls and board objects
  | 'wall-of-fire'
  | 'wall-rise'
  | 'wall-smash'
  | 'create-door'
  | 'seal-door'
  | 'pick-lock'
  | 'pass-wall'
  | 'stone-block'
  | 'vines'
  | 'thorns'
  | 'glue'
  | 'trap-set'
  | 'solvent'
  // wiz-war-txh.9 pass 3: attacks, tricks and items with their own effect
  | 'ka-bong'
  | 'powerthrust'
  | 'brain-burn'
  | 'yoink'
  | 'thought-steal'
  | 'swap'
  | 'heave-ho'
  | 'drop-object'
  | 'stone-dead'
  | 'homunculus'
  | 'around-the-corner'
  | 'rock-throw'
  | 'boomstone'
  | 'tacks'
  | 'wizardblade'
  | 'bloodshard'
  | 'gem-pulse'
  | 'null-powder';

/** Spell effects in the Library (by card name without school), in display order. */
export const SPELL_EFFECTS: { id: SpellEffect; cards: string[] }[] = [
  { id: 'cast', cards: [] },
  { id: 'mark', cards: [] },
  { id: 'shield', cards: ['shield'] },
  { id: 'full-shield', cards: ['full-shield'] },
  { id: 'ward', cards: ['ward'] },
  { id: 'negate', cards: ['negate-neutral'] },
  { id: 'anti-anti', cards: ['anti-anti'] },
  { id: 'absorb', cards: ['absorb-spell'] },
  { id: 'backlash', cards: ['backlash', 'reflection'] },
  { id: 'dispel', cards: ['dispel'] },
  { id: 'shatter', cards: ['shatter'] },
  { id: 'fools-gold', cards: ['fools-gold'] },
  { id: 'featherweight', cards: ['featherweight', 'shrink'] },
  { id: 'boost', cards: [] },
  { id: 'add', cards: ['add'] },
  { id: 'meditate', cards: ['meditate'] },
  { id: 'psychic-storm', cards: ['psychic-storm'] },
  { id: 'globe-of-pain', cards: ['globe-of-pain'] },
  { id: 'gravity', cards: ['gravity'] },
  { id: 'rotate-sector', cards: ['rotate-sector'] },
  { id: 'stone-spikes', cards: ['stone-spikes'] },
  { id: 'disease', cards: ['disease'] },
  { id: 'slow-death', cards: ['slow-death'] },
  { id: 'pain-link', cards: ['pain-link'] },
  { id: 'share-life', cards: ['share-life'] },
  { id: 'dust-cloud', cards: ['dust-cloud'] },
  { id: 'fog', cards: ['fog'] },
  { id: 'flood', cards: ['flood', 'wall-of-water'] },
  { id: 'mist-body', cards: ['mist-body'] },
  { id: 'windrider', cards: ['windrider'] },
  { id: 'invisible', cards: ['invisible'] },
  { id: 'astral', cards: ['astral-projection'] },
  { id: 'mad-dash', cards: ['mad-dash', 'power-run'] },
  { id: 'fire-cloak', cards: ['fire-cloak'] },
  { id: 'wall-of-fire', cards: ['wall-of-fire'] },
  { id: 'wall-rise', cards: ['wall-of-earth', 'create-wall', 'wall-of-shadow'] },
  { id: 'wall-smash', cards: ['destroy-wall', 'wallivore'] },
  { id: 'create-door', cards: ['create-door'] },
  { id: 'seal-door', cards: ['seal-door'] },
  { id: 'pick-lock', cards: ['pick-lock', 'master-key', 'remove-lock'] },
  { id: 'pass-wall', cards: ['pass-through-wall'] },
  { id: 'stone-block', cards: ['stone-block'] },
  { id: 'vines', cards: ['rosebush'] },
  { id: 'thorns', cards: ['thornbush'] },
  { id: 'glue', cards: ['glue'] },
  { id: 'trap-set', cards: ['booby-trap'] },
  { id: 'solvent', cards: ['universal-solvent'] },
  { id: 'ka-bong', cards: ['ka-bong'] },
  { id: 'powerthrust', cards: ['powerthrust'] },
  { id: 'brain-burn', cards: ['brain-burn'] },
  { id: 'yoink', cards: ['yoink'] },
  { id: 'thought-steal', cards: ['thought-steal'] },
  { id: 'swap', cards: ['swap'] },
  { id: 'heave-ho', cards: ['heave-ho', 'drag'] },
  { id: 'drop-object', cards: ['drop-object'] },
  { id: 'stone-dead', cards: ['stone-dead'] },
  { id: 'homunculus', cards: ['homunculus'] },
  { id: 'around-the-corner', cards: ['around-the-corner'] },
  // items, played when used (or thrown)
  { id: 'rock-throw', cards: ['large-rock', 'dagger'] },
  { id: 'boomstone', cards: ['boomstone'] },
  { id: 'tacks', cards: ['handful-of-tacks'] },
  { id: 'wizardblade', cards: ['wizardblade'] },
  { id: 'bloodshard', cards: ['bloodshard'] },
  { id: 'gem-pulse', cards: ['lifestone', 'mightstone', 'powerstone', 'speedstone', 'spellstone', 'visionstone', 'brainstone', 'shadowstone'] },
  { id: 'null-powder', cards: ['null-powder'] },
];

/** The effect an item plays when used, if it has its own. */
export const itemEffect = (defId: string | undefined): SpellEffect | undefined => {
  const e = defId ? BY_CARD[cardSlug(defId)] : undefined;
  return e && ITEM_EFFECTS.includes(e) ? e : undefined;
};

/** Items whose use plays their own effect (instead of the plain pulse). */
export const ITEM_EFFECTS: SpellEffect[] = ['rock-throw', 'boomstone', 'tacks', 'wizardblade', 'bloodshard', 'gem-pulse', 'null-powder'];

/** The Library previews these from one wizard to another (the rest play at one spot). */
export const TWO_POINT: SpellEffect[] = [
  'absorb',
  'backlash',
  'pain-link',
  'share-life',
  'ka-bong',
  'powerthrust',
  'brain-burn',
  'yoink',
  'thought-steal',
  'swap',
  'heave-ho',
  'rock-throw',
  'boomstone',
  'tacks',
  'bloodshard',
];
/** These stand on an edge (a wall or door), turned along it. */
export const ON_EDGE: SpellEffect[] = ['wall-of-fire', 'wall-rise', 'wall-smash', 'create-door', 'seal-door', 'pick-lock', 'pass-wall'];

export const SCHOOL_FX: Record<string, string> = {
  Elemental: '#ff8a3d',
  Mentalism: '#c77dff',
  Mutation: '#7cd67c',
  Conjuring: '#4fc3f7',
  Thaumaturgy: '#ffd54f',
  Alchemy: '#4dd0b0',
  Hexcraft: '#e05aa8',
  Chaos: '#9fa8ff',
  Necromancy: '#9cf0d0',
  Mythology: '#7fd4ff',
  Grimoire: '#e8d48a',
  'White Cantrip': '#eceff1',
};
export const ENERGY = '#ffe082';
const schoolFx = (school: string): string | undefined => SCHOOL_FX[school];

/** Each effect's own colour; `null` takes the casting school's colour. */
const COLOR: Partial<Record<SpellEffect, string>> = {
  shield: '#90caf9',
  'full-shield': '#b3e5fc',
  negate: '#e1f5fe',
  'anti-anti': '#e1f5fe',
  absorb: '#c77dff',
  backlash: '#ffd54f',
  dispel: '#d1c4e9',
  'fools-gold': '#ffca28',
  featherweight: '#fafafa',
  boost: ENERGY,
  meditate: '#b39ddb',
  'psychic-storm': '#c77dff',
  'globe-of-pain': '#ff5252',
  gravity: '#5e35b1',
  'rotate-sector': '#ffd54f',
  'stone-spikes': '#8d8173',
  disease: '#9ccc65',
  'slow-death': '#4a3b5c',
  'pain-link': '#b9a6ff',
  'share-life': '#69f0ae',
  'dust-cloud': '#cdbb9a',
  fog: '#dfe6ee',
  flood: '#2f7fc1',
  'mist-body': '#e3f2fd',
  windrider: '#e0f7fa',
  invisible: '#e1f5fe',
  astral: '#9fd8ff',
  'mad-dash': '#c5e1a5',
  'fire-cloak': '#ff7a1a',
  'wall-of-fire': '#ff6d00',
  'wall-rise': '#8a6b4a',
  'wall-smash': '#6d6f76',
  'create-door': '#80deea',
  'seal-door': '#ffd54f',
  'pick-lock': '#ffe082',
  'pass-wall': '#b388ff',
  'stone-block': '#9e9e9e',
  vines: '#43a047',
  thorns: '#6b8e23',
  glue: '#f0e6b0',
  'trap-set': '#ff7043',
  solvent: '#b2ff59',
  'ka-bong': '#ffd54f',
  powerthrust: '#fff1b0',
  'brain-burn': '#ff7a4a',
  yoink: '#ffe082',
  'thought-steal': '#c77dff',
  swap: '#4fc3f7',
  'heave-ho': '#c8a27a',
  'drop-object': '#ffe082',
  'stone-dead': '#a9a39b',
  homunculus: '#9ccc65',
  'around-the-corner': '#ffd54f',
  'rock-throw': '#9a8f84',
  boomstone: '#ff7a2a',
  tacks: '#d8dde3',
  wizardblade: '#cfe6ff',
  bloodshard: '#ff3048',
  'null-powder': '#c9c2dc',
};

/** Each stone's glow (as on its model). */
const STONE_GLOW: Record<string, string> = {
  lifestone: '#3ddc84',
  mightstone: '#d0402e',
  powerstone: '#f1c40f',
  speedstone: '#4fc3f7',
  spellstone: '#3d6bfe',
  visionstone: '#a7f3eb',
  brainstone: '#9b5de5',
  shadowstone: '#6a4c93',
};

/** Where an effect plays: a wizard, a spell's target, a sector, or a square. */
export type Anchor = { player: string } | { target: Target } | { sector: number } | { pos: Pos };
export interface SpellCue {
  effect: SpellEffect;
  color: string;
  at: Anchor;
  to?: Anchor;
  /** seconds to wait before starting */
  delay?: number;
}

// Classic Grimoire's cards (grimoire-*) share the base cards' effects by name, like the schools'
const SCHOOL = /^(cantrip|alchemy|conjuring|elemental|mentalism|mutation|thaumaturgy|grimoire)-/;
export const cardSlug = (defId: string) => defId.replace(SCHOOL, '');

/** The spell effect a card plays when cast (or used, or played as a counter), if it has one of its own. */
const BY_CARD: Record<string, SpellEffect> = Object.fromEntries(SPELL_EFFECTS.flatMap((e) => e.cards.map((c) => [c, e.id])));

/** Cards whose 3D effect lives elsewhere (painted projectiles, Fireball): only the cast circle plays here. */
const OWN_EFFECT = new Set(['fireball', 'waterbolt', 'fire-darts', 'lightning-bolt', 'zot', 'mental-force', 'acid-bath']);

/** Library entry ids for effects that extend an older entry (the Erupt rocks now come with dust and debris). */
export const LIBRARY_ID: Partial<Record<SpellEffect, string>> = { 'wall-rise': 'erupt-earth', 'wall-smash': 'erupt-debris' };
export const spellForLibrary = (id: string): SpellEffect | undefined => SPELL_EFFECTS.find((e) => (LIBRARY_ID[e.id] ?? e.id) === id)?.id;

/** These spread over a wide area (shrunk to fit the Library's stage). */
export const AREA: SpellEffect[] = ['psychic-storm', 'globe-of-pain', 'gravity', 'fog', 'flood', 'rotate-sector'];

/** The painted rune circles (fx-runes, tools/blender/fx_spells.py): one per school, and one per use. */
export const RUNE = { cast: 0, ward: 8, seal: 9, dispel: 10, trap: 11, meditate: 12, mark: 13, gravity: 14, decay: 15 } as const;
const SCHOOL_CELL: Record<string, number> = { '#ff8a3d': 1, '#c77dff': 2, '#7cd67c': 3, '#4fc3f7': 4, '#ffd54f': 5, '#4dd0b0': 6, '#eceff1': 7, '#f3c96b': 7 };
/** The rune circle a school casts with (by the school's colour). */
export const schoolCell = (color: string) => SCHOOL_CELL[color.toLowerCase()] ?? RUNE.cast;
/** The rune circle an effect's 2D sign shows. */
export const RUNE_OF: Partial<Record<SpellEffect, number>> = {
  mark: RUNE.mark,
  ward: RUNE.ward,
  dispel: RUNE.dispel,
  meditate: RUNE.meditate,
  'seal-door': RUNE.seal,
  'trap-set': RUNE.trap,
  'slow-death': RUNE.decay,
  gravity: RUNE.gravity,
  'pain-link': RUNE.mark,
};

export const colorOf = (effect: SpellEffect, school: string | undefined) => COLOR[effect] ?? SCHOOL_FX[school ?? ''] ?? '#f3c96b';

/** The location of a dispelled effect: whatever it was laid on. */
function effectTarget(view: GameView, t: Target | undefined): Target | undefined {
  if (t?.kind !== 'effect') return t;
  const e = view.effects.find((x) => x.id === (t as { effectId: string }).effectId);
  return e?.target;
}

const real = (t: Target | undefined): t is Target => !!t && t.kind !== 'none' && t.kind !== 'self' && t.kind !== 'spell';

/**
 * The spell effects for one log event: every cast and counter shows a rune circle in the school's colour
 * under the caster, plus the card's own effect (or a marker at its target). Null for events it doesn't
 * handle.
 */
export function spellCues(view: GameView, ev: GameEvent): SpellCue[] | null {
  if (ev.type === 'boost') return ev.playerId ? [{ effect: 'boost', color: ENERGY, at: { player: ev.playerId } }] : [];
  // items mostly pulse (FeedbackFx); the solvent eats away at what it's poured on
  if (ev.type === 'use' && ev.data?.defId && cardSlug(ev.data.defId) === 'universal-solvent' && real(ev.data.target))
    return [{ effect: 'solvent', color: COLOR.solvent!, at: { target: ev.data.target } }];
  // items with an effect of their own: thrown at, slashed at, drained from, or glowing in the hand
  if (ev.type === 'use' && ev.data?.defId && ev.playerId) {
    const item = BY_CARD[cardSlug(ev.data.defId)];
    if (item && ITEM_EFFECTS.includes(item)) {
      const target = real(ev.data.target) ? (ev.data.target as Target) : undefined;
      const me = { player: ev.playerId };
      const color = item === 'gem-pulse' ? (STONE_GLOW[cardSlug(ev.data.defId)] ?? '#f3c96b') : COLOR[item]!;
      if (TWO_POINT.includes(item)) return [{ effect: item, color, at: me, ...(target ? { to: { target } } : {}) }];
      return [{ effect: item, color, at: item === 'wizardblade' && target ? { target } : me }];
    }
  }
  // the sector's own effect (rune outline, dust and the stone grind) plays when it turns, in step with the board
  // turning it (sectorSpin.ts), which can be after a counter window rather than at the cast
  if (ev.type === 'rotate') return typeof ev.data?.sector === 'number' ? [{ effect: 'rotate-sector', color: COLOR['rotate-sector']!, at: { sector: ev.data.sector } }] : [];
  if ((ev.type !== 'cast' && ev.type !== 'counter') || !ev.data?.defId || !ev.playerId) return null;
  const cast = ev.data.defId as string;
  // a player-made card plays the effect its author chose, or its base card's (specs/016-workshop-improvements)
  const defId = playsAs(cast, schoolFx);
  const def = CARD_DEFS[cast];
  const s = defId ? cardSlug(defId) : '';
  const school = def?.school;
  const tint = fxColor(cast, schoolFx);
  const caster = { player: ev.playerId };
  const out: SpellCue[] = [{ effect: 'cast', color: tint ?? SCHOOL_FX[school ?? ''] ?? '#f3c96b', at: caster }];
  if (fxNone(cast)) return out;
  // Globe of Pain flies as a projectile once it has its art; without it the old burst plays where it's cast
  if (OWN_EFFECT.has(s) || (s === 'globe-of-pain' && hasProjectileArt('globe-of-pain'))) return out;
  const target = effectTarget(view, ev.data.target as Target | undefined);
  const against = ev.data.against as string | undefined;
  // a counter's target is the spell it answers: its effect plays at that spell's caster
  const answersSpell = target?.kind === 'spell';
  const there: Anchor = real(target) ? { target } : against && answersSpell ? { player: against } : caster;
  const own = BY_CARD[s];
  const cue = (effect: SpellEffect, at: Anchor, extra: Partial<SpellCue> = {}): SpellCue => ({ effect, color: tint ?? colorOf(effect, school), at, delay: 0.15, ...extra });
  if (!own) {
    if (real(target) && !(target.kind === 'wizard' && target.playerId === ev.playerId)) out.push(cue('mark', { target }, { color: out[0].color }));
    return out;
  }
  switch (own) {
    // the countered spell's caster is where it breaks, reflects or is drawn from
    case 'negate':
    case 'anti-anti':
      out.push(cue(own, against ? { player: against } : there));
      break;
    case 'absorb':
    case 'backlash':
      out.push(cue(own, caster, against ? { to: { player: against } } : {}));
      break;
    case 'pain-link':
      // cast on oneself; as a counter it binds to the attacker
      out.push(cue(own, caster, { to: against ? { player: against } : real(target) && !(target.kind === 'wizard' && target.playerId === ev.playerId) ? { target } : undefined }));
      break;
    case 'share-life':
    case 'ka-bong':
    case 'powerthrust':
    case 'brain-burn':
    case 'yoink':
    case 'thought-steal':
    case 'swap':
    case 'heave-ho':
      out.push(cue(own, caster, real(target) ? { to: { target } } : {}));
      break;
    case 'homunculus':
    case 'around-the-corner':
      out.push(cue(own, caster));
      break;
    case 'fog':
    case 'flood':
    case 'gravity':
    case 'psychic-storm':
    case 'globe-of-pain':
    case 'meditate':
    case 'mist-body':
    case 'windrider':
    case 'invisible':
    case 'astral':
    case 'mad-dash':
    case 'fire-cloak':
    case 'stone-spikes':
    case 'add':
    case 'shield':
    case 'full-shield':
    case 'ward':
    case 'featherweight':
    case 'disease':
      out.push(cue(own, caster));
      break;
    case 'rotate-sector':
      // its effect plays on the 'rotate' event, when the sector turns
      break;
    default:
      out.push(cue(own, there));
  }
  return out;
}
