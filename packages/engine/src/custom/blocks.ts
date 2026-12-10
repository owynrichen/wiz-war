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
  | { kind: 'frame'; of: 'attack' | 'neutral' | 'any' | 'targetsMe' }
  /** v2: every wizard in a shape (an area attack: Shield-type counters may answer, Full Shield may not); the steps
   * run once per wizard; `others: false` includes the caster */
  | { kind: 'area'; shape: (typeof AREA_SHAPES)[number]; others?: boolean }
  /** v2 (4.7g): the whole board, for a global effect */
  | { kind: 'board' };

export const AREA_SHAPES = ['losWizards', 'adjacentWizards', 'sectorWizards'] as const;

export const COUNTS = ['targetItemsWithTrait', 'casterItems', 'targetStun', 'cardsInCasterHand', 'cardsInTargetHand'] as const;
export type CountOf = (typeof COUNTS)[number];

/** A whole number: fixed, from the energy spent, or a count on the board. */
/** v3: `roll` is one or two dice (d4), plus `add`, halved (rounded down) when `half`. */
export type Expr = number | { energy: true; add?: number; mul?: 1 | 2 } | { count: CountOf; trait?: string; add?: number; max?: number } | { roll: 1 | 2; add?: number; half?: true };

export const ELEMENTS = ['fire', 'water', 'lightning'] as const;
export const OBJECTS = ['rosebush', 'thornbush', 'stone-block', 'dust-cloud'] as const;
/** Statuses a block may put on the caster (statuses.ts): v1 had the first three. */
export const STATUSES = ['strength', 'shatter', 'invisible', 'extraAttack', 'featherweight', 'ward', 'painLink'] as const;
export const V1_STATUSES = ['strength', 'shatter', 'invisible'] as const;
/** Stats a custom item may change while carried (modifiers.ts), and how far. */
export const ITEM_STATS = { speed: [-1, 2], handLimit: [-2, 2], damageTaken: [-2, 1], spellEnergy: [0, 1], draw: [0, 1] } as const;
export type ItemStat = keyof typeof ITEM_STATS;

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
  | { do: 'status'; status: (typeof STATUSES)[number]; tokens?: number }
  /** v2: damage at each of the target's Time Passes while it lasts (a temporary effect on the wizard) */
  | { do: 'dot'; amount: Expr; tokens: number }
  /** v2 (4.7g): a global effect on the whole board while it lasts (globals.ts), with one-off effects as it starts */
  | { do: 'global'; rules: GlobalRuleSpec[]; onCast?: GlobalOnCast[] }
  | { do: 'if'; cond: Cond; then: Step[]; else?: Step[] }
  /** v3 (specs/013-malefic-curses MC-1.3): the target discards cards at random */
  | { do: 'discard'; amount: Expr }
  /** v3: the caster moves the target up to `distance` squares, a step at a time */
  | { do: 'moveTarget'; distance: Expr }
  /** v3: the target drops its treasure (or, carrying none, its first item) */
  | { do: 'drop' }
  /** v3: on his own turn, the target's Move and Cast phase ends */
  | { do: 'endPhase' }
  /** v3: roll a die; row n runs on a roll of n (rows beyond the roll do nothing) */
  | { do: 'rollTable'; rows: Step[][] }
  /** v4 (wiz-war-pjh.5): etch one of Hexcraft's hexes on the target square; its code is the expansion's, loaded on
   * demand (packUsesExpansions) */
  | { do: 'createHex'; hex: (typeof HEX_KINDS)[number] };

export const HEX_KINDS = ['hex-of-pain', 'hex-of-amnesia', 'hex-of-lethargy', 'hex-of-teleportation'] as const;
/** Steps whose code is an expansion's (loaded on demand in the client), and which expansion. */
export const EXPANSION_STEPS: Partial<Record<Step['do'], 'malefic-curses'>> = { createHex: 'malefic-curses' };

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
  /** v2, item cards: what carrying it changes, and up to two uses while carried */
  item?: ItemBlocks;
}

export type GlobalRuleSpec = { rule: 'losMax'; squares: 1 | 2 | 3 } | { rule: 'noPickUp' } | { rule: 'blockTrait'; trait: string } | { rule: 'stat'; stat: (typeof GLOBAL_STATS)[number]; add: number };
export type GlobalOnCast = { do: 'dropAll' } | { do: 'endTrait'; trait: string };
export const GLOBAL_STATS = ['speed', 'handLimit', 'damageTaken', 'spellEnergy'] as const;
export const GLOBAL_RULE_KINDS = ['losMax', 'noPickUp', 'blockTrait', 'stat'] as const;

export interface ItemBlocks {
  modifiers?: { stat: ItemStat; add: number }[];
  uses?: Ability[];
}

export const STEP_KINDS = [
  'damage',
  'stun',
  'heal',
  'draw',
  'teleport',
  'push',
  'createEdge',
  'destroyEdge',
  'createObject',
  'cancelFrame',
  'status',
  'dot',
  'global',
  'if',
  'discard',
  'moveTarget',
  'drop',
  'endPhase',
  'rollTable',
  'createHex',
] as const;
/** Steps interpreter 3 added. */
export const V3_STEPS = ['discard', 'moveTarget', 'drop', 'endPhase', 'rollTable'] as const;
export const TARGET_KINDS = ['self', 'wizard', 'wizardOrObject', 'square', 'edge', 'frame', 'area', 'board'] as const;
export const COND_KINDS = ['targetHasTrait', 'targetLifeAtMost', 'casterInHome', 'rollAtLeast', 'energySpentAtLeast'] as const;

export const BLOCK_LIMITS = {
  steps: 8,
  ifDepth: 2,
  damage: 12,
  small: 6,
  push: 3,
  add: 6,
  cracks: 10,
  splash: 6,
  life: 20,
  roll: 6,
  tokens: 5,
  dot: 4,
  uses: 2,
  modifiers: 3,
  globalRules: 2,
  rollRows: 4,
} as const;

/** Which steps fit which target: everything else is refused. */
export function stepFits(step: Step['do'], target: TargetSpec['kind']): boolean {
  switch (step) {
    case 'damage':
      return target === 'wizard' || target === 'wizardOrObject' || target === 'edge' || target === 'area';
    case 'stun':
    case 'push':
      return target === 'wizard' || target === 'wizardOrObject' || target === 'area';
    case 'dot':
      return target === 'wizard' || target === 'area';
    case 'global':
      return target === 'board';
    case 'heal':
    case 'draw':
      return target !== 'board';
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
    case 'rollTable':
      return target !== 'board';
    case 'discard':
    case 'drop':
    case 'endPhase':
      return target === 'wizard' || target === 'area';
    case 'moveTarget':
      return target === 'wizard';
    case 'createHex':
      return target === 'square';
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
  if ('roll' in e) {
    if ((e.roll !== 1 && e.roll !== 2) || (e.add !== undefined && (!isInt(e.add) || Math.abs(e.add) > BLOCK_LIMITS.add)) || (e.half !== undefined && e.half !== true)) out.push({ field, key: 'expr' });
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
        if (s.tokens !== undefined && (!isInt(s.tokens) || s.tokens < 1 || s.tokens > BLOCK_LIMITS.tokens)) out.push({ field: f, key: 'between', params: { min: 1, max: BLOCK_LIMITS.tokens } });
        break;
      case 'global': {
        const rules = Array.isArray(s.rules) ? s.rules : [];
        const once = Array.isArray(s.onCast) ? s.onCast : s.onCast === undefined ? [] : null;
        if (rules.length < 1 || rules.length > BLOCK_LIMITS.globalRules) out.push({ field: `${f}.rules`, key: 'between', params: { min: 1, max: BLOCK_LIMITS.globalRules } });
        if (!once || once.length > BLOCK_LIMITS.globalRules) out.push({ field: `${f}.onCast`, key: 'between', params: { min: 0, max: BLOCK_LIMITS.globalRules } });
        rules.forEach((g, k) => {
          const ok =
            g?.rule === 'losMax'
              ? [1, 2, 3].includes(g.squares)
              : g?.rule === 'noPickUp'
                ? true
                : g?.rule === 'blockTrait'
                  ? (TRAITS as readonly string[]).includes(g.trait)
                  : g?.rule === 'stat'
                    ? (GLOBAL_STATS as readonly string[]).includes(g.stat) && isInt(g.add) && g.add !== 0 && Math.abs(g.add) <= 2
                    : false;
          if (!ok) out.push({ field: `${f}.rules.${k}`, key: 'globalRule' });
        });
        const ruleKeys = rules.map((g) => `${g?.rule}:${(g as { stat?: string }).stat ?? (g as { trait?: string }).trait ?? ''}`);
        if (new Set(ruleKeys).size !== ruleKeys.length) out.push({ field: `${f}.rules`, key: 'duplicateStat' });
        (once ?? []).forEach((o, k) => {
          if (!(o?.do === 'dropAll' || (o?.do === 'endTrait' && (TRAITS as readonly string[]).includes(o.trait)))) out.push({ field: `${f}.onCast.${k}`, key: 'globalRule' });
        });
        break;
      }
      case 'dot':
        exprIssues(s.amount, `${f}.amount`, BLOCK_LIMITS.dot, out);
        if (!isInt(s.tokens) || s.tokens < 1 || s.tokens > BLOCK_LIMITS.tokens) out.push({ field: `${f}.tokens`, key: 'between', params: { min: 1, max: BLOCK_LIMITS.tokens } });
        break;
      case 'discard':
        exprIssues(s.amount, `${f}.amount`, BLOCK_LIMITS.small, out);
        break;
      case 'moveTarget':
        exprIssues(s.distance, `${f}.distance`, BLOCK_LIMITS.push, out);
        break;
      case 'createHex':
        if (!(HEX_KINDS as readonly string[]).includes(s.hex)) out.push({ field: f, key: 'object' });
        break;
      case 'rollTable': {
        if (depth >= BLOCK_LIMITS.ifDepth) out.push({ field: f, key: 'depth', params: { max: BLOCK_LIMITS.ifDepth } });
        const rows = Array.isArray(s.rows) ? s.rows : [];
        if (rows.length < 1 || rows.length > BLOCK_LIMITS.rollRows) out.push({ field: `${f}.rows`, key: 'between', params: { min: 1, max: BLOCK_LIMITS.rollRows } });
        rows.forEach((row, k) => stepsIssues(row, target, `${f}.rows.${k}`, depth + 1, out, counter));
        break;
      }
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
  if (t.kind === 'area' && !(AREA_SHAPES as readonly string[]).includes(t.shape)) out.push({ field, key: 'target' });
}

/** A board target holds exactly one global step and nothing else. */
function boardIssues(a: Ability, field: string, out: BlockIssue[]) {
  if (a.target?.kind !== 'board') return;
  const steps = Array.isArray(a.steps) ? a.steps : [];
  if (steps.length !== 1 || steps[0]?.do !== 'global') out.push({ field, key: 'boardOnlyGlobal' });
}

/** Problems with a building-block behaviour for a card of `type` (empty when valid). */
export function validateBlocks(b: BlocksBehavior, type: CardType): BlockIssue[] {
  const out: BlockIssue[] = [];
  if (type === 'energy') return [{ field: 'behavior', key: 'behavior' }];
  const extra = Object.keys(b).filter((k) => k !== 'kind' && k !== 'cast' && k !== 'counter' && k !== 'item');
  if (extra.length) out.push({ field: 'behavior', key: 'behavior' });
  if (type === 'item') {
    // an item: passive modifiers and/or uses, nothing cast from the hand
    if (!b.item || b.cast || b.counter) out.push({ field: 'behavior', key: 'itemNeeded' });
    const mods = b.item?.modifiers ?? [];
    const uses = b.item?.uses ?? [];
    if (!mods.length && !uses.length) out.push({ field: 'behavior', key: 'itemNeeded' });
    if (mods.length > BLOCK_LIMITS.modifiers) out.push({ field: 'behavior.item.modifiers', key: 'between', params: { min: 0, max: BLOCK_LIMITS.modifiers } });
    if (new Set(mods.map((m) => m?.stat)).size !== mods.length) out.push({ field: 'behavior.item.modifiers', key: 'duplicateStat' });
    mods.forEach((m, i) => {
      const range = ITEM_STATS[m?.stat as ItemStat];
      if (!range || !isInt(m.add) || m.add === 0 || m.add < range[0] || m.add > range[1])
        out.push({ field: `behavior.item.modifiers.${i}`, key: 'between', params: { min: range?.[0] ?? 0, max: range?.[1] ?? 0 } });
    });
    if (uses.length > BLOCK_LIMITS.uses) out.push({ field: 'behavior.item.uses', key: 'between', params: { min: 0, max: BLOCK_LIMITS.uses } });
    uses.forEach((a, i) => {
      if (a?.target?.kind === 'board') out.push({ field: `behavior.item.uses.${i}.target`, key: 'target' });
      targetIssues(a?.target, `behavior.item.uses.${i}.target`, false, out);
      if (a?.target) stepsIssues(a.steps, a.target, `behavior.item.uses.${i}.steps`, 0, out, false);
    });
    return out;
  }
  if (b.item) out.push({ field: 'behavior', key: 'behavior' });
  if (type === 'counter' && (!b.counter || b.cast)) out.push({ field: 'behavior', key: 'counterNeeded' });
  if (type !== 'counter' && !b.cast) out.push({ field: 'behavior', key: 'castNeeded' });
  for (const [name, a] of [
    ['cast', b.cast],
    ['counter', b.counter],
  ] as const) {
    if (!a) continue;
    targetIssues(a.target, `behavior.${name}.target`, name === 'counter', out);
    if (a.target) stepsIssues(a.steps, a.target, `behavior.${name}.steps`, 0, out, name === 'counter');
    boardIssues(a, `behavior.${name}.steps`, out);
  }
  return out;
}

/** Whether a behaviour needs interpreter 2 (items, area targets, damage over time, the newer statuses or tokens). */
export function needsV2(b: BlocksBehavior): boolean {
  if (b.item) return true;
  const abilities = [b.cast, b.counter].filter((a): a is Ability => !!a);
  return abilities.some(
    (a) =>
      a.target?.kind === 'area' ||
      a.target?.kind === 'board' ||
      allSteps(a.steps ?? []).some((s) => s.do === 'dot' || s.do === 'global' || (s.do === 'status' && (!(V1_STATUSES as readonly string[]).includes(s.status) || s.tokens !== undefined))),
  );
}

const usesRoll = (e: Expr | undefined) => !!e && typeof e === 'object' && 'roll' in e;
const usesV3Count = (e: Expr | undefined) => !!e && typeof e === 'object' && 'count' in e && e.count === 'cardsInTargetHand';

/** Whether a behaviour needs interpreter 3 (the Malefic Curses steps, the roll formula or the target-hand count). */
export function needsV3(b: BlocksBehavior): boolean {
  return abilitiesOf(b).some((a) =>
    allSteps(a.steps ?? []).some((st) => {
      if ((V3_STEPS as readonly string[]).includes(st.do)) return true;
      const e = (st as { amount?: Expr; distance?: Expr }).amount ?? (st as { distance?: Expr }).distance;
      return usesRoll(e) || usesV3Count(e);
    }),
  );
}

/** Whether a behaviour needs interpreter 4 (expansion mechanics: createHex). */
export function needsV4(b: BlocksBehavior): boolean {
  return abilitiesOf(b).some((a) => allSteps(a.steps ?? []).some((st) => !!EXPANSION_STEPS[st.do]));
}

/** The expansions whose code a behaviour's steps run (empty for most cards). */
export function behaviourExpansions(b: BlocksBehavior): 'malefic-curses'[] {
  const out = new Set<'malefic-curses'>();
  for (const a of abilitiesOf(b)) for (const st of allSteps(a.steps ?? [])) if (EXPANSION_STEPS[st.do]) out.add(EXPANSION_STEPS[st.do]!);
  return [...out];
}

/** The abilities of a behaviour: cast, counter and an item's uses. */
export function abilitiesOf(b: BlocksBehavior): Ability[] {
  return [b.cast, b.counter, ...(b.item?.uses ?? [])].filter((a): a is Ability => !!a);
}

/** The card's range icon for a target. */
export function rangeOf(t: TargetSpec): NonNullable<Range> {
  if (t.kind === 'area') return t.shape === 'losWizards' ? 'los' : t.shape === 'adjacentWizards' ? 'adjacent' : 'anywhere';
  if (t.kind === 'board') return 'anywhere';
  return t.kind === 'self' ? 'caster' : t.kind === 'frame' ? 'anywhere' : t.range;
}

/** Every step, nested ones included. */
export function allSteps(steps: Step[]): Step[] {
  return steps.flatMap((s) => (s.do === 'if' ? [s, ...allSteps(s.then), ...allSteps(s.else ?? [])] : s.do === 'rollTable' ? [s, ...s.rows.flatMap((r) => allSteps(r))] : [s]));
}
