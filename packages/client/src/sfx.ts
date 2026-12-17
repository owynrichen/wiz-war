// Sound effects for game events (wiz-war-nzy.2): which sprite each log event plays and where. The sprites are in
// the sheets of data/audio/sounds.json (tools/audio-process.mjs); `play` is the lazy audio facade, so nothing here
// loads audio before the first gesture. Positions are board world units (square x + 0.5, height, y + 0.5), the same
// space as the 3D board's camera listener; the 2D board has no listener, so its sounds play centred.
import { fxOf, playsAs } from './cardFx';
import { useEffect, useRef } from 'react';
import { CARD_DEFS, edgeSquares, SECTOR_SIZE, type GameEvent, type GameView, type Pos, type Target } from '@wizwar/engine';
import { cardSlug, spellCues, type Anchor } from './spellFxData';
import { ambience, play } from './audio';
import { getSetting } from './settings';
import { dressingPlacement } from './dressingLayout';
import catalogue from '../../../data/audio/sounds.json';
import { sfx } from './audio/sfx';

export { sfx, variantsOf, VARIANTS } from './audio/sfx';

type V3 = [number, number, number];

export type SoundGroup = 'ui' | 'cards' | 'board' | 'combat' | 'casting' | 'projectiles' | 'outcome' | 'counters' | 'area' | 'movement' | 'conjured' | 'objects' | 'ambience' | 'grimoire' | 'bestial';
const group = (g: SoundGroup, sheet: string, ids: string[]) => ids.map((id) => ({ id, group: g, sheet }));
/** Every sound by base name (variations folded) with its sheet, for the Library's Sounds section. */
export const SOUNDS: { id: string; group: SoundGroup; sheet: string }[] = [
  ...group('ui', 'sfx-ui', ['ui-click', 'ui-hover', 'ui-open', 'ui-close', 'ui-toast', 'ui-error', 'turn-start', 'timer-warning']),
  ...group('cards', 'sfx-cards', ['card-draw', 'card-play', 'card-discard', 'card-shuffle']),
  ...group('board', 'sfx-board', ['dice-roll', 'footstep', 'door-open', 'door-close', 'wall-thud']),
  ...group('board', 'sfx-dice', ['die-tumble']),
  ...group('combat', 'sfx-board', ['hit', 'heal', 'death', 'stun']),
  ...group('casting', 'sfx-magic', ['cast-alchemy', 'cast-conjuring', 'cast-elemental', 'cast-mentalism', 'cast-mutation', 'cast-thaumaturgy', 'cast-cantrip']),
  ...group('projectiles', 'sfx-magic', ['fire-whoosh', 'fire-loop', 'fire-impact', 'lightning-whoosh', 'lightning-loop', 'lightning-impact', 'water-whoosh', 'water-loop', 'water-impact']),
  ...group('outcome', 'sfx-stingers', ['win', 'lose']),
  // batch 2 (wiz-war-nzy.6)
  ...group('counters', 'sfx-spells', ['shield', 'full-shield', 'ward', 'negate', 'anti-anti', 'absorb', 'backlash', 'dispel', 'fizzle', 'mark', 'energy-boost', 'meditate', 'featherweight']),
  ...group('area', 'sfx-spells', ['storm', 'gravity', 'rotate', 'spikes', 'link', 'decay']),
  ...group('movement', 'sfx-effects', ['dust', 'mist', 'wind', 'vanish', 'dash', 'teleport', 'swap', 'transform', 'portal']),
  ...group('conjured', 'sfx-effects', ['wall-rise', 'wall-smash', 'vines', 'glue', 'solvent', 'sizzle', 'petrify', 'creature', 'boom', 'drain', 'gem-pulse', 'powder']),
  ...group('objects', 'sfx-objects', [
    'punch',
    'treasure-pickup',
    'treasure-drop',
    'treasure-score',
    'item-use',
    'trap-set',
    'trap-snap',
    'door-seal',
    'door-create',
    'lockpick',
    'blade',
    'tacks',
    'shatter',
    'crate-drop',
    'bonk',
    'snatch',
    'fools-gold',
  ]),
  ...group('ambience', 'sfx-ambience', ['fog-loop', 'flood-loop', 'fire-wall-loop', 'flies-loop']),
  // Totem and Draconic (Bestial Forces, approved 2026-12-16)
  ...group('bestial', 'sfx-bestial', [
    'cast-totem',
    'cast-draconic',
    ...['totem-spirit', 'drake'].flatMap((c) => ['summon', 'attack', 'hit', 'death'].map((a) => `${c}-${a}`)),
    'spirit-appear',
    'feral-strike',
    'primal-scream',
    'ancestors-wrath',
    'flame-breath',
    'dragon-bite',
    'talon-rake',
    'tail-slap',
    'wing-strike',
  ]),
  // Classic Grimoire (spec 019 §2, approved 2026-12-14)
  ...group('grimoire', 'sfx-grimoire', [
    'cast-grimoire',
    'lair-whoosh',
    'seam-slam',
    'portal-chime',
    'wave-crash',
    'shadow-hiss',
    'lock-clank',
    'shrink-zip',
    'ugly-shriek',
    'dagger-throw',
    'chain-rattle',
    'mirror-chime',
    'power-run',
  ]),
];

/** The sound each spell effect plays where it lands (batch 2); projectiles and the cast swell have their own. */
export const EFFECT_SOUND: Record<string, string> = {
  mark: 'mark',
  'drake-breath': 'drake-attack',
  shield: 'shield',
  'full-shield': 'full-shield',
  ward: 'ward',
  negate: 'negate',
  'anti-anti': 'anti-anti',
  absorb: 'absorb',
  backlash: 'backlash',
  dispel: 'dispel',
  shatter: 'shatter',
  'fools-gold': 'fools-gold',
  featherweight: 'featherweight',
  boost: 'energy-boost',
  add: 'energy-boost',
  meditate: 'meditate',
  'psychic-storm': 'storm',
  gravity: 'gravity',
  'rotate-sector': 'rotate',
  'stone-spikes': 'spikes',
  disease: 'decay',
  'slow-death': 'decay',
  'pain-link': 'link',
  'share-life': 'link',
  'dust-cloud': 'dust',
  fog: 'wind',
  flood: 'portal',
  'mist-body': 'mist',
  windrider: 'wind',
  invisible: 'vanish',
  astral: 'vanish',
  'mad-dash': 'dash',
  'fire-cloak': 'fire-impact',
  'wall-of-fire': 'fire-impact',
  'wall-rise': 'wall-rise',
  'wall-smash': 'wall-smash',
  'create-door': 'door-create',
  'seal-door': 'door-seal',
  'pick-lock': 'lockpick',
  'pass-wall': 'mist',
  vines: 'vines',
  thorns: 'vines',
  glue: 'glue',
  'trap-set': 'trap-set',
  solvent: 'solvent',
  'ka-bong': 'bonk',
  powerthrust: 'wind',
  'brain-burn': 'sizzle',
  yoink: 'snatch',
  'thought-steal': 'snatch',
  swap: 'swap',
  'heave-ho': 'wind',
  'drop-object': 'crate-drop',
  'stone-dead': 'petrify',
  homunculus: 'creature',
  'around-the-corner': 'vanish',
  'rock-throw': 'wall-thud',
  boomstone: 'boom',
  tacks: 'tacks',
  wizardblade: 'blade',
  bloodshard: 'drain',
  'gem-pulse': 'gem-pulse',
  'null-powder': 'powder',
  // Classic Grimoire: each effect plays its card's approved sfx-grimoire pick where it lands, when it lands (the
  // resolving ones when the card resolves, like rotate-sector), so CARD_SOUND leaves these cards out
  'sector-slide': 'rotate',
  'lair-swirl': 'lair-whoosh',
  'seam-close': 'seam-slam',
  'seam-open': 'portal-chime',
  'wave-ring': 'wave-crash',
  'shadow-veil': 'shadow-hiss',
  'hasp-decal': 'lock-clank',
  'spectral-chain': 'chain-rattle',
  'mirror-flash': 'mirror-chime',
  'face-flash': 'ugly-shriek',
  'speed-trail': 'power-run',
  'foe-tint': 'teleport',
};

/** The ambience loop of a lasting effect (by card, without the school), while it is in play. */
export const LASTING_LOOP: Record<string, string> = { fog: 'fog-loop', flood: 'flood-loop', 'wall-of-fire': 'fire-wall-loop', disease: 'flies-loop' };

/** The sounds that go with a Library effect (base names), for its panel's previews. */
export function effectSounds(effect: string): string[] {
  const family = projectileFamily(effect);
  if (family) return [`${family}-whoosh`, `${family}-loop`, `${family}-impact`];
  const fixed: Record<string, string[]> = {
    cast: SOUNDS.filter((x) => x.group === 'casting').map((x) => x.id),
    damage: ['hit'],
    heal: ['heal'],
    death: ['death'],
    stun: ['stun'],
    'stone-block': ['wall-thud'],
    // the Library's names for the wall effects
    'erupt-earth': ['wall-rise'],
    'erupt-debris': ['wall-smash'],
    deflect: ['wind'],
    teleport: ['teleport'],
    transform: ['transform'],
    'item-use': ['item-use'],
    throw: ['wall-thud'],
    'trap-sprung': ['trap-snap'],
  };
  const own = EFFECT_SOUND[effect];
  return [...new Set([...(fixed[effect] ?? []), ...(own ? [own] : [])])];
}

const SCHOOL_SOUND: Record<string, string> = {
  Alchemy: 'cast-alchemy',
  Conjuring: 'cast-conjuring',
  Elemental: 'cast-elemental',
  Mentalism: 'cast-mentalism',
  Mutation: 'cast-mutation',
  Thaumaturgy: 'cast-thaumaturgy',
  'White Cantrip': 'cast-cantrip',
  Hexcraft: 'cast-hexcraft',
  Chaos: 'cast-chaos',
  Necromancy: 'cast-necromancy',
  Mythology: 'cast-mythology',
  Grimoire: 'cast-grimoire',
  Totem: 'cast-totem',
  Draconic: 'cast-draconic',
};

/** Chaos and Necromancy spells' own sounds after the cast swell (Malefic Curses, sheet sfx-curses). */
const CARD_SOUND: Record<string, string> = {
  'chaos-prismatic-bolt': 'prismatic',
  'chaos-prismatic-storm': 'prismatic',
  'chaos-prismatic-mist': 'prismatic',
  'chaos-chaos-shards': 'chaos-burst',
  'chaos-chaos-claws': 'chaos-burst',
  'necromancy-boneyard': 'bones',
  'necromancy-bone-armor': 'bones',
  'necromancy-skull-servant': 'bones',
  'necromancy-screaming-skull': 'skull-scream',
  'necromancy-ghost-shield': 'ghost',
  'necromancy-wraith-strike': 'ghost',
  'necromancy-spectral-grasp': 'ghost',
  'necromancy-drain-life': 'life-drain',
  'necromancy-enervate': 'life-drain',
  'necromancy-delay-death': 'life-drain',
  // Totem and Draconic (Bestial Forces, sheet sfx-bestial): a spirit rising onto its stake, and the cards' own cues
  ...Object.fromEntries(['bear', 'cat', 'owl', 'raven', 'serpent', 'wolf'].map((a) => [`totem-spirit-of-the-${a}`, 'spirit-appear'])),
  'totem-feral-strike': 'feral-strike',
  'totem-primal-scream': 'primal-scream',
  'totem-wrath-of-the-ancestors': 'ancestors-wrath',
  'draconic-flame-breath': 'flame-breath',
  'draconic-fearsome-bite': 'dragon-bite',
  'draconic-raking-talons': 'talon-rake',
  'draconic-tail-slap': 'tail-slap',
  'draconic-winged-strike': 'wing-strike',
  // Classic Grimoire (spec 019 §2, sheet sfx-grimoire): the cards with their own effect sound there (EFFECT_SOUND)
  'grimoire-shrink': 'shrink-zip',
  'grimoire-heal': 'heal',
};

/** The cast swell for a card's school. */
export const castSound = (defId: string) => fxOf(defId)?.castSound ?? SCHOOL_SOUND[CARD_DEFS[defId]?.school ?? ''] ?? 'cast-cantrip';

export type ProjectileFamily = 'fire' | 'lightning' | 'water';
const FAMILY: Record<string, ProjectileFamily> = {
  fireball: 'fire',
  'fire-darts': 'fire',
  'globe-of-pain': 'fire',
  'lightning-bolt': 'lightning',
  zot: 'lightning',
  'mental-force': 'lightning',
  waterbolt: 'water',
  'acid-bath': 'water',
};
/** Which projectile sounds an effect uses (null: it has none). */
export const projectileFamily = (effect: string): ProjectileFamily | null => FAMILY[effect] ?? null;

/**
 * A projectile's sounds on its effect's timeline: the whoosh as it winds up, the travel loop while it flies, and the
 * impact when it lands (each at its own end of the flight).
 */
export function projectileSounds(family: ProjectileFamily, from: V3, to: V3, charge: number, travel: number) {
  void play(`${family}-whoosh`, { at: from });
  if (travel > 0.08) void play(`${family}-loop`, { at: from, delay: charge, loop: travel, volume: 0.8 });
  void play(`${family}-impact`, { at: to, delay: charge + travel });
}

export interface Cue {
  id: string;
  at?: V3;
  delay?: number;
  volume?: number;
}

const sq = (p: Pos, h = 0.3): V3 => [p.x + 0.5, h, p.y + 0.5];

/** Creatures with their own sounds (sheets sfx-creatures, Mythology, and sfx-bestial, the Totem Spirit and Drake). */
const VOICED = new Set(['grendel', 'genie', 'boggart', 'minotaur', 'totem-spirit', 'drake']);
/** The Mythology relics (pick-up chime, sheet sfx-creatures). */
const RELICS = new Set(['mythology-eye-of-horus', 'mythology-hermes-sandals', 'mythology-ilmarinens-astrolabe', 'mythology-thors-hammer']);

/** A creature's own sound for a creature event: `<kind>-summon`, `-attack`, `-hit` or `-death`. */
function creatureCue(view: GameView, ev: GameEvent, act: string): Cue[] {
  const id = ev.data?.creatureId as string | undefined;
  const c = view.creatures?.find((x) => x.id === id);
  const kind = (ev.data?.kind as string | undefined) ?? c?.kind;
  if (!kind || !VOICED.has(kind)) return [];
  const pos = (ev.data?.pos as Pos | undefined) ?? c?.pos;
  return [{ id: `${kind}-${act}`, at: pos ? sq(pos) : undefined }];
}

/** The sounds for one log event (exported for tests). `me` hears the turn chime and the win or lose stinger. */
export function soundsFor(view: GameView, ev: GameEvent, me: string | null): Cue[] {
  const who = view.players.find((p) => p.id === ev.playerId);
  const at = who ? sq(who.pos, 0.45) : undefined;
  const mine = !!me && ev.playerId === me;
  switch (ev.type) {
    case 'draw':
      return [{ id: 'card-draw', volume: mine ? 1 : 0.5 }];
    case 'discard':
      return [{ id: 'card-discard', volume: mine ? 1 : 0.5 }];
    case 'shuffle':
      return [{ id: 'card-shuffle' }];
    // every die the engine rolls (its own event, so two dice sound twice); the rules' 'roll' line is silent
    case 'die':
      // a reroll (Ilmarinen's Astrolabe): the die tumbles, then the Astrolabe's gears whir and chime (wiz-war-ca86)
      return ev.data?.rerolled !== undefined
        ? [
            { id: 'die-tumble', at },
            { id: 'astrolabe-reroll', at, delay: 0.35 },
          ]
        : [{ id: 'die-tumble', at }];
    case 'cast':
    case 'counter': {
      const defId = ev.data?.defId as string | undefined;
      // a player-made card sounds as its author chose, or as its base card (specs/016-workshop-improvements)
      const as = defId ? playsAs(defId) : null;
      const own = as ? CARD_SOUND[as] : undefined;
      return [{ id: 'card-play', volume: mine ? 1 : 0.6 }, ...(defId ? [{ id: castSound(defId), at, delay: 0.05 }] : []), ...(own ? [{ id: own, at, delay: 0.3 }] : [])];
    }
    case 'use':
      // the Dagger thrown (Classic Grimoire): a blade swish and thunk
      if (ev.data?.defId === 'grimoire-dagger')
        return [
          { id: 'card-play', volume: mine ? 1 : 0.6 },
          { id: 'dagger-throw', at, delay: 0.05 },
        ];
      if (ev.data?.defId === 'mythology-thors-hammer')
        return [
          { id: 'card-play', volume: mine ? 1 : 0.6 },
          { id: 'hammer-throw', at, delay: 0.05 },
        ];
      return [
        { id: 'card-play', volume: mine ? 1 : 0.6 },
        { id: 'item-use', at, delay: 0.05, volume: 0.8 },
      ];
    case 'item':
      if (ev.msg?.key === 'log.magicStonesShatter') return [{ id: 'shatter', at }];
      return [{ id: 'card-play', volume: mine ? 1 : 0.6 }, ...(ev.msg?.key === 'log.readies' ? [{ id: 'item-use', at, delay: 0.05 }] : [])];
    case 'pickup':
      if (ev.msg?.key === 'log.gatherTacks') return [{ id: 'tacks', at }];
      if (RELICS.has(((ev.msg?.params?.card as { params?: { id?: string } } | undefined)?.params?.id ?? '') as string)) return [{ id: 'relic-pickup', at }];
      return [{ id: ev.msg?.key === 'log.pickUpTreasure' || ev.msg?.params?.treasure === 'yes' ? 'treasure-pickup' : 'item-use', at }];
    case 'drop': {
      if (ev.msg?.key !== 'log.dropTreasure') return [{ id: 'crate-drop', at, volume: 0.6 }];
      // a treasure dropped in your own home base scores
      const home = ev.playerId ? view.board.homes?.[ev.playerId] : undefined;
      return [{ id: who && home && home.x === who.pos.x && home.y === who.pos.y ? 'treasure-score' : 'treasure-drop', at }];
    }
    case 'trap':
      return [{ id: ev.data?.real ? 'trap-snap' : 'trap-set', at }];
    case 'punch':
      return [{ id: 'punch', at }];
    case 'evade':
      return [{ id: 'wind', at, volume: 0.7 }];
    case 'transform':
      return [{ id: 'transform', at }];
    case 'move':
      if (!ev.data?.teleport) return [];
      return [...(ev.data.from ? [{ id: 'teleport', at: sq(ev.data.from as Pos, 0.45), volume: 0.7 }] : []), { id: 'teleport', at: ev.data.to ? sq(ev.data.to as Pos, 0.45) : at, delay: 0.12 }];
    case 'fizzle':
      return [{ id: 'fizzle', at }];
    case 'door': {
      const a = ev.data?.action;
      if (a === 'pass')
        return [
          { id: 'door-open', at },
          { id: 'door-close', at, delay: 0.7 },
        ];
      if (a === 'hold') return [{ id: 'door-close', at }];
      if (a === 'release') return [{ id: 'door-open', at }];
      return [];
    }
    // the spell effect itself (a door, a trap, a wall of fire) has its own sound: only stone thuds here
    case 'create':
      // a hex drawn into its square (Malefic Curses)
      if (ev.msg?.key === 'hex.placed') return [{ id: 'hex-place', at: ev.data?.pos ? sq(ev.data.pos as Pos) : at }];
      return ev.msg?.key === 'neutral.stoneWall' || ev.msg?.key === 'neutral.creationAppears' ? [{ id: 'wall-thud', at }] : [];
    case 'hex':
      return [{ id: 'hex-trigger', at }];
    case 'destroy':
    case 'block':
      return [{ id: 'wall-thud', at }];
    case 'damage':
      return typeof ev.data?.amount === 'number' && ev.data.amount > 0 ? [{ id: 'hit', at }] : [];
    case 'heal':
    case 'life':
      return [{ id: 'heal', at }];
    case 'stun':
      return [{ id: 'stun', at }];
    case 'boost':
      return ev.msg?.key === 'myth.sandalsRoll' ? [{ id: 'sandals-whoosh', at }] : [];
    case 'summon':
      return creatureCue(view, ev, 'summon');
    case 'creatureAttack':
      return creatureCue(view, ev, 'attack');
    case 'creatureDamage':
      return creatureCue(view, ev, 'hit');
    case 'creatureDeath':
      return creatureCue(view, ev, 'death');
    case 'death':
      return [{ id: 'death', at }];
    case 'turn':
      return mine ? [{ id: 'turn-start' }] : [];
    case 'win':
      return [{ id: !me || mine ? 'win' : 'lose' }];
    default:
      return [];
  }
}

/** Where a spell effect plays: a board position (world units), or undefined (centred). */
function anchorAt(view: GameView, a: Anchor): V3 | undefined {
  if ('player' in a) {
    const p = view.players.find((x) => x.id === a.player);
    return p ? sq(p.pos, 0.45) : undefined;
  }
  if ('pos' in a) return sq(a.pos);
  if ('sector' in a) {
    const s = view.board.sectors[a.sector];
    return s ? [s.origin.x + SECTOR_SIZE / 2, 0.3, s.origin.y + SECTOR_SIZE / 2] : undefined;
  }
  const t: Target = a.target;
  const p =
    t.kind === 'square'
      ? t.pos
      : t.kind === 'wizard'
        ? view.players.find((x) => x.id === t.playerId)?.pos
        : t.kind === 'object'
          ? view.objects.find((o) => o.id === t.objectId)?.pos
          : t.kind === 'edge'
            ? edgeSquares(t.key)[1]
            : undefined;
  return p ? sq(p) : undefined;
}

/** The spell effects' sounds for one log event, on their timeline (exported for tests). */
export function effectCues(view: GameView, ev: GameEvent): Cue[] {
  // the author's impact sound ('none': silent) replaces the effect's own where it lands
  const impact = ev.type === 'cast' || ev.type === 'counter' ? fxOf(ev.data?.defId as string | undefined)?.impactSound : undefined;
  // a seam closing or opening has a cue at each of its portal markers, but sounds once
  const seamSeen = new Set<string>();
  return (spellCues(view, ev) ?? []).flatMap((c) => {
    if (c.dir) {
      if (seamSeen.has(c.effect)) return [];
      seamSeen.add(c.effect);
    }
    const id = impact && c.effect !== 'cast' ? (impact === 'none' ? undefined : impact) : EFFECT_SOUND[c.effect];
    // projectiles sound on their flight (projectileSounds); stone walls on their 'create' event
    if (!id || projectileFamily(c.effect) || c.effect === 'stone-block') return [];
    return [{ id, at: anchorAt(view, c.to ?? c.at), delay: (c.delay ?? 0) + 0.1 }];
  });
}

/** Squares to step through: one footstep per square walked (a teleport or a long jump makes none). */
export function stepsBetween(a: Pos, b: Pos): number {
  const d = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  return d >= 1 && d <= 4 ? d : 0;
}

const STEP = 0.2;

/** Plays the sounds for new log events and footsteps for wizards that moved. Mount once per game view. */
export function useGameSounds(view: GameView, me: string | null) {
  const lastSeq = useRef(view.log.length ? view.log[view.log.length - 1].seq : -1);
  const where = useRef(new Map(view.players.map((p) => [p.id, { ...p.pos }])));
  useEffect(() => {
    const fresh = view.log.filter((e) => e.seq > lastSeq.current);
    if (fresh.length) lastSeq.current = fresh[fresh.length - 1].seq;
    for (const e of fresh) for (const c of [...soundsFor(view, e, me), ...effectCues(view, e)]) void sfx(c.id, { at: c.at, delay: c.delay, volume: c.volume });
    const teleported = new Set(fresh.filter((e) => e.type === 'move' && e.data?.teleport).map((e) => e.playerId));
    // a turned sector carries its wizards round (they don't walk)
    const turned = fresh.some((e) => e.type === 'rotate');
    for (const p of view.players) {
      const was = where.current.get(p.id);
      where.current.set(p.id, { ...p.pos });
      if (!was || teleported.has(p.id) || turned) continue;
      const n = stepsBetween(was, p.pos);
      for (let i = 0; i < n; i++) void sfx('footstep', { at: sq(p.pos, 0), delay: i * STEP, volume: 0.9 });
    }
  }, [view, me]);
}

const LOOP_CHUNK = 8;
/**
 * The lasting effects' loops (fog, flood, wall of fire, disease flies) on the ambience bus while they are in play,
 * quietly, at the effect (or the caster). Played as overlapping chunks so the engine needs nothing new.
 */
export function useLastingLoops(view: GameView) {
  const active = view.effects.map((e) => ({ e, id: LASTING_LOOP[cardSlug(e.defId)] })).filter((x) => x.id);
  const key = active.map((x) => `${x.e.id}:${x.id}`).join(',');
  const ref = useRef(view);
  ref.current = view;
  useEffect(() => {
    if (!key) return;
    const tick = () => {
      const v = ref.current;
      for (const { e, id } of active) {
        const caster = v.players.find((p) => p.id === e.casterId);
        const at = anchorAt(v, { target: e.target }) ?? (caster ? sq(caster.pos) : undefined);
        void play(id, { at, loop: LOOP_CHUNK + 0.6, volume: 0.5 });
      }
    };
    tick();
    const t = setInterval(tick, LOOP_CHUNK * 1000);
    return () => clearInterval(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

const SECTOR_BED = (catalogue as { sectorBeds?: Record<string, string> }).sectorBeds ?? {};
/** The bed for the sector colour a square lies in, if any. */
export function sectorBedAt(board: GameView['board'], p: Pos): string | null {
  const s = board.sectors.find((s) => p.x >= s.origin.x && p.x < s.origin.x + SECTOR_SIZE && p.y >= s.origin.y && p.y < s.origin.y + SECTOR_SIZE);
  return (s && SECTOR_BED[s.sectorId.split('-')[0]]) ?? null;
}

/**
 * The ambience beds (wiz-war-nzy.5): the study's room tone under the whole match, the candle's crackle at the 3D
 * table's candle, and a quiet bed for the sector colour the player's wizard stands in, crossfading as it moves.
 */
export function useAmbienceBeds(view: GameView, me: string | null, view3d: boolean) {
  useEffect(() => {
    ambience.play('amb-study', { volume: 0.6 });
    return () => ambience.stop('amb-study');
  }, []);
  const { width, height } = view.board;
  useEffect(() => {
    if (!view3d) return;
    const p = dressingPlacement({ width, height }, []).find((d) => d.id === 'prop-candle')?.pos;
    if (!p) return;
    ambience.play('amb-candle', { at: [p[0], 1, p[2]], volume: 0.8 });
    return () => ambience.stop('amb-candle');
  }, [view3d, width, height]);
  const pos = view.players.find((p) => p.id === me)?.pos;
  const bed = pos ? sectorBedAt(view.board, pos) : null;
  useEffect(() => {
    if (!bed) return;
    ambience.play(bed, { volume: 0.7, fade: 3 });
    return () => ambience.stop(bed, 3);
  }, [bed]);
}

/** The ticking warning as the player's own clock runs down: once at 10 seconds, then each of the last 5. */
export function useTimerWarning(left: number | null) {
  useEffect(() => {
    // Settings → Gameplay "turn timer warnings"
    if (!getSetting('gameplay.timerWarnings')) return;
    if (left === 10) void play('timer-warning-1');
    else if (left !== null && left > 0 && left <= 5) void play('timer-warning-2');
  }, [left]);
}
