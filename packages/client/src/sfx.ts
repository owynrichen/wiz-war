// Sound effects for game events (wiz-war-nzy.2): which sprite each log event plays and where. The sprites are in
// the sheets of data/audio/sounds.json (tools/audio-process.mjs); `play` is the lazy audio facade, so nothing here
// loads audio before the first gesture. Positions are board world units (square x + 0.5, height, y + 0.5), the same
// space as the 3D board's camera listener; the 2D board has no listener, so its sounds play centred.
import { useEffect, useRef } from 'react';
import { CARD_DEFS, type GameEvent, type GameView, type Pos } from '@wizwar/engine';
import { play } from './audio';
import { sfx } from './audio/sfx';

export { sfx, variantsOf, VARIANTS } from './audio/sfx';

type V3 = [number, number, number];

export type SoundGroup = 'ui' | 'cards' | 'board' | 'combat' | 'casting' | 'projectiles' | 'outcome';
const group = (g: SoundGroup, sheet: string, ids: string[]) => ids.map((id) => ({ id, group: g, sheet }));
/** Every sound by base name (variations folded) with its sheet, for the Library's Sounds section. */
export const SOUNDS: { id: string; group: SoundGroup; sheet: string }[] = [
  ...group('ui', 'sfx-ui', ['ui-click', 'ui-hover', 'ui-open', 'ui-close', 'ui-toast', 'ui-error', 'turn-start', 'timer-warning']),
  ...group('cards', 'sfx-cards', ['card-draw', 'card-play', 'card-discard', 'card-shuffle']),
  ...group('board', 'sfx-board', ['dice-roll', 'footstep', 'door-open', 'door-close', 'wall-thud']),
  ...group('combat', 'sfx-board', ['hit', 'heal', 'death', 'stun']),
  ...group('casting', 'sfx-magic', ['cast-alchemy', 'cast-conjuring', 'cast-elemental', 'cast-mentalism', 'cast-mutation', 'cast-thaumaturgy', 'cast-cantrip']),
  ...group('projectiles', 'sfx-magic', ['fire-whoosh', 'fire-loop', 'fire-impact', 'lightning-whoosh', 'lightning-loop', 'lightning-impact', 'water-whoosh', 'water-loop', 'water-impact']),
  ...group('outcome', 'sfx-stingers', ['win', 'lose']),
];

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
    'create-door': ['door-open'],
    'seal-door': ['door-close'],
    'pick-lock': ['door-open'],
    'stone-block': ['wall-thud'],
    'erupt-earth': ['wall-thud'],
    'erupt-debris': ['wall-thud'],
    'rock-throw': ['wall-thud'],
  };
  return fixed[effect] ?? [];
}

const SCHOOL_SOUND: Record<string, string> = {
  Alchemy: 'cast-alchemy',
  Conjuring: 'cast-conjuring',
  Elemental: 'cast-elemental',
  Mentalism: 'cast-mentalism',
  Mutation: 'cast-mutation',
  Thaumaturgy: 'cast-thaumaturgy',
  'White Cantrip': 'cast-cantrip',
};

/** The cast swell for a card's school. */
export const castSound = (defId: string) => SCHOOL_SOUND[CARD_DEFS[defId]?.school ?? ''] ?? 'cast-cantrip';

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
    case 'roll':
      return [{ id: 'dice-roll', at }];
    case 'cast':
    case 'counter': {
      const defId = ev.data?.defId as string | undefined;
      return [{ id: 'card-play', volume: mine ? 1 : 0.6 }, ...(defId ? [{ id: castSound(defId), at, delay: 0.05 }] : [])];
    }
    case 'use':
    case 'item':
      return [{ id: 'card-play', volume: mine ? 1 : 0.6 }];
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
    case 'create':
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
    for (const e of fresh) for (const c of soundsFor(view, e, me)) void sfx(c.id, { at: c.at, delay: c.delay, volume: c.volume });
    const teleported = new Set(fresh.filter((e) => e.type === 'move' && e.data?.teleport).map((e) => e.playerId));
    for (const p of view.players) {
      const was = where.current.get(p.id);
      where.current.set(p.id, { ...p.pos });
      if (!was || teleported.has(p.id)) continue;
      const n = stepsBetween(was, p.pos);
      for (let i = 0; i < n; i++) void sfx('footstep', { at: sq(p.pos, 0), delay: i * STEP, volume: 0.9 });
    }
  }, [view, me]);
}

/** The ticking warning as the player's own clock runs down: once at 10 seconds, then each of the last 5. */
export function useTimerWarning(left: number | null) {
  useEffect(() => {
    if (left === 10) void play('timer-warning-1');
    else if (left !== null && left > 0 && left <= 5) void play('timer-warning-2');
  }, [left]);
}
