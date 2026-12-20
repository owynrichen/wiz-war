// Player-made cards (specs/012-card-creator, data-model.md): the versioned schema, its hard limits, validation, and
// installing a pack's cards so the engine (and the client's card renderer) can look them up by id.
import { CARD_DEFS } from '../data.js';
import { CARD_TYPES, DURATIONS, EXTRA_TRAITS, INLINE_ICONS, RANGES, SCHOOLS, TRAITS } from '../cardSchema.js';
import { customImpl, IMPLS, slug } from '../registry.js';
import {
  abilitiesOf,
  allSteps,
  behaviourExpansions,
  behaviourSchools,
  needsV2,
  needsV3,
  needsV4,
  needsV6,
  rangeOf,
  requiredInterpreter,
  type ExpansionStep,
  tooDeep,
  validateBlocks,
  type BlocksBehavior,
} from './blocks.js';
import { noteCustomGlobals } from '../globals.js';
import { validateFx, type CardFx, type FxLeaves } from './fx.js';
import type { CardData, CardType, Duration, Range } from '../types.js';

export const CARD_SCHEMA = 'wizwar-card@1';
export const PACK_SCHEMA = 'wizwar-pack@1';
/** Behaviour version: a change that alters what an existing card does bumps it and keeps the old path (plan.md §5). */
export const INTERPRETER = 12;

export const LIMITS = {
  name: 32,
  text: 400,
  packName: 40,
  packDescription: 280,
  copies: 6,
  packCopies: 60,
  packCards: 40,
  energyValue: 9,
  steps: 8,
  ifDepth: 2,
  damage: 12,
  small: 6,
  push: 3,
  statusTokens: 5,
  /** a random-energy card's printed bonus (a die is added) */
  randomBonus: 4,
  cardBytes: 4 * 1024,
  packBytes: 64 * 1024,
} as const;

/** A number a sealed clone may change, with the range it may take (the base card's value is the default). */
export interface ParamSpec {
  key: string;
  default: number;
  min: number;
  max: number;
}

/** Numbers exposed on sealed clones, by the base card's behaviour key. The base code reads them with `num()`. */
export const BUILTIN_PARAMS: Record<string, ParamSpec[]> = {
  fireball: [{ key: 'damage', default: 5, min: 0, max: LIMITS.damage }],
  powerthrust: [{ key: 'bonus', default: 2, min: 0, max: 6 }],
  'ka-bong': [
    { key: 'damage', default: 4, min: 0, max: LIMITS.damage },
    { key: 'stun', default: 1, min: 0, max: LIMITS.small },
  ],
  'lightning-bolt': [
    { key: 'damage', default: 3, min: 0, max: LIMITS.damage },
    { key: 'stun', default: 1, min: 0, max: LIMITS.small },
  ],
  'large-rock': [{ key: 'damage', default: 2, min: 0, max: LIMITS.damage }],
  'destroy-wall': [{ key: 'splash', default: 2, min: 0, max: LIMITS.small }],
  meditate: [{ key: 'draw', default: 3, min: 0, max: LIMITS.small }],
  'mental-force': [{ key: 'reach', default: 3, min: 0, max: 6 }],
};

export type Behavior =
  /** energy cards: no behaviour */
  | { kind: 'none' }
  /** a sealed clone: the base card's code, with only its exposed numbers changed */
  | { kind: 'builtin'; of: string; params: Record<string, number> }
  /** building blocks (custom/blocks.ts) */
  | BlocksBehavior
  /** reserved for a later sandboxed scripting language */
  | { kind: 'script'; lang: string; src: string };

export interface CustomCard {
  schema: typeof CARD_SCHEMA;
  /** 'u-' and 10 base32 characters, never a base card's id */
  id: string;
  /** base card id it was cloned from (information only) */
  clonedFrom?: string;
  name: string;
  /** art: an existing illustration key and the school badge the frame shows */
  look: { school: string; illustration: string };
  type: CardType;
  types: CardType[];
  range: Range;
  ranges: NonNullable<Range>[];
  duration: Duration;
  traits: string[];
  energyValue: number | null;
  copies: number;
  /** the author's rules text, shown as written ('' = the generated text) */
  text: string;
  behavior: Behavior;
  /** v5 (specs/016-workshop-improvements): how it looks and sounds in play; absent plays the defaults */
  fx?: CardFx;
  /** v11 (wiz-war-bf9s group 5), energy cards: random (a die plus the printed bonus, as Chaos's) or flash (never boosts
   * speed, as Draconic's); both are Malefic Curses / Bestial Forces rules, on in a match with the pack */
  energyKind?: 'random' | 'flash';
}

export interface CustomPack {
  schema: typeof PACK_SCHEMA;
  interpreter: number;
  name: string;
  description: string;
  look: string;
  cards: CustomCard[];
  author?: { name: string; aid: string };
  code?: string;
  createdAt?: number;
}

/** One problem: the field it is about, a message key (UI: `workshop.issue.<key>`), and its parameters. */
export interface CustomIssue {
  field: string;
  key: string;
  params?: Record<string, string | number>;
}

/** Traits a player-made card may take beyond the base list: Relic (v8; the one-relic rule is Bestial Forces' code). */
export const CUSTOM_EXTRA_TRAITS = EXTRA_TRAITS;
/** Types an attack may add (v10, wiz-war-bf9s group 4): creatureAttack - cast through a creature you control as its
 * attack (Bestial Forces' rule, creatures.ts castVia). */
export const CUSTOM_EXTRA_TYPES = ['creatureAttack'] as const;
/** Ranges a player-made card may use: the base four and, from v11, the same sector (Malefic Curses' range). */
export const CUSTOM_RANGES = [...RANGES, 'sector'] as const;
/** Whether a card uses what interpreter 11 added: random or flash energy, or the same-sector range. */
const usesV11 = (c: CustomCard | undefined) => !!c && (c.energyKind !== undefined || c.range === 'sector' || (Array.isArray(c.ranges) && c.ranges.includes('sector')));
const isCreatureAttack = (c: CustomCard | undefined) => Array.isArray(c?.types) && (c.types as string[]).includes('creatureAttack');

export const CUSTOM_ID = /^u-[a-z0-9]{10}$/;

/** A new card id from 10 random values in [0, 1) (Math.random in the editor; never used inside a match). */
export function newCustomId(rand: () => number = Math.random): string {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  let id = 'u-';
  for (let i = 0; i < 10; i++) id += a[Math.floor(rand() * a.length) % a.length];
  return id;
}

/** The base card's behaviour key for a def id (its name slug). */
export const baseKey = (defId: string): string | undefined => (CARD_DEFS[defId] && !CARD_DEFS[defId].custom ? slug(CARD_DEFS[defId].name) : undefined);

/** A base card's first definition for a behaviour key. */
export function baseDefFor(key: string): CardData | undefined {
  for (const d of Object.values(CARD_DEFS)) if (!d.custom && slug(d.name) === key) return d;
  return undefined;
}

/** A sealed clone of a base card: a new id, the same rules fields and default numbers. */
export function cloneCard(baseId: string, id: string, name: string): CustomCard {
  const d = CARD_DEFS[baseId];
  if (!d || d.custom) throw new Error(`cloneCard: unknown base card ${baseId}`);
  const key = slug(d.name);
  const params = Object.fromEntries((BUILTIN_PARAMS[key] ?? []).map((p) => [p.key, p.default]));
  return {
    schema: CARD_SCHEMA,
    id,
    clonedFrom: d.id,
    name,
    look: { school: d.school, illustration: d.illustration },
    type: d.type,
    types: [...d.types],
    range: d.range,
    ranges: [...d.ranges],
    duration: d.duration,
    traits: [...d.traits],
    energyValue: d.energyValue,
    copies: d.copies,
    text: '',
    behavior: d.type === 'energy' ? { kind: 'none' } : { kind: 'builtin', of: key, params },
  };
}

const isIn = (list: readonly unknown[], v: unknown) => list.includes(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);

/** Problems with one custom card (empty when valid). Shared by the editor, the server and the engine. Never throws. */
export function validateCustomCard(c: CustomCard): CustomIssue[] {
  if (tooDeep(c)) return [{ field: 'card', key: 'tooDeep' }];
  try {
    return validateCardInner(c);
  } catch {
    return [{ field: 'card', key: 'notACard' }];
  }
}

function validateCardInner(c: CustomCard): CustomIssue[] {
  const out: CustomIssue[] = [];
  const need = (ok: unknown, field: string, key: string, params?: CustomIssue['params']) => {
    if (!ok) out.push({ field, key, ...(params ? { params } : {}) });
  };
  if (!c || typeof c !== 'object') return [{ field: 'card', key: 'notACard' }];
  need(c.schema === CARD_SCHEMA, 'schema', 'schema', { schema: CARD_SCHEMA });
  need(typeof c.id === 'string' && CUSTOM_ID.test(c.id), 'id', 'id');
  const name = typeof c.name === 'string' ? c.name.trim() : '';
  need(name.length > 0, 'name', 'nameRequired');
  need(name.length <= LIMITS.name, 'name', 'tooLong', { max: LIMITS.name });
  need(typeof c.text === 'string' && c.text.length <= LIMITS.text, 'text', 'tooLong', { max: LIMITS.text });
  for (const m of (typeof c.text === 'string' ? c.text : '').matchAll(/\[([A-Z]+)\]/g)) need(isIn(INLINE_ICONS, m[1]), 'text', 'icon', { icon: m[1] });
  need(c.look && isIn(SCHOOLS, c.look.school), 'look.school', 'school');
  need(c.look && typeof c.look.illustration === 'string' && c.look.illustration.length > 0 && c.look.illustration.length <= 64, 'look.illustration', 'illustration');
  need(isIn(CARD_TYPES, c.type), 'type', 'type');
  need(Array.isArray(c.types) && c.types.length > 0 && c.types.every((t) => isIn(CARD_TYPES, t) || (c.type === 'attack' && isIn(CUSTOM_EXTRA_TYPES, t))) && c.types.includes(c.type), 'types', 'types');
  const energy = c.type === 'energy';
  need(energy ? c.range === null : isIn(CUSTOM_RANGES, c.range), 'range', 'range');
  need(Array.isArray(c.ranges) && c.ranges.every((r) => isIn(CUSTOM_RANGES, r)) && (energy ? c.ranges.length === 0 : c.ranges.includes(c.range as never)), 'ranges', 'range');
  need(c.energyKind === undefined || (energy && (c.energyKind === 'random' || c.energyKind === 'flash')), 'energyKind', 'energyKind');
  need(c.energyKind !== 'random' || (isInt(c.energyValue) && c.energyValue <= LIMITS.randomBonus), 'energyValue', 'between', { min: 1, max: LIMITS.randomBonus });
  need(energy ? c.duration === null : isIn(DURATIONS, c.duration), 'duration', 'duration');
  need(Array.isArray(c.traits) && c.traits.every((t) => isIn(TRAITS, t) || isIn(CUSTOM_EXTRA_TRAITS, t)) && new Set(c.traits).size === c.traits.length, 'traits', 'traits');
  // a relic is an item (one relic or one treasure: Bestial Forces' rule, wiz-war-bf9s)
  need(!(Array.isArray(c.traits) && c.traits.includes('Relic')) || c.type === 'item', 'traits', 'relicItem');
  need(c.energyValue === null || (isInt(c.energyValue) && c.energyValue > 0 && c.energyValue <= LIMITS.energyValue), 'energyValue', 'between', { min: 1, max: LIMITS.energyValue });
  need(!energy || c.energyValue !== null, 'energyValue', 'energyNeeded');
  need(isInt(c.copies) && c.copies >= 1 && c.copies <= LIMITS.copies, 'copies', 'between', { min: 1, max: LIMITS.copies });
  const b = c.behavior;
  if (!b || typeof b !== 'object') need(false, 'behavior', 'behavior');
  else if (b.kind === 'none') need(energy, 'behavior', 'behavior');
  else if (b.kind === 'builtin') {
    const from = c.clonedFrom ? CARD_DEFS[c.clonedFrom] : undefined;
    const base = from && !from.custom && slug(from.name) === b.of ? from : baseDefFor(b.of);
    need(!energy && base, 'behavior', 'unknownBase');
    if (base) {
      // a sealed clone runs the base card's code: the fields its rules depend on can't change
      const same = (a: unknown, z: unknown) => JSON.stringify(a) === JSON.stringify(z);
      need(c.type === base.type && same(c.types, base.types), 'type', 'locked');
      need(c.range === base.range && same(c.ranges, base.ranges), 'range', 'locked');
      need(c.duration === base.duration, 'duration', 'locked');
      need(same(c.traits, base.traits), 'traits', 'locked');
      need(c.energyValue === base.energyValue, 'energyValue', 'locked');
      const specs = BUILTIN_PARAMS[b.of] ?? [];
      const params = b.params && typeof b.params === 'object' ? b.params : {};
      for (const k of Object.keys(params))
        need(
          specs.some((p) => p.key === k),
          `params.${k}`,
          'unknownParam',
          { param: k },
        );
      for (const p of specs) {
        const v = params[p.key];
        need(v === undefined || (isInt(v) && v >= p.min && v <= p.max), `params.${p.key}`, 'between', { min: p.min, max: p.max });
      }
    }
  } else if (b.kind === 'blocks') {
    out.push(...validateBlocks(b, c.type));
    const a = b.cast ?? b.counter ?? b.item?.uses?.[0];
    // a global effect is a temporary Global spell (its tokens bound it; everyone sees Global spells to dispel them)
    if (allSteps([...(b.cast?.steps ?? []), ...(b.counter?.steps ?? [])]).some((x) => x.do === 'global')) {
      need(c.duration === 'temporary', 'duration', 'globalTemporary');
      need(c.traits.includes('Global'), 'traits', 'globalTrait');
    }
    if (a?.target && out.every((i) => !i.field.endsWith('.target'))) need(Array.isArray(c.ranges) && c.ranges.includes(rangeOf(a.target)), 'range', 'rangeMatchesTarget');
  } else if (b.kind === 'script') need(false, 'behavior', 'scriptLater');
  else need(false, 'behavior', 'behavior');
  out.push(...validateFx(c.fx, fxLeaves(c)));
  need(new TextEncoder().encode(JSON.stringify(c)).length <= LIMITS.cardBytes, 'card', 'tooBig');
  return out;
}

/** What a card leaves on the board and whether it aims at something, for its `fx` choices. */
export function fxLeaves(c: CustomCard): FxLeaves {
  const b = c?.behavior;
  if (b?.kind === 'blocks') {
    const abilities = abilitiesOf(b);
    const steps = abilities.flatMap((a) => allSteps(a.steps ?? []));
    return {
      // what lasts on the board: objects, walls and curtains, creatures, and lasting statuses on a wizard (wiz-war-bf9s)
      object: steps.some(
        (x) => x.do === 'createObject' || x.do === 'createEdge' || x.do === 'shadowWall' || x.do === 'summon' || x.do === 'toughen' || x.do === 'dot' || (x.do === 'status' && !!x.tokens),
      ),
      hex: steps.some((x) => x.do === 'createHex' || x.do === 'createMist'),
      global: steps.some((x) => x.do === 'global' || x.do === 'closeSeam'),
      targeted: abilities.some((a) => !!a.target && a.target.kind !== 'self' && a.target.kind !== 'board'),
    };
  }
  // a sealed clone: what its base card leaves is in its code, so every choice is open to it
  const global = Array.isArray(c?.traits) && c.traits.includes('Global');
  return { object: true, hex: true, global, targeted: c?.range !== 'caster' };
}

/** Problems with a pack and each of its cards. Never throws: a shape it can't walk is one `notAPack` or `tooDeep` issue. */
export function validatePack(p: CustomPack): CustomIssue[] {
  if (!p || typeof p !== 'object') return [{ field: 'pack', key: 'notAPack' }];
  if (tooDeep(p)) return [{ field: 'pack', key: 'tooDeep' }];
  try {
    return validatePackInner(p);
  } catch {
    return [{ field: 'pack', key: 'notAPack' }];
  }
}

function validatePackInner(p: CustomPack): CustomIssue[] {
  const out: CustomIssue[] = [];
  const need = (ok: unknown, field: string, key: string, params?: CustomIssue['params']) => {
    if (!ok) out.push({ field, key, ...(params ? { params } : {}) });
  };
  need(p.schema === PACK_SCHEMA, 'schema', 'schema', { schema: PACK_SCHEMA });
  need(isInt(p.interpreter) && p.interpreter >= 1 && p.interpreter <= INTERPRETER, 'interpreter', 'interpreter');
  need(typeof p.name === 'string' && p.name.trim().length > 0 && p.name.length <= LIMITS.packName, 'name', 'tooLong', { max: LIMITS.packName });
  need(typeof p.description === 'string' && p.description.length <= LIMITS.packDescription, 'description', 'tooLong', { max: LIMITS.packDescription });
  need(isIn(SCHOOLS, p.look), 'look', 'school');
  const cards = Array.isArray(p.cards) ? p.cards : [];
  need(cards.length >= 1 && cards.length <= LIMITS.packCards, 'cards', 'between', { min: 1, max: LIMITS.packCards });
  need(cards.reduce((n, c) => n + (isInt(c?.copies) ? c.copies : 0), 0) <= LIMITS.packCopies, 'cards', 'tooManyCopies', { max: LIMITS.packCopies });
  need(new Set(cards.map((c) => c?.id)).size === cards.length, 'cards', 'duplicateId');
  cards.forEach((c, i) => out.push(...validateCustomCard(c).map((x) => ({ ...x, field: `cards.${i}.${x.field}` }))));
  // a pack written for interpreter 1 can't use what interpreter 2 added (so a v1 server never meets them)
  cards.forEach((c, i) => need(!(p.interpreter < 2 && c?.behavior?.kind === 'blocks' && needsV2(c.behavior)), `cards.${i}.behavior`, 'interpreter'));
  // and one written for interpreter 2 can't use what interpreter 3 added (specs/013-malefic-curses MC-1.3)
  cards.forEach((c, i) => need(!(p.interpreter < 3 && c?.behavior?.kind === 'blocks' && needsV3(c.behavior)), `cards.${i}.behavior`, 'interpreter'));
  // and one written for interpreter 3 can't use the expansion steps of interpreter 4 (wiz-war-pjh.5)
  cards.forEach((c, i) => need(!(p.interpreter < 4 && c?.behavior?.kind === 'blocks' && needsV4(c.behavior)), `cards.${i}.behavior`, 'interpreter'));
  // and one written for interpreter 4 can't carry the in-play look of interpreter 5 (specs/016-workshop-improvements)
  cards.forEach((c, i) => need(!(p.interpreter < 5 && c?.fx !== undefined), `cards.${i}.fx`, 'interpreter'));
  // and one written for interpreter 5 can't use the expansion and Classic Grimoire steps of interpreter 6 (wiz-war-hyq5)
  cards.forEach((c, i) => need(!(p.interpreter < 6 && c?.behavior?.kind === 'blocks' && needsV6(c.behavior)), `cards.${i}.behavior`, 'interpreter'));
  cards.forEach((c, i) => need(!(p.interpreter < 8 && Array.isArray(c?.traits) && c.traits.includes('Relic')), `cards.${i}.traits`, 'interpreter'));
  cards.forEach((c, i) => need(!(p.interpreter < 10 && isCreatureAttack(c)), `cards.${i}.types`, 'interpreter'));
  cards.forEach((c, i) => need(!(p.interpreter < 11 && usesV11(c)), `cards.${i}`, 'interpreter'));
  // later steps each name the interpreter they came with (STEP_SINCE)
  cards.forEach((c, i) => need(!(c?.behavior?.kind === 'blocks' && requiredInterpreter(c.behavior) > p.interpreter), `cards.${i}.behavior`, 'interpreter'));
  need(new TextEncoder().encode(JSON.stringify(p)).length <= LIMITS.packBytes, 'pack', 'tooBig');
  return out;
}

/** The engine's definition of a custom card (what `cardDef`, the registry and the renderer read). */
export function toCardData(c: CustomCard): CardData {
  const b = c.behavior;
  return {
    id: c.id,
    name: c.name.trim(),
    school: c.look.school,
    type: c.type,
    types: [...c.types],
    range: c.range,
    ranges: [...c.ranges],
    traits: [...c.traits],
    duration: c.duration,
    energyValue: c.energyValue,
    text: c.text,
    copies: c.copies,
    illustration: c.look.illustration,
    images: [],
    custom: true,
    ...(c.fx ? { fx: structuredClone(c.fx) } : {}),
    ...(c.energyKind ? { energyKind: c.energyKind } : {}),
    ...(b.kind === 'builtin' ? { implKey: b.of, variantOf: c.clonedFrom ?? baseDefFor(b.of)?.id, params: { ...b.params } } : {}),
    ...(b.kind === 'blocks' && b.item?.modifiers?.length ? { itemMods: Object.fromEntries(b.item.modifiers.map((x) => [x.stat, x.add])) } : {}),
  };
}

/**
 * Make a pack's cards known by id (CARD_DEFS), after validating each. Custom ids are random and never base ids, so the
 * shared table stays correct for every match; a card id installed again is replaced with its latest definition
 * (drafts in the editor). Throws on an invalid card.
 */
export function installCustomCards(cards: CustomCard[]): CardData[] {
  return cards.map((c) => {
    const issues = validateCustomCard(c);
    if (issues.length) throw new Error(`Invalid custom card ${String(c?.id)}: ${issues.map((i) => `${i.field} ${i.key}`).join(', ')}`);
    const def = toCardData(c);
    CARD_DEFS[def.id] = def;
    if (c.behavior.kind === 'blocks') {
      IMPLS[def.id] = customImpl(c.behavior);
      if (abilitiesOf(c.behavior).some((a) => allSteps(a.steps).some((x) => x.do === 'global'))) noteCustomGlobals();
    }
    return def;
  });
}

/** The expansion schools whose code a pack's cards need (wiz-war-bf9s): the client loads these chunks first. */
export function packUsesSchools(p: { cards?: CustomCard[] } | null | undefined): string[] {
  const out = new Set<string>();
  for (const c of p?.cards ?? []) {
    if (c?.behavior?.kind === 'blocks') for (const x of behaviourSchools(c.behavior)) out.add(x);
    if ((Array.isArray(c?.traits) && c.traits.includes('Relic')) || isCreatureAttack(c)) out.add('Mythology');
    // a random-energy roll is logged with Chaos's message
    if (c?.energyKind === 'random') out.add('Chaos');
  }
  return [...out];
}

/** Whether a match with this pack runs the expansion rules (their hooks and checks run only with `expansions` set):
 * any expansion school other than Hexcraft (hexes run without it, as before), flash energy or the same-sector range. */
export function packTurnsRulesOn(p: { cards?: CustomCard[] } | null | undefined): boolean {
  return packUsesSchools(p).some((x) => x !== 'Hexcraft') || (p?.cards ?? []).some((c) => c?.energyKind === 'flash');
}

/** The expansions whose code a pack's cards need (wiz-war-pjh.5): the client loads it before running them. */
export function packUsesExpansions(p: { cards?: CustomCard[] } | null | undefined): ExpansionStep[] {
  const out = new Set<ExpansionStep>();
  for (const c of p?.cards ?? []) {
    if (c?.behavior?.kind === 'blocks') for (const e of behaviourExpansions(c.behavior)) out.add(e);
    if ((Array.isArray(c?.traits) && c.traits.includes('Relic')) || isCreatureAttack(c)) out.add('bestial-forces');
    if (c?.energyKind === 'random') out.add('malefic-curses');
    if (c?.energyKind === 'flash') out.add('bestial-forces');
  }
  return [...out];
}
