// Grammar-based generator of card packs for the card-creator fuzzer (specs/021-adversarial-hardening WS2, T2.1/T2.2).
// `genPack` builds a pack the validator should accept, from the block grammar (every step, target, condition, formula,
// item stat, global rule, card type and sealed clone); `mutate` then makes it hostile. Everything is seeded.
import {
  AREA_SHAPES,
  CARD_DEFS,
  CARD_SCHEMA,
  COUNTS,
  ELEMENTS,
  GLOBAL_STATS,
  HEX_KINDS,
  INTERPRETER,
  ITEM_STATS,
  OBJECTS,
  PACK_SCHEMA,
  SPIRIT_OBJECTS,
  STATUSES,
  SUMMON_KINDS,
  TRAITS,
  cloneCard,
  rangeOf,
  stepFits,
  type Ability,
  type CustomCard,
  type CustomPack,
  type Expr,
  type Cond,
  type Step,
  type TargetSpec,
} from '../../packages/engine/src/index.js';

export interface Rng {
  next(): number;
  int(lo: number, hi: number): number;
  pick<T>(a: readonly T[]): T;
  chance(p: number): boolean;
}

export function rng(seed: number): Rng {
  let s = seed >>> 0 || 1;
  const next = () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
    s = Math.imul(s ^ (s >>> 13), 3266489909) >>> 0;
    return (s >>> 0) / 2 ** 32;
  };
  return { next, int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)), pick: (a) => a[Math.floor(next() * a.length)], chance: (p) => next() < p };
}

const SCHOOLS = ['Alchemy', 'Conjuring', 'Elemental', 'Mentalism', 'Mutation', 'Thaumaturgy'] as const;
const ART = ['Fireball', 'Speedstone', 'Meditate', 'Lightning Bolt', 'Shield'] as const;
const WORDS = ['bolt', 'ember', 'veil', 'thorn', 'gale', 'rune', 'dusk', 'oak', 'frost', 'moth', 'quill', 'hollow'];
const RANGES5 = ['caster', 'adjacent', 'los', 'anywhere', 'sector'] as const;
const BASE_IDS = Object.values(CARD_DEFS)
  .filter((d) => !d.custom && d.type !== 'energy' && d.school !== 'Black Cantrip' && ['Alchemy', 'Conjuring', 'Elemental', 'Mentalism', 'Mutation', 'Thaumaturgy', 'White Cantrip'].includes(d.school))
  .map((d) => d.id);

export function genExpr(r: Rng, max: number, opts: { noRoll?: boolean } = {}): Expr {
  const k = r.int(0, opts.noRoll ? 2 : 3);
  if (k === 0) return r.int(0, max);
  if (k === 1) return r.chance(0.5) ? { energy: true } : { energy: true, add: r.int(-6, 6), mul: r.pick([1, 2] as const) };
  if (k === 2) {
    const count = r.pick(COUNTS);
    return { count, ...(count === 'targetItemsWithTrait' ? { trait: r.pick(TRAITS) } : {}), ...(r.chance(0.4) ? { add: r.int(-6, 6) } : {}), ...(r.chance(0.4) ? { max: r.int(0, max) } : {}) };
  }
  return { roll: r.pick([1, 2] as const), ...(r.chance(0.5) ? { add: r.int(-6, 6) } : {}), ...(r.chance(0.3) ? { half: true as const } : {}) };
}

export function genCond(r: Rng): Cond {
  switch (r.int(0, 4)) {
    case 0:
      return { targetHasTrait: r.pick(TRAITS) };
    case 1:
      return { targetLifeAtMost: r.int(0, 20) };
    case 2:
      return { casterInHome: true };
    case 3:
      return { rollAtLeast: r.int(1, 6) };
    default:
      return { energySpentAtLeast: r.int(0, 9) };
  }
}

export function genTarget(r: Rng, kind: TargetSpec['kind']): TargetSpec {
  const range = () => r.pick(RANGES5);
  switch (kind) {
    case 'self':
      return { kind };
    case 'wizard':
      return { kind, range: range(), ...(r.chance(0.3) ? { self: r.chance(0.5) } : {}), ...(r.chance(0.3) ? { others: true } : {}) };
    case 'wizardOrObject':
    case 'square':
      return { kind, range: range() };
    case 'edge':
      return { kind, range: range(), is: r.pick(['open', 'wallOrDoor'] as const) };
    case 'frame':
      return { kind, of: r.pick(['attack', 'neutral', 'any', 'targetsMe'] as const) };
    case 'area':
      return { kind, shape: r.pick(AREA_SHAPES), ...(r.chance(0.4) ? { others: r.chance(0.5) } : {}) };
    default:
      return { kind } as TargetSpec;
  }
}

/** One step of kind `d` that fits `t`, with values in the limits. `depth` bounds if / rollTable nesting. */
export function genStep(r: Rng, d: Step['do'], t: TargetSpec, depth: number, counter: boolean): Step {
  const sub = (n = r.int(1, 3)): Step[] => genSteps(r, t, depth + 1, counter, n);
  switch (d) {
    case 'damage':
      return { do: d, amount: genExpr(r, 12), ...(r.chance(0.3) ? { element: r.pick(ELEMENTS) } : {}), ...(r.chance(0.2) ? { physical: true } : {}) };
    case 'stun':
      return { do: d, amount: genExpr(r, 6), ...(r.chance(0.3) ? { onlyIfDamaged: true } : {}) };
    case 'heal':
    case 'draw':
      return { do: d, amount: genExpr(r, 6), who: t.kind === 'wizard' || t.kind === 'wizardOrObject' || t.kind === 'self' ? r.pick(['caster', 'target'] as const) : 'caster' };
    case 'push':
    case 'moveTarget':
      return { do: d, distance: genExpr(r, 3) };
    case 'teleportTarget':
      return { do: d, distance: genExpr(r, 6, { noRoll: true }) };
    case 'drag':
      return { do: d, distance: genExpr(r, 6) };
    case 'lifeForMove':
      return { do: d, amount: genExpr(r, 4) };
    case 'discard':
      return { do: d, amount: genExpr(r, 6) };
    case 'dot':
      return { do: d, amount: genExpr(r, 4), tokens: r.int(1, 5) };
    case 'createEdge':
      return { do: d, edge: r.pick(['wall', 'door'] as const), cracks: r.int(1, 10) };
    case 'destroyEdge':
      return { do: d, splash: r.int(0, 6) };
    case 'createObject': {
      const o = t.kind === 'square' && t.range !== 'adjacent' ? r.pick(OBJECTS.filter((x) => !(SPIRIT_OBJECTS as readonly string[]).includes(x))) : r.pick(OBJECTS);
      return { do: d, object: o };
    }
    case 'summon':
      return { do: d, creature: r.pick(SUMMON_KINDS) };
    case 'createHex':
      return { do: d, hex: r.pick(HEX_KINDS) };
    case 'status':
      return { do: d, status: r.pick(STATUSES), ...(r.chance(0.5) ? { tokens: r.int(1, 5) } : {}) };
    case 'toughen':
      return { do: d, amount: r.pick([1, 2] as const), tokens: r.int(1, 5) };
    case 'rotateSector':
      return { do: d, turns: r.pick([1, 2, 3] as const) };
    case 'global': {
      const pool = [
        () => ({ rule: 'losMax' as const, squares: r.pick([1, 2, 3] as const) }),
        () => ({ rule: 'noPickUp' as const }),
        () => ({ rule: 'blockTrait' as const, trait: r.pick(TRAITS) }),
        () => ({ rule: 'stat' as const, stat: r.pick(GLOBAL_STATS), add: r.pick([-2, -1, 1, 2]) }),
      ];
      const rules = [pool[r.int(0, 3)]()];
      if (r.chance(0.4)) {
        const b = pool[r.int(0, 3)]();
        if (
          JSON.stringify(b) !== JSON.stringify(rules[0]) &&
          `${b.rule}${(b as { stat?: string; trait?: string }).stat ?? (b as { trait?: string }).trait ?? ''}` !==
            `${rules[0].rule}${(rules[0] as { stat?: string; trait?: string }).stat ?? (rules[0] as { trait?: string }).trait ?? ''}`
        )
          rules.push(b);
      }
      return { do: d, rules, ...(r.chance(0.4) ? { onCast: [r.chance(0.5) ? { do: 'dropAll' as const } : { do: 'endTrait' as const, trait: r.pick(TRAITS) }] } : {}) };
    }
    case 'if':
      return { do: d, cond: genCond(r), then: sub(), ...(r.chance(0.4) ? { else: sub() } : {}) };
    case 'rollTable':
      return { do: d, rows: Array.from({ length: r.int(1, 4) }, () => sub()) };
    default:
      return { do: d } as Step;
  }
}

const ALL_DO = [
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
  'teleportTarget',
  'drag',
  'lifeForMove',
  'rotateSector',
  'swapSectors',
  'closeSeam',
  'openSeams',
  'summon',
  'reflect',
  'healInstead',
  'shadowWall',
  'waterWave',
  'unlockDoor',
  'lockDoor',
  'tradeLairs',
  'ugly',
  'toughen',
  'createMist',
  'throwSelf',
] as const satisfies readonly Step['do'][];

export function genSteps(r: Rng, t: TargetSpec, depth: number, counter: boolean, n = r.int(1, 4), itemUse = false): Step[] {
  const fits: Step['do'][] = ALL_DO.filter(
    (d) => stepFits(d, t.kind) && (counter || !['cancelFrame', 'reflect', 'healInstead'].includes(d)) && (itemUse || d !== 'throwSelf') && (depth < 2 || (d !== 'if' && d !== 'rollTable')),
  );
  const edge = t.kind === 'edge' ? t.is : null;
  const edgeOk = (d: Step['do']) => !edge || (edge === 'open' ? !['destroyEdge', 'unlockDoor', 'lockDoor'].includes(d) : !['createEdge', 'shadowWall'].includes(d));
  fits.splice(0, fits.length, ...fits.filter(edgeOk));
  if (!fits.length) return [];
  const out: Step[] = [];
  for (let i = 0; i < n; i++) {
    const d = r.pick(fits);
    const s = genStep(r, d, t, depth, counter);
    // fit-ups the validator checks per target
    if ((s.do === 'summon' || (s.do === 'createObject' && (SPIRIT_OBJECTS as readonly string[]).includes(s.object))) && t.kind === 'square') (t as { range: string }).range = 'adjacent';
    if (s.do === 'reflect' && t.kind === 'frame') (t as { of: string }).of = 'targetsMe';
    out.push(s);
  }
  return out;
}

function ability(r: Rng, kinds: readonly TargetSpec['kind'][], counter: boolean, itemUse = false): Ability {
  const kind = r.pick(kinds);
  const target = genTarget(r, kind);
  if (kind === 'board') return { target, steps: [r.chance(0.8) ? genStep(r, 'global', target, 0, false) : { do: 'openSeams' }] };
  if (kind === 'sector') return { target, steps: [r.chance(0.5) ? { do: 'rotateSector', turns: r.pick([1, 2, 3] as const) } : { do: 'swapSectors' }] };
  if (kind === 'seam') return { target, steps: [{ do: 'closeSeam' }] };
  return { target, steps: genSteps(r, target, 0, counter, r.int(1, 8), itemUse) };
}

const CAST_TARGETS = ['self', 'wizard', 'wizardOrObject', 'square', 'edge', 'area', 'board', 'sector', 'seam'] as const;
const USE_TARGETS = ['self', 'wizard', 'wizardOrObject', 'square', 'edge', 'area'] as const;

const nextId = (r: Rng) => {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  let id = 'u-';
  for (let i = 0; i < 10; i++) id += a[Math.floor(r.next() * a.length)];
  return id;
};

export function genCard(r: Rng): CustomCard {
  const name = `${r.pick(WORDS)} ${r.pick(WORDS)}`;
  const base: Omit<CustomCard, 'type' | 'types' | 'range' | 'ranges' | 'duration' | 'behavior' | 'energyValue'> = {
    schema: CARD_SCHEMA,
    id: nextId(r),
    name,
    look: { school: r.pick(SCHOOLS), illustration: r.pick(ART) },
    traits: [],
    copies: r.int(1, 2),
    text: r.chance(0.3) ? `Deals damage. ${r.pick(WORDS)}.` : '',
  };
  const k = r.int(0, 9);
  if (k === 0) {
    const id = r.pick(BASE_IDS);
    const c = cloneCard(id, base.id, name);
    c.look = base.look.school ? c.look : c.look;
    return c;
  }
  if (k === 1) {
    const kind = r.pick([undefined, 'random', 'flash'] as const);
    return {
      ...base,
      type: 'energy',
      types: ['energy'],
      range: null,
      ranges: [],
      duration: null,
      energyValue: kind === 'random' ? r.int(1, 4) : r.int(1, 9),
      behavior: { kind: 'none' },
      ...(kind ? { energyKind: kind } : {}),
    };
  }
  if (k === 2) {
    const uses = r.chance(0.7) ? Array.from({ length: r.int(1, 2) }, () => ability(r, USE_TARGETS, false, true)) : [];
    const stats = Object.keys(ITEM_STATS) as (keyof typeof ITEM_STATS)[];
    const modifiers: { stat: keyof typeof ITEM_STATS; add: number }[] = [];
    for (const stat of stats.sort(() => r.next() - 0.5).slice(0, r.int(uses.length ? 0 : 1, 3))) {
      const [lo, hi] = ITEM_STATS[stat];
      const opts = [];
      for (let v = lo; v <= hi; v++) if (v !== 0) opts.push(v);
      modifiers.push({ stat, add: r.pick(opts) });
    }
    const first = uses[0]?.target;
    const rng0 = first ? rangeOf(first) : 'caster';
    const ranges = uses.length ? [...new Set(uses.map((u) => rangeOf(u.target)))] : ['caster' as const];
    return {
      ...base,
      type: 'item',
      types: ['item'],
      range: ranges[0] ?? rng0,
      ranges: ranges.length ? ranges : ['caster'],
      duration: 'permanent',
      energyValue: null,
      traits: r.chance(0.2) ? ['Relic'] : [],
      behavior: { kind: 'blocks', item: { ...(modifiers.length ? { modifiers } : {}), ...(uses.length ? { uses } : {}) } },
    };
  }
  if (k === 3) {
    const a = ability(r, ['frame'], true);
    return { ...base, type: 'counter', types: ['counter'], range: 'anywhere', ranges: ['anywhere'], duration: 'instant', energyValue: null, behavior: { kind: 'blocks', counter: a } };
  }
  const type = r.pick(['attack', 'attack', 'neutral'] as const);
  const a = ability(r, CAST_TARGETS, false);
  const global = a.steps.some((s) => s.do === 'global');
  const range = rangeOf(a.target);
  const types: CustomCard['types'] = type === 'attack' && r.chance(0.1) ? ['attack', 'creatureAttack' as never] : [type];
  return {
    ...base,
    type,
    types,
    range,
    ranges: [range],
    duration: global ? 'temporary' : r.pick(['instant', 'temporary', 'permanent'] as const),
    energyValue: null,
    traits: global ? ['Global'] : r.chance(0.3) ? [r.pick(TRAITS)] : [],
    behavior: { kind: 'blocks', cast: a },
    ...(r.chance(0.3) && a.target.kind !== 'self' && a.target.kind !== 'board'
      ? { fx: { effect: r.pick(['projectile-bolt', 'burst', 'aura', 'none'] as const), color: { tint: r.pick(['ember', 'sky', 'violet'] as const) } } }
      : {}),
  };
}

export function genPack(r: Rng): CustomPack {
  const n = r.int(1, 8);
  let cards = Array.from({ length: n }, () => genCard(r));
  // a creature attack is Bestial Forces' rule; keep ids unique
  cards = cards.filter((c, i, a) => a.findIndex((x) => x.id === c.id) === i);
  return { schema: PACK_SCHEMA, interpreter: INTERPRETER, name: `${r.pick(WORDS)} pack`, description: 'Fuzz pack', look: r.pick(SCHOOLS), cards };
}

// ---- hostile mutators (T2.2) ----------------------------------------------------------------------------------

type J = Record<string, unknown>;
const isObj = (v: unknown): v is J => !!v && typeof v === 'object';

/** Every [parent, key] slot in a JSON value, for picking a random place to damage. */
function slots(root: unknown, limit = 4000): [J | unknown[], string | number][] {
  const out: [J | unknown[], string | number][] = [];
  const walk = (v: unknown, d: number) => {
    if (!isObj(v) || d > 40 || out.length > limit) return;
    for (const k of Array.isArray(v) ? v.map((_, i) => i) : Object.keys(v)) {
      out.push([v, k]);
      walk((v as J)[k as string], d + 1);
    }
  };
  walk(root, 0);
  return out;
}

const HOSTILE_NUMBERS = [-1, 0, 1, 0.5, -0.0, 1e308, -1e308, 2 ** 53, 2 ** 53 + 2, 2 ** 31, 2 ** 32 - 1, -(2 ** 31), 4294967296, 1e-320, 255, 9999999];
const HOSTILE_STRINGS = [
  'NaN',
  'Infinity',
  '-Infinity',
  '',
  ' ',
  '0',
  '-1',
  '1e999',
  '__proto__',
  'constructor',
  'toString',
  'prototype',
  '\u0000',
  '\u202e RTL \u202c',
  'مرحبا بالعالم',
  '𝔘𝔫𝔦𝔠𝔬𝔡𝔢',
  '\ud800',
  'A'.repeat(70000),
  '${7*7}',
  '<script>alert(1)</script>',
  'wizwar-card@1',
  'wizwar-pack@9',
  '👨‍👩‍👧‍👦'.repeat(40),
  'a\u0301'.repeat(200),
  '[LOS]',
  '[ZZZ]',
  '[LOS'.repeat(50),
];

export function nested(depth: number, leaf: unknown, key: 'array' | 'object' | 'then' | 'rows' = 'array'): unknown {
  let v = leaf;
  for (let i = 0; i < depth; i++) v = key === 'array' ? [v] : key === 'object' ? { a: v } : key === 'then' ? { do: 'if', cond: { casterInHome: true }, then: [v] } : { do: 'rollTable', rows: [[v]] };
  return v;
}

export const MUTATORS: Record<string, (p: CustomPack, r: Rng) => unknown> = {
  number(p, r) {
    const s = r.pick(slots(p).filter(([par, k]) => typeof (par as J)[k as string] === 'number') as [J, string][]);
    if (s) s[0][s[1]] = r.pick(HOSTILE_NUMBERS);
    return p;
  },
  string(p, r) {
    const s = r.pick(slots(p).filter(([par, k]) => typeof (par as J)[k as string] === 'string') as [J, string][]);
    if (s) s[0][s[1]] = r.pick(HOSTILE_STRINGS);
    return p;
  },
  type(p, r) {
    const all = slots(p);
    const s = r.pick(all);
    if (s) (s[0] as J)[s[1] as string] = r.pick([null, undefined, true, false, 0, '', [], {}, 'x', [null], { do: 'damage' }, [[]]]);
    return p;
  },
  deleteKey(p, r) {
    const s = r.pick(slots(p).filter(([par]) => !Array.isArray(par)));
    if (s) delete (s[0] as J)[s[1] as string];
    return p;
  },
  deepSteps(p, r) {
    const c = r.pick(p.cards);
    const a = (c?.behavior as { cast?: Ability; counter?: Ability })?.cast ?? (c?.behavior as { counter?: Ability })?.counter;
    if (a) a.steps = [nested(r.pick([3, 10, 100, 2000, 20000]), { do: 'drop' }, r.pick(['then', 'rows'] as const)) as Step];
    return p;
  },
  deepJson(p, r) {
    const c = r.pick(p.cards);
    (c as unknown as J)[r.pick(['text', 'extra', 'behavior', 'look', 'fx'])] = nested(r.pick([50, 500, 5000, 30000]), r.pick([0, 'x', null]), r.pick(['array', 'object'] as const));
    return p;
  },
  deepPack(p, r) {
    (p as unknown as J)[r.pick(['description', 'extra', 'name'])] = nested(r.pick([100, 5000, 20000]), 1, r.pick(['array', 'object'] as const));
    return p;
  },
  cycle(p, r) {
    const c = r.pick(p.cards) as unknown as J;
    const b = c?.behavior as J | undefined;
    const t = r.int(0, 3);
    if (t === 0) c.self = c;
    else if (t === 1 && b) b.cast = b;
    else if (t === 2) (p as unknown as J).cards = [p, ...p.cards];
    else {
      const steps: unknown[] = [];
      steps.push({ do: 'if', cond: { casterInHome: true }, then: steps });
      if (b) b.cast = { target: { kind: 'self' }, steps };
    }
    return p;
  },
  emptyArrays(p, r) {
    const s = r.pick(slots(p).filter(([par, k]) => Array.isArray((par as J)[k as string])) as [J, string][]);
    if (s) s[0][s[1]] = [];
    else p.cards = [];
    return p;
  },
  hugeArray(p, r) {
    const n = r.pick([41, 100, 1000, 20000]);
    const c = r.pick(p.cards);
    const t = r.int(0, 3);
    if (t === 0) p.cards = Array.from({ length: n }, () => structuredClone(c));
    else if (t === 1) (c.behavior as BlocksLike).cast = { target: { kind: 'self' }, steps: Array.from({ length: n }, () => ({ do: 'heal', amount: 1, who: 'caster' })) } as never;
    else if (t === 2) c.traits = Array.from({ length: n }, (_, i) => `T${i}`);
    else (c as unknown as J).types = Array.from({ length: n }, () => 'attack');
    return p;
  },
  unknownBlock(p, r) {
    const c = r.pick(p.cards);
    const a = (c?.behavior as BlocksLike)?.cast;
    const bad = r.pick([
      { do: 'evalScript', src: 'process.exit(1)' },
      { do: '__proto__' },
      { do: 'constructor' },
      { do: 'toString' },
      { do: 'hasOwnProperty' },
      { do: 'damage', amount: { evil: 1 } },
      { kind: 'script', lang: 'js', src: '1' },
    ]);
    if (a && Array.isArray(a.steps)) a.steps.push(bad as never);
    else (c as unknown as J).behavior = bad;
    return p;
  },
  version(p, r) {
    const v = r.pick([0, -1, 1, 2, 5, 11, INTERPRETER, INTERPRETER + 1, 999, 1e9, 2 ** 53, '12', null, 1.5, NaN, Infinity]);
    p.interpreter = v as number;
    if (r.chance(0.3)) p.schema = r.pick(['wizwar-pack@0', 'wizwar-pack@2', '', 'x'] as never);
    return p;
  },
  oversize(p, r) {
    const pad = 'x'.repeat(r.pick([60000, 64 * 1024 - 1500, 64 * 1024, 100000, 1_000_000]));
    (p as unknown as J)[r.pick(['padding', 'description'])] = pad;
    if (r.chance(0.5)) p.cards[0].text = pad.slice(0, r.pick([399, 400, 401, 4000]));
    return p;
  },
  duplicates(p, r) {
    const c = r.pick(p.cards);
    p.cards = [c, structuredClone(c), ...p.cards];
    return p;
  },
  protoPollution(p, r) {
    const raw = JSON.parse(JSON.stringify(p));
    const poison = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted2":true}}}');
    const c = r.pick(raw.cards as J[]);
    Object.assign(c, poison);
    if (isObj(c.behavior)) Object.assign(c.behavior, poison);
    return raw;
  },
  wrongRoot(_p, r) {
    return r.pick([
      null,
      0,
      'pack',
      [],
      [[]],
      true,
      { cards: 'x' },
      { schema: PACK_SCHEMA },
      { schema: PACK_SCHEMA, cards: [null, 1, 'x'] },
      { schema: PACK_SCHEMA, interpreter: 1, name: 'x', description: '', look: 'Elemental', cards: { length: 1, 0: {} } },
    ]);
  },
  unicodeText(p, r) {
    const c = r.pick(p.cards);
    c.name = r.pick(['\u202eevil', 'مرحبا', 'Ｆｕｌｌ　ｗｉｄｔｈ', '\u200b'.repeat(10), 'x\u0000y', '🔥'.repeat(16), '𝕎'.repeat(16), 'Z\u0361\u0356\u0319'.repeat(10)]);
    c.text = r.pick(['[LOS] [LOS]', '[[LOS]]', '[AAAAAAAAAAAAAAA]', '\n'.repeat(400), '\u202e'.repeat(399), 'sh\u200bit', 'www．example．com', 'ｈｔｔｐ：／／ｘ．ｃｏｍ']);
    return p;
  },
  regexBomb(p, r) {
    const c = r.pick(p.cards);
    c.text = r.pick(['['.repeat(399), '[A'.repeat(199), 'a'.repeat(399) + '!', ' '.repeat(399) + 'x', '.'.repeat(399), 'http'.repeat(99), '@'.repeat(399), 'a.'.repeat(199)]);
    c.name = r.pick(['['.repeat(32), 'a.'.repeat(16), ' '.repeat(31) + '!']);
    return p;
  },
};
type BlocksLike = { cast?: Ability; counter?: Ability };

export const MUTATOR_NAMES = Object.keys(MUTATORS);

/** A hostile variant of a pack: 1 to 3 mutators applied; returns the value to submit (as a JS value, then JSON). */
export function mutate(p: CustomPack, r: Rng): { value: unknown; applied: string[] } {
  let v: unknown = structuredClone(p);
  const applied: string[] = [];
  for (let i = r.int(1, 3); i > 0; i--) {
    const name = r.pick(MUTATOR_NAMES);
    // copying a pack that already holds a 30,000-deep nest 20,000 times exhausts the harness's own memory
    if (['hugeArray', 'duplicates'].includes(name) && applied.some((x) => x.startsWith('deep'))) continue;
    try {
      v = MUTATORS[name](v as CustomPack, r);
      applied.push(name);
      // these multiply the pack's size: stacking them only exhausts the harness's own memory
      if (name === 'hugeArray' || name === 'oversize' || name === 'duplicates') break;
    } catch {
      // a mutator that can't apply to this shape is skipped
    }
  }
  return { value: v, applied };
}
