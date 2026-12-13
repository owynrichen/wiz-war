// How a player-made card looks and sounds in play (specs/016-workshop-improvements WS-2): closed lists the author
// picks from, so a pack carries ids, never media. The client maps each id to the effects toolkit, the sound library
// and the board's markers; a client that doesn't know an id plays the defaults. Packs using `fx` are interpreter 5.
import { SCHOOLS } from '../cardSchema.js';

/** The general spell effects (about 12, decision 1). */
export const FX_KINDS = ['projectile-bolt', 'projectile-orb', 'projectile-darts', 'beam', 'burst', 'aura', 'mark', 'cloud', 'edge-flash', 'shield', 'drain', 'none'] as const;
export type FxKind = (typeof FX_KINDS)[number];

/** The safe palette (decision 2): readable on every sector, distinct under the common colour-blindnesses. */
export const FX_PALETTE = {
  ember: '#ff8a3d',
  flame: '#ff7043',
  gold: '#ffd54f',
  sun: '#fff176',
  leaf: '#7cd67c',
  moss: '#3fae6a',
  teal: '#4dd0b0',
  sky: '#4fc3f7',
  ice: '#b3e5fc',
  royal: '#7c9cff',
  violet: '#c77dff',
  rose: '#f48fb1',
  blood: '#ff6b6b',
  bone: '#eceff1',
  shadow: '#b39ddb',
  ash: '#9e9e9e',
} as const;
export type PaletteId = keyof typeof FX_PALETTE;
export const PALETTE_IDS = Object.keys(FX_PALETTE) as PaletteId[];

/** Cast sounds from the game's library (ids of `sfx.ts` SOUNDS). */
export const CAST_SOUNDS = [
  'cast-alchemy',
  'cast-conjuring',
  'cast-elemental',
  'cast-mentalism',
  'cast-mutation',
  'cast-thaumaturgy',
  'cast-cantrip',
  'fire-whoosh',
  'lightning-whoosh',
  'water-whoosh',
  'storm',
  'wind',
  'teleport',
  'transform',
  'portal',
  'energy-boost',
] as const;
/** Impact sounds from the library; 'none' is silent (decision 3). */
export const IMPACT_SOUNDS = [
  'none',
  'fire-impact',
  'lightning-impact',
  'water-impact',
  'hit',
  'stun',
  'heal',
  'shield',
  'negate',
  'dispel',
  'fizzle',
  'mark',
  'decay',
  'spikes',
  'boom',
  'drain',
  'petrify',
  'sizzle',
  'vines',
  'glue',
  'wall-smash',
  'wall-rise',
  'shatter',
  'bonk',
] as const;

/** Board markers for what a card leaves: an object, a hex or a global effect ('default': the game's own). */
export const FX_MARKERS = ['default', 'rune-cast', 'rune-ward', 'rune-seal', 'rune-dispel', 'rune-trap', 'rune-meditate', 'rune-mark', 'rune-gravity', 'rune-decay'] as const;
export type MarkerId = (typeof FX_MARKERS)[number];

export type FxColor = { school: string } | { tint: PaletteId } | { custom: string };

export interface CardFx {
  effect?: FxKind;
  color?: FxColor;
  castSound?: (typeof CAST_SOUNDS)[number];
  impactSound?: (typeof IMPACT_SOUNDS)[number];
  /** objects, hexes and global effects only */
  marker?: MarkerId;
  /** global effects only: the board wash's colour */
  wash?: FxColor;
}

const HEX = /^#[0-9a-f]{6}$/i;
const isIn = (list: readonly unknown[], v: unknown) => list.includes(v);

/** A colour's '#rrggbb', or null when it is not a valid choice. */
export function fxColorHex(c: FxColor | undefined, schoolColor: (school: string) => string | undefined = () => undefined): string | null {
  if (!c || typeof c !== 'object') return null;
  if ('tint' in c) return isIn(PALETTE_IDS, c.tint) ? FX_PALETTE[c.tint] : null;
  if ('custom' in c) return typeof c.custom === 'string' && HEX.test(c.custom) ? c.custom.toLowerCase() : null;
  if ('school' in c) return isIn(SCHOOLS, c.school) ? (schoolColor(c.school) ?? null) : null;
  return null;
}

const validColor = (c: unknown) => {
  if (!c || typeof c !== 'object') return false;
  const keys = Object.keys(c);
  if (keys.length !== 1) return false;
  const v = (c as Record<string, unknown>)[keys[0]];
  if (keys[0] === 'school') return isIn(SCHOOLS, v);
  if (keys[0] === 'tint') return isIn(PALETTE_IDS, v);
  if (keys[0] === 'custom') return typeof v === 'string' && HEX.test(v);
  return false;
};

/** What the card leaves on the board, for the marker and wash choices. */
export interface FxLeaves {
  object: boolean;
  hex: boolean;
  global: boolean;
  /** the card has a target other than its caster (a projectile, beam or drain needs one) */
  targeted: boolean;
}

/** Problems with a card's `fx` (fields relative to the card). */
export function validateFx(fx: unknown, leaves: FxLeaves): { field: string; key: string }[] {
  if (fx === undefined) return [];
  const out: { field: string; key: string }[] = [];
  if (!fx || typeof fx !== 'object' || Array.isArray(fx)) return [{ field: 'fx', key: 'fx' }];
  const f = fx as Record<string, unknown>;
  for (const k of Object.keys(f)) if (!['effect', 'color', 'castSound', 'impactSound', 'marker', 'wash'].includes(k)) out.push({ field: `fx.${k}`, key: 'fx' });
  if (f.effect !== undefined && !isIn(FX_KINDS, f.effect)) out.push({ field: 'fx.effect', key: 'fx' });
  if (['projectile-bolt', 'projectile-orb', 'projectile-darts', 'beam', 'drain'].includes(f.effect as string) && !leaves.targeted) out.push({ field: 'fx.effect', key: 'fxNeedsTarget' });
  if (f.color !== undefined && !validColor(f.color)) out.push({ field: 'fx.color', key: 'fxColor' });
  if (f.castSound !== undefined && !isIn(CAST_SOUNDS, f.castSound)) out.push({ field: 'fx.castSound', key: 'fx' });
  if (f.impactSound !== undefined && !isIn(IMPACT_SOUNDS, f.impactSound)) out.push({ field: 'fx.impactSound', key: 'fx' });
  if (f.marker !== undefined) {
    if (!isIn(FX_MARKERS, f.marker)) out.push({ field: 'fx.marker', key: 'fx' });
    else if (!leaves.object && !leaves.hex && !leaves.global) out.push({ field: 'fx.marker', key: 'fxNothingLeft' });
  }
  if (f.wash !== undefined) {
    if (!validColor(f.wash)) out.push({ field: 'fx.wash', key: 'fxColor' });
    else if (!leaves.global) out.push({ field: 'fx.wash', key: 'fxNotGlobal' });
  }
  return out;
}
