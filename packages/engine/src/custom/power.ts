// The power score (specs/012-card-creator decision 5): a rough value for a building-block card, compared with the base
// cards re-expressed as blocks (reference.ts). Outside their band only warns (in the editor, later in the lobby).
import { rangeOf, type Ability, type BlocksBehavior, type Expr, type Step } from './blocks.js';
import { REFERENCE_BLOCKS } from './reference.js';

/** Energy assumed for formulas that use the energy spent. */
const TYPICAL_ENERGY = 3;
const RANGE_FACTOR = { caster: 0.6, adjacent: 0.8, los: 1, anywhere: 1.3, sector: 1.1 } as const;

function value(e: Expr): number {
  if (typeof e === 'number') return e;
  if ('energy' in e) return Math.max(0, TYPICAL_ENERGY * (e.mul ?? 1) + (e.add ?? 0));
  // a d4 averages 2.5
  if ('roll' in e) return Math.max(0, (2.5 * e.roll + (e.add ?? 0)) / (e.half ? 2 : 1));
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
      // a Totem spirit helps its caster in its whole sector; Necromancy's objects hurt or extend sight
      return s.object.startsWith('spirit-of-the-') ? 4 : s.object === 'boneyard' || s.object === 'skull-servant' ? 3 : 2.5;
    case 'cancelFrame':
      return 4;
    case 'global':
      // a board-wide rule: sight limits and no pick-ups hit everyone for several turns
      return (
        s.rules.reduce((n, g) => n + (g.rule === 'losMax' ? 3 * (4 - g.squares) : g.rule === 'noPickUp' ? 3 : g.rule === 'blockTrait' ? 2 : 1.5 * Math.abs(g.add) * 2), 0) +
        (s.onCast ?? []).reduce((n, o) => n + (o.do === 'dropAll' ? 2 : 1.5), 0)
      );
    case 'dot':
      return value(s.amount) * s.tokens * 0.8;
    case 'status':
      return 3;
    case 'if':
      return 0.5 * (stepsScore(s.then) + stepsScore(s.else ?? []));
    case 'discard':
      return 1.5 * value(s.amount);
    case 'moveTarget':
      return 1 * value(s.distance);
    case 'drop':
      return 2;
    case 'endPhase':
      return 2;
    case 'createHex':
      return 3;
    case 'teleportTarget':
      // the caster picks where the foe lands (Teleport Foe)
      return 1 + value(s.distance);
    case 'drag':
      return 0.8 * value(s.distance);
    case 'lifeForMove':
      // movement bought with life (Power Run): worth a little less than it costs
      return 0.6 * value(s.amount);
    case 'rotateSector':
      return 3;
    case 'swapSectors':
      return 5;
    case 'closeSeam':
      return 3;
    case 'openSeams':
      return 2;
    case 'summon':
      // a creature that fights on, less the summoner's roll
      return SUMMON_VALUE[s.creature] - 1.5;
    case 'reflect':
      return 6;
    case 'healInstead':
      return 5;
    case 'shadowWall':
      return 2.5;
    case 'waterWave':
      return 4;
    case 'unlockDoor':
      return 1.5;
    case 'lockDoor':
      return 1;
    case 'tradeLairs':
      return 6;
    case 'createMist':
      return 3.5;
    case 'ugly':
      return 3.5;
    case 'throwSelf':
      // the item is gone until picked up again
      return -1;
    case 'toughen':
      return 1.5 * s.amount * s.tokens;
    case 'rollTable':
      // each row comes up a quarter of the time
      return s.rows.reduce((n, r) => n + stepsScore(r), 0) / 4;
  }
}
const SUMMON_VALUE = { grendel: 7, boggart: 4, minotaur: 7, drake: 8, 'totem-spirit': 6 } as const;
const stepsScore = (steps: Step[]) => steps.reduce((n, s) => n + stepScore(s), 0);
// an area hits every wizard in it: count it as about two targets
const abilityScore = (a: Ability) => stepsScore(a.steps) * RANGE_FACTOR[rangeOf(a.target)] * (a.target.kind === 'area' ? 2 : 1);
/** stats an item changes while carried: a point of each is worth this much */
const STAT_VALUE = { speed: 2.5, handLimit: 1, damageTaken: 2.5, spellEnergy: 2, draw: 2, lifesteal: 5, punchDamage: 1.5 } as const;

export function powerScore(b: BlocksBehavior): number {
  // item uses come back every turn the item is carried: worth more than one cast; damage taken counts down
  const item = b.item
    ? (b.item.modifiers ?? []).reduce((n, x) => n + Math.abs(x.add) * STAT_VALUE[x.stat] * (x.stat === 'damageTaken' ? (x.add < 0 ? 1 : -1) : Math.sign(x.add)), 0) +
      (b.item.uses ?? []).reduce((n, a) => n + 1.5 * abilityScore(a), 0)
    : 0;
  return Math.round(10 * ((b.cast ? abilityScore(b.cast) : 0) + (b.counter ? abilityScore(b.counter) : 0) + item)) / 10;
}

const scores = Object.values(REFERENCE_BLOCKS).map(powerScore);
/** Scores from about half the weakest base card to a quarter above the strongest. */
export const POWER_BAND = { low: Math.round(5 * Math.min(...scores)) / 10, high: Math.round(12.5 * Math.max(...scores)) / 10 };

/** 'strong' or 'weak' when outside the base cards' band, else null. */
export function powerWarning(b: BlocksBehavior): { level: 'strong' | 'weak'; score: number } | null {
  const score = powerScore(b);
  return score > POWER_BAND.high ? { level: 'strong', score } : score < POWER_BAND.low ? { level: 'weak', score } : null;
}
