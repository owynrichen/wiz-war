// The Workshop's look-in-play choices (specs/016-workshop-improvements WS-3): the paintings that go with each general
// effect (the art picker groups and suggests by them), and the colour checks behind the custom-colour warnings.
// The generic caster paintings for each effect come from the art agent (wiz-war-1ve4.1): until then, existing
// illustrations stand in. The agent adds its paintings by putting their keys first in these lists.
import { ALL_CARDS, type FxKind } from '@wizwar/engine';
import { cardName, hasKey, t } from '../i18n';

// each effect's own generic caster paintings come first (wiz-war-1ve4.1), then base cards that show it
export const ILLUSTRATIONS_BY_EFFECT: Record<Exclude<FxKind, 'none'>, string[]> = {
  'projectile-bolt': ['Blazing Bolt', 'Storm Bolt', 'Fireball', 'Waterbolt', 'Lightning Bolt', 'Zot!'],
  'projectile-orb': ['Hurled Orb', 'Orb of Force', 'Globe of Pain', 'Boomstone', 'Large Rock'],
  'projectile-darts': ['Dart Volley', 'Shard Spray', 'Fire Darts', 'Handful of Tacks'],
  beam: ['Searing Beam', 'Mind Beam', 'Mental Force', 'Brain Burn', 'Powerthrust'],
  burst: ['Arcane Burst', 'Shockwave', 'Psychic Storm', 'Stone Spikes', 'Gravity'],
  aura: ['Shimmering Aura', 'Ember Aura', 'Fire Cloak', 'Mist Body', 'Strength', 'Invisible'],
  mark: ['Glowing Mark', 'Hex Mark', 'Adrenaline', 'Slow Death', 'Disease'],
  cloud: ['Drifting Cloud', 'Spore Cloud', 'Dust Cloud', 'Fog', 'Flood'],
  'edge-flash': ['Wall Flash', 'Door Rune', 'Destroy Wall', 'Create Wall', 'Wall of Earth', 'Seal Door'],
  shield: ['Warding Shield', 'Bubble Shield', 'Shield', 'Full Shield', 'Ward', 'Absorb Spell'],
  drain: ['Life Siphon', 'Mind Siphon', 'Thought Steal', 'Share Life', 'Yoink!', 'Pain Link'],
};

/** A painting's name: the first card that shows it, in the reader's language. */
export const artName = (key: string) => {
  const d = ALL_CARDS.find((c) => c.illustration === key);
  // a generic painting no card shows (wiz-war-1ve4.1) has its own name
  return d ? cardName(d.id) : hasKey(`fx.art.${key}`) ? t(`fx.art.${key}`) : key;
};

/** The effect a painting is listed under first (for grouping), or null. */
export function effectOfIllustration(key: string): Exclude<FxKind, 'none'> | null {
  for (const [k, list] of Object.entries(ILLUSTRATIONS_BY_EFFECT)) if (list.includes(key)) return k as Exclude<FxKind, 'none'>;
  return null;
}

const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
const rgb = (hex: string): [number, number, number] => [channel(hex, 0), channel(hex, 1), channel(hex, 2)];
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: [number, number, number]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
/** WCAG contrast ratio of two colours. */
export function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** The board's stone, under the effects (the darkest common sector tone). */
export const BOARD_STONE = '#3b3a36';

// Viénot, Brettel and Mollon (1999) simulations, in linear RGB
const SIM: Record<'protanopia' | 'deuteranopia' | 'tritanopia', number[][]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};
const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export function simulate(hex: string, kind: keyof typeof SIM): [number, number, number] {
  const c = rgb(hex).map(lin);
  return SIM[kind].map((row) => gamma(Math.min(1, Math.max(0, row[0] * c[0] + row[1] * c[1] + row[2] * c[2])))) as [number, number, number];
}

/** Why a custom colour may be hard to see: low contrast on the board, or lost to a colour-blindness. */
export function colorWarnings(hex: string): ('lowContrast' | 'colorBlind')[] {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return [];
  const out: ('lowContrast' | 'colorBlind')[] = [];
  const stone = rgb(BOARD_STONE);
  if (contrast(rgb(hex), stone) < 3) out.push('lowContrast');
  else if ((Object.keys(SIM) as (keyof typeof SIM)[]).some((k) => contrast(simulate(hex, k), stone) < 3)) out.push('colorBlind');
  return out;
}
