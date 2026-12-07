// Building blocks (specs/012-card-creator phase 2, data-model.md): a player-made card's behaviour as data - a target
// and up to 8 steps from a closed set, with small formulas. Pure: types, limits and validation. The interpreter that
// plays them is custom/interpret.ts; the generated rules text custom/text.ts; the power score custom/power.ts.
import { TRAITS } from '../cardSchema.js';
import type { CardType, Range } from '../types.js';

export type TargetSpec =
  | { kind: 'self' }
  | { kind: 'wizard'; range: NonNullable<Range>; self?: boolean; others?: boolean }
  | { kind: 'wizardOrObject'; range: NonNullable<Range> }
  | { kind: 'square'; range: NonNullable<Range> }
  | { kind: 'edge'; range: NonNullable<Range>; is: 'open' | 'wallOrDoor' }
  | { kind: 'frame'; of: 'attack' | 'neutral' | 'any' | 'targetsMe' };

export const COUNTS = ['targetItemsWithTrait', 'casterItems', 'targetStun', 'cardsInCasterHand'] as const;
export type CountOf = (typeof COUNTS)[number];

/** A whole number: fixed, from the energy spent, or a count on the board. */
export type Expr = number | { energy: true; add?: number; mul?: 1 | 2 } | { count: CountOf; trait?: string; add?: number; max?: number };

export const ELEMENTS = ['fire', 'water', 'lightning'] as const;
export const OBJECTS = ['rosebush', 'thornbush', 'stone-block', 'dust-cloud'] as const;
/** Statuses a block may put on the caster: existing rules keyed by effect (rules.ts effectsOn). */
export const STATUSES = ['strength', 'shatter', 'invisible'] as const;

export type Step =
  | { do: 'damage'; amount: Expr; element?: (typeof ELEMENTS)[number]; physical?: boolean }
  | { do: 'stun'; amount: Expr; onlyIfDamaged?: boolean }
  | { do: 'heal'; amount: Expr; who: 'caster' | 'target' }
  | { do: 'draw'; amount: Expr; who: 'caster' | 'target' }
  | { do: 'teleport' }
  | { do: 'push'; distance: Expr }
  | { do: 'createEdge'; edge: 'wall' | 'door'; cracks: number }
  | { do: 'destroyEdge'; splash: number }
  | { do: 'createObject'; object: (typeof OBJECTS)[number] }
  | { do: 'cancelFrame' }
  | { do: 'status'; status: (typeof STATUSES)[number] }
  | { do: 'if'; cond: Cond; then: Step[]; else?: Step[] };

export type Cond = { targetHasTrait: string } | { targetLifeAtMost: number } | { casterInHome: true } | { rollAtLeast: number } | { energySpentAtLeast: number };

export interface Ability {
  target: TargetSpec;
  steps: Step[];
}

export interface BlocksBehavior {
  kind: 'blocks';
  /** cast on your turn (attack and neutral cards) */
  cast?: Ability;
  /** cast in response to a spell (counter cards; neutral cards that may also be cast as a counter) */
  counter?: Ability;
}

export const STEP_KINDS = ['damage', 'stun', 'heal', 'draw', 'teleport', 'push', 'createEdge', 'destroyEdge', 'createObject', 'cancelFrame', 'status', 'if'] as const;
export const TARGET_KINDS = ['self', 'wizard', 'wizardOrObject', 'square', 'edge', 'frame'] as const;
export const COND_KINDS = ['targetHasTrait', 'targetLifeAtMost', 'casterInHome', 'rollAtLeast', 'energySpentAtLeast'] as const;

export const BLOCK_LIMITS = { steps: 8, ifDepth: 2, damage: 12, small: 6, push: 3, add: 6, cracks: 10, splash: 6, life: 20, roll: 6 } as const;

/** Which steps fit which target: everything else is refused. */
export function stepFits(step: Step['do'], target: TargetSpec['kind']): boolean {
  switch (step) {
    case 'damage':
      return target === 'wizard' || target === 'wizardOrObject' || target === 'edge';
    case 'stun':
    case 'push':
      return target === 'wizard' || target === 'wizardOrObject';
    case 'heal':
    case 'draw':
      return true;
    case 'teleport':
    case 'createObject':
      return target === 'square';
    case 'createEdge':
    case 'destroyEdge':
      return target === 'edge';
    case 'cancelFrame':
      return target === 'frame';
    case 'status':
      return target === 'self';
    case 'if':
      return true;
  }
}

const isInt = (v: unknown): v is number => Number.isInteger(v);
const RANGES_OK = ['caster', 'adjacent', 'los', 'anywhere'];

export interface BlockIssue {
  field: string;
  key: string;
  params?: Record<string, string | number>;
}

function exprIssues(e: Expr, field: string, max: number, out: BlockIssue[]) {
  if (typeof e === 'number') {
    if (!isInt(e) || e < 0 || e > max) out.push({ field, key: 'between', params: { min: 0, max } });
    return;
  }
  if (!e || typeof e !== 'object') return void out.push({ field, key: 'expr' });
  if ('energy' in e) {
    if (e.energy !== true || (e.add !== undefined && (!isInt(e.add) || Math.abs(e.add) > BLOCK_LIMITS.add)) || (e.mul !== undefined && e.mul !== 1 && e.mul !== 2)) out.push({ field, key: 'expr' });
    return;
  }
  if ('count' in e) {
    const ok =
      (COUNTS as readonly string[]).includes(e.count) &&
      (e.count !== 'targetItemsWithTrait' || (TRAITS as readonly string[]).includes(e.trait ?? '')) &&
      (e.add === undefined || (isInt(e.add) && Math.abs(e.add) <= BLOCK_LIMITS.add)) &&
      (e.max === undefined || (isInt(e.max) && e.max >= 0 && e.max <= max));
    if (!ok) out.push({ field, key: 'expr' });
    return;
  }
  out.push({ field, key: 'expr' });
}

function condIssues(c: Cond, field: string, out: BlockIssue[]) {
  const k = c && typeof c === 'object' ? Object.keys(c) : [];
  if (k.length !== 1 || !(COND_KINDS as readonly string[]).includes(k[0])) return void out.push({ field, key: 'cond' });
  const v = (c as Record<string, unknown>)[k[0]];
  const ok =
    k[0] === 'targetHasTrait'
      ? (TRAITS as readonly string[]).includes(v as string)
      : k[0] === 'casterInHome'
        ? v === true
        : k[0] === 'rollAtLeast'
          ? isInt(v) && v >= 1 && v <= BLOCK_LIMITS.roll
          : k[0] === 'targetLifeAtMost'
            ? isInt(v) && v >= 0 && v <= BLOCK_LIMITS.life
            : isInt(v) && v >= 0 && v <= 9;
  if (!ok) out.push({ field, key: 'cond' });
}

function stepsIssues(steps: Step[], target: TargetSpec, field: string, depth: number, out: BlockIssue[], counter: boolean) {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > BLOCK_LIMITS.steps) out.push({ field, key: 'steps', params: { min: 1, max: BLOCK_LIMITS.steps } });
  (Array.isArray(steps) ? steps : []).forEach((s, i) => {
    const f = `${field}.${i}`;
    if (!s || !(STEP_KINDS as readonly string[]).includes(s.do)) return void out.push({ field: f, key: 'step' });
    if (!stepFits(s.do, target.kind)) out.push({ field: f, key: 'stepTarget', params: { step: s.do, target: target.kind } });
    if (s.do === 'cancelFrame' && !counter) out.push({ field: f, key: 'stepTarget', params: { step: s.do, target: target.kind } });
    switch (s.do) {
      case 'damage':
        exprIssues(s.amount, `${f}.amount`, BLOCK_LIMITS.damage, out);
        if (s.element !== undefined && !(ELEMENTS as readonly string[]).includes(s.element)) out.push({ field: f, key: 'element' });
        break;
      case 'stun':
        exprIssues(s.amount, `${f}.amount`, BLOCK_LIMITS.small, out);
        break;
      case 'heal':
      case 'draw':
        exprIssues(s.amount, `${f}.amount`, BLOCK_LIMITS.small, out);
        if (s.who !== 'caster' && s.who !== 'target') out.push({ field: f, key: 'who' });
        if (s.who === 'target' && target.kind !== 'wizard' && target.kind !== 'wizardOrObject' && target.kind !== 'self') out.push({ field: f, key: 'who' });
        break;
      case 'push':
        exprIssues(s.distance, `${f}.distance`, BLOCK_LIMITS.push, out);
        break;
      case 'createEdge':
        if ((s.edge !== 'wall' && s.edge !== 'door') || !isInt(s.cracks) || s.cracks < 1 || s.cracks > BLOCK_LIMITS.cracks)
          out.push({ field: f, key: 'between', params: { min: 1, max: BLOCK_LIMITS.cracks } });
        if (target.kind === 'edge' && target.is !== 'open') out.push({ field: f, key: 'stepTarget', params: { step: s.do, target: target.kind } });
        break;
      case 'destroyEdge':
        if (!isInt(s.splash) || s.splash < 0 || s.splash > BLOCK_LIMITS.splash) out.push({ field: f, key: 'between', params: { min: 0, max: BLOCK_LIMITS.splash } });
        if (target.kind === 'edge' && target.is !== 'wallOrDoor') out.push({ field: f, key: 'stepTarget', params: { step: s.do, target: target.kind } });
        break;
      case 'createObject':
        if (!(OBJECTS as readonly string[]).includes(s.object)) out.push({ field: f, key: 'object' });
        break;
      case 'status':
        if (!(STATUSES as readonly string[]).includes(s.status)) out.push({ field: f, key: 'status' });
        break;
      case 'if':
        if (depth >= BLOCK_LIMITS.ifDepth) out.push({ field: f, key: 'depth', params: { max: BLOCK_LIMITS.ifDepth } });
        condIssues(s.cond, `${f}.cond`, out);
        stepsIssues(s.then, target, `${f}.then`, depth + 1, out, counter);
        if (s.else !== undefined) {
          if (!s.else.length) out.push({ field: `${f}.else`, key: 'steps', params: { min: 1, max: BLOCK_LIMITS.steps } });
          else stepsIssues(s.else, target, `${f}.else`, depth + 1, out, counter);
        }
        break;
    }
  });
}

function targetIssues(t: TargetSpec, field: string, counter: boolean, out: BlockIssue[]) {
  if (!t || !(TARGET_KINDS as readonly string[]).includes(t.kind)) return void out.push({ field, key: 'target' });
  if ((t.kind === 'frame') !== counter) out.push({ field, key: counter ? 'counterTarget' : 'target' });
  if ('range' in t && !RANGES_OK.includes(t.range)) out.push({ field, key: 'range' });
  if (t.kind === 'edge' && t.is !== 'open' && t.is !== 'wallOrDoor') out.push({ field, key: 'target' });
  if (t.kind === 'frame' && !['attack', 'neutral', 'any', 'targetsMe'].includes(t.of)) out.push({ field, key: 'target' });
  if (t.kind === 'wizard' && t.self === false && t.others === false) out.push({ field, key: 'target' });
}

/** Problems with a building-block behaviour for a card of `type` (empty when valid). */
export function validateBlocks(b: BlocksBehavior, type: CardType): BlockIssue[] {
  const out: BlockIssue[] = [];
  if (type === 'item' || type === 'energy') return [{ field: 'behavior', key: type === 'item' ? 'itemsLater' : 'behavior' }];
  const extra = Object.keys(b).filter((k) => k !== 'kind' && k !== 'cast' && k !== 'counter');
  if (extra.length) out.push({ field: 'behavior', key: 'behavior' });
  if (type === 'counter' && (!b.counter || b.cast)) out.push({ field: 'behavior', key: 'counterNeeded' });
  if (type !== 'counter' && !b.cast) out.push({ field: 'behavior', key: 'castNeeded' });
  for (const [name, a] of [
    ['cast', b.cast],
    ['counter', b.counter],
  ] as const) {
    if (!a) continue;
    targetIssues(a.target, `behavior.${name}.target`, name === 'counter', out);
    if (a.target) stepsIssues(a.steps, a.target, `behavior.${name}.steps`, 0, out, name === 'counter');
  }
  return out;
}

/** The card's range icon for a target. */
export function rangeOf(t: TargetSpec): NonNullable<Range> {
  return t.kind === 'self' ? 'caster' : t.kind === 'frame' ? 'anywhere' : t.range;
}

/** Every step, nested ones included. */
export function allSteps(steps: Step[]): Step[] {
  return steps.flatMap((s) => (s.do === 'if' ? [s, ...allSteps(s.then), ...allSteps(s.else ?? [])] : [s]));
}
