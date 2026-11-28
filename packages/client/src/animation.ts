// Animation states for wizards and their forms (wiz-war-8ew.13, docs/3d-style-guide.md). Game log events
// map to clips; a model that lacks a clip falls back along a chain to one it has. Stand-ins animate the
// same states procedurally (Board3D), so the game reads the same before and after real models land.
import { CARD_DEFS, type GameEvent, type GameView } from '@wizwar/engine';

export const CLIPS = [
  // locomotion
  'idle',
  'walk',
  'walk-carrying',
  'knockback',
  'teleport-out',
  'teleport-in',
  'portal',
  // combat
  'punch',
  'weapon-attack',
  'kick',
  'throw',
  'block',
  'evade',
  // magic
  'cast',
  'cast-target',
  'counterspell',
  'dispel',
  'boost',
  'maintain',
  // interaction
  'open-door',
  'close-door',
  'hold-door',
  'pick-up',
  'drop',
  'use-item',
  'read',
  // reactions
  'hit',
  'hit-heavy',
  'stunned',
  'heal',
  'transform-in',
  'transform-out',
  'death',
  'victory',
] as const;
export type Clip = (typeof CLIPS)[number];

/** Optional clips; every other clip must be in every wizard and form model (tools/check-models.mjs). */
export const OPTIONAL: Clip[] = ['kick', 'maintain', 'read'];
export const REQUIRED: Clip[] = CLIPS.filter((c) => !OPTIONAL.includes(c));

/** What to play instead when a model lacks a clip; chains end at idle. */
export const FALLBACK: Partial<Record<Clip, Clip>> = {
  'walk-carrying': 'walk',
  knockback: 'hit-heavy',
  'teleport-in': 'teleport-out',
  'teleport-out': 'cast',
  portal: 'walk',
  kick: 'punch',
  'weapon-attack': 'punch',
  punch: 'cast-target',
  throw: 'use-item',
  block: 'hit',
  evade: 'walk',
  'cast-target': 'cast',
  counterspell: 'cast',
  dispel: 'cast',
  boost: 'cast',
  maintain: 'idle',
  'open-door': 'use-item',
  'close-door': 'open-door',
  'hold-door': 'idle',
  'pick-up': 'use-item',
  drop: 'pick-up',
  'use-item': 'cast',
  read: 'use-item',
  'hit-heavy': 'hit',
  stunned: 'hit',
  heal: 'cast',
  'transform-in': 'cast',
  'transform-out': 'transform-in',
  death: 'hit-heavy',
  victory: 'cast',
  cast: 'idle',
  hit: 'idle',
  walk: 'idle',
};

/** The clip to play for `wanted`, given the clips a model has. */
export function resolveClip(available: Iterable<string>, wanted: Clip): Clip {
  const have = new Set(available);
  let c: Clip | undefined = wanted;
  for (let i = 0; c && i < 10; i++) {
    if (have.has(c)) return c;
    c = FALLBACK[c];
  }
  return 'idle';
}

/** Clips that loop (the rest play once). */
export const LOOPING: Clip[] = ['idle', 'walk', 'walk-carrying', 'stunned', 'hold-door', 'maintain'];

/** How long a one-shot clip occupies the wizard before returning to idle or walk, in seconds. */
export function clipSeconds(c: Clip): number {
  if (c === 'death') return 2.2;
  if (c === 'stunned' || c === 'victory') return 1.6;
  if (c === 'hit' || c === 'evade' || c === 'drop' || c === 'pick-up') return 0.6;
  return 0.9;
}

/** The wizard animation a log event triggers, if any. */
export function clipForEvent(view: GameView, ev: GameEvent): { playerId: string; clip: Clip } | null {
  const pid = ev.playerId;
  if (!pid || !view.players.some((p) => p.id === pid)) return null;
  const at = (clip: Clip) => ({ playerId: pid, clip });
  switch (ev.type) {
    case 'punch':
      return at('punch');
    case 'cast': {
      const def = CARD_DEFS[ev.data?.defId];
      if (!def) return at('cast');
      if (def.type === 'counter') return at('counterspell');
      if (def.id === 'dispel' || def.id.endsWith('-dispel')) return at('dispel');
      const t = ev.data?.target?.kind;
      return at(t && t !== 'none' && t !== 'self' ? 'cast-target' : 'cast');
    }
    case 'use': {
      const traits: string[] = CARD_DEFS[ev.data?.defId]?.traits ?? [];
      return at(traits.includes('Weapon') ? 'weapon-attack' : traits.includes('Thrown Weapon') ? 'throw' : 'use-item');
    }
    case 'throw':
      return at('throw');
    case 'door': {
      // structured since wiz-war-8ew.39; older logs only have the text
      const action = ev.data?.action ?? (/holds/.test(ev.text) ? 'hold' : 'release');
      // walking through: the door swings open by itself as the wizard glides on in their walk cycle
      if (action === 'pass') return null;
      return at(action === 'release' ? 'close-door' : 'open-door');
    }
    case 'pickup':
      return at('pick-up');
    case 'drop':
      return at('drop');
    case 'damage':
      return (ev.data?.amount ?? 0) > 0 ? at(ev.data!.amount >= 4 ? 'hit-heavy' : 'hit') : null;
    case 'stun':
      return at('stunned');
    case 'evade':
      return at(/teleport/.test(ev.text) ? 'teleport-out' : 'evade');
    case 'block':
      return at('block');
    case 'heal':
      return at('heal');
    case 'transform':
      return at('transform-in');
    case 'death':
      return at('death');
    case 'win':
      return view.winner ? { playerId: view.winner, clip: 'victory' } : null;
    default:
      return null;
  }
}

/** Walking speed on the board, in squares per second; one walk cycle covers one square (style guide). */
export const WALK_SPEED = 3.5;
