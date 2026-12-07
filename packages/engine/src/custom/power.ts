// The power score (specs/012-card-creator decision 5): a rough value for a building-block card, compared with the base
// cards re-expressed as blocks (reference.ts). Outside their band only warns (in the editor, later in the lobby).
import { rangeOf, type Ability, type BlocksBehavior, type Expr, type Step } from './blocks.js';
import { REFERENCE_BLOCKS } from './reference.js';

/** Energy assumed for formulas that use the energy spent. */
const TYPICAL_ENERGY = 3;
const RANGE_FACTOR = { caster: 0.6, adjacent: 0.8, los: 1, anywhere: 1.3 } as const;

function value(e: Expr): number {
  if (typeof e === 'number') return e;
  if ('energy' in e) return Math.max(0, TYPICAL_ENERGY * (e.mul ?? 1) + (e.add ?? 0));
  return Math.max(0, Math.min(2 + (e.add ?? 0), e.max ?? 99));
}

function stepScore(s: Step): number {
  switch (s.do) {
    case 'damage':
      return value(s.amount);
    case 'stun':
      return 2.5 * value(s.amount) * (s.onlyIfDamaged ? 0.8 : 1);
    case 'heal':
      return 0.8 * value(s.amount);
    case 'draw':
      return 1.5 * value(s.amount);
    case 'teleport':
      return 3;
    case 'push':
      return 0.8 * value(s.distance);
    case 'createEdge':
      return 2 + 0.1 * s.cracks;
    case 'destroyEdge':
      return 2 + 0.5 * s.splash;
    case 'createObject':
      return 2.5;
    case 'cancelFrame':
      return 4;
    case 'status':
      return 3;
    case 'if':
      return 0.5 * (stepsScore(s.then) + stepsScore(s.else ?? []));
  }
}
const stepsScore = (steps: Step[]) => steps.reduce((n, s) => n + stepScore(s), 0);
const abilityScore = (a: Ability) => stepsScore(a.steps) * RANGE_FACTOR[rangeOf(a.target)];

export function powerScore(b: BlocksBehavior): number {
  return Math.round(10 * ((b.cast ? abilityScore(b.cast) : 0) + (b.counter ? abilityScore(b.counter) : 0))) / 10;
}

const scores = Object.values(REFERENCE_BLOCKS).map(powerScore);
/** Scores from about half the weakest base card to a quarter above the strongest. */
export const POWER_BAND = { low: Math.round(5 * Math.min(...scores)) / 10, high: Math.round(12.5 * Math.max(...scores)) / 10 };

/** 'strong' or 'weak' when outside the base cards' band, else null. */
export function powerWarning(b: BlocksBehavior): { level: 'strong' | 'weak'; score: number } | null {
  const score = powerScore(b);
  return score > POWER_BAND.high ? { level: 'strong', score } : score < POWER_BAND.low ? { level: 'weak', score } : null;
}
