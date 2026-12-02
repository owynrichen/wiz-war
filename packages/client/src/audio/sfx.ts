// Sound variations (wiz-war-nzy.2): a base name (`ui-click`) plays one of its numbered sprites (`ui-click-1`..3)
// with a slight pitch nudge, so repeated sounds don't sound identical. Tiny and free of game code, for the UI kit.
import { play, type PlayOptions } from './index';

/** Sprites with numbered variations (`footstep-1`..`footstep-4`): one is picked at random each time. */
export const VARIANTS: Record<string, number> = {
  'ui-click': 3,
  'ui-hover': 2,
  'timer-warning': 2,
  'card-draw': 3,
  'card-play': 2,
  'card-discard': 2,
  footstep: 4,
  'door-open': 2,
  'door-close': 2,
  'wall-thud': 2,
  'dice-roll': 3,
  hit: 3,
  punch: 2,
};

/** The sprite ids of one base name (all its variations). */
export const variantsOf = (base: string) => (VARIANTS[base] ? Array.from({ length: VARIANTS[base] }, (_, i) => `${base}-${i + 1}`) : [base]);

/** Plays a sound by base name, picking a variation and nudging the pitch a little so repeats don't sound identical. */
export function sfx(base: string, o: PlayOptions = {}): Promise<void> {
  const n = VARIANTS[base];
  const id = n ? `${base}-${1 + Math.floor(Math.random() * n)}` : base;
  return play(id, { ...o, rate: (o.rate ?? 1) * (n ? 0.96 + Math.random() * 0.08 : 1) });
}
