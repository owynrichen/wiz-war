// Expansion hooks (specs/013-malefic-curses): moments where expansion cards act inside base rules paths. Every caller
// checks `s.config.expansions` first, so base matches never run them. Each list is filled by an expansion school's
// card module when it loads.
import type { Action, BoardObject, Edge, Effect, Frame, GameState, PlayerId, PlayerState, Pos, Range, Target } from './types.js';
import type { CastCtx } from './registry.js';
import type { Text } from './msg.js';

/** After a frame resolves (Dematerialize's teleport, Yank!'s steal). */
export const AFTER_FRAME: ((s: GameState, f: Frame) => void)[] = [];
/** Damage a frame is about to deal to a wizard: return the new amount (Dematerialize halves it). */
export const BEFORE_HIT: ((s: GameState, f: Frame, pid: PlayerId, amount: number, info?: { magical: boolean }) => number)[] = [];
/** After a frame dealt damage to a wizard (Nevermind's steal). */
export const AFTER_HIT: ((s: GameState, f: Frame, pid: PlayerId, dealt: number) => void)[] = [];
/** A punch about to hit: return true when the hook replaced it (Chaos Claws). */
export const PUNCH: ((s: GameState, f: Frame, p: PlayerState, t: PlayerState) => boolean)[] = [];
/** Extra line of sight for a caster (Second Sight). */
export const SEES: ((s: GameState, casterId: PlayerId, from: Pos, to: Pos) => boolean)[] = [];
/** Added to damage a wizard takes from any source (Bone Armor: -1). */
export const DAMAGE_TAKEN: ((s: GameState, p: PlayerState) => number)[] = [];
/** A wizard entered a square (Bone Armor's spikes, Boneyard). */
export const ENTER: ((s: GameState, p: PlayerState) => void)[] = [];
/** A board object is gone, destroyed or dispelled (Boneyard shatters). */
export const OBJECT_GONE: ((s: GameState, o: BoardObject) => void)[] = [];
/** May the wizard pass this closed edge (Cloak of Shadows)? */
export const STEP_THROUGH: ((s: GameState, p: PlayerState, e: Edge) => boolean)[] = [];
/** Other squares a wizard may cast line-of-sight spells from (Skull Servant). */
export const CAST_ORIGINS: ((s: GameState, pid: PlayerId) => Pos[])[] = [];
/** Building-block steps whose code is an expansion's (createHex): the interpreter calls them (wiz-war-pjh.5). */
export const EXPANSION_STEP_RUNNERS: Record<string, (s: GameState, f: Frame, step: { do: string } & Record<string, unknown>) => void> = {};
/** Squares an expansion step may target from a square (summon: Bestial Forces' summonSquares), wiz-war-hyq5. */
export const EXPANSION_STEP_SQUARES: Record<string, (s: GameState, origin: Pos) => Pos[]> = {};
/** A building-block card's effect ended: expansion code tidies what its steps left (a summoned creature, a seam). */
export const BLOCK_EFFECT_END: ((s: GameState, effectId: string, effect?: Effect) => void)[] = [];

/** Energy of an energy card whose value is computed (`energyKind` 'totem': Spiritual Infusion). */
export const ENERGY_OF: Record<string, (s: GameState) => number> = {};
/** After a wizard's voluntary step (the Spirit of the Cat's free step). */
export const AFTER_MOVE: ((s: GameState, p: PlayerState) => void)[] = [];
/** Keep this temporary spell's energy at Time Passes (the Spirit of the Raven). */
export const KEEP_TOKENS: ((s: GameState, p: PlayerState) => boolean)[] = [];
/** A wizard entered a square on another sector than the one he came from (the Spirit of the Serpent). */
export const SECTOR_ENTER: ((s: GameState, p: PlayerState) => void)[] = [];
/** Added to a wizard's base speed (Fearsome Bite: less). */
export const SPEED: ((s: GameState, p: PlayerState) => number)[] = [];
/** A temporary spell lost an energy token at Time Passes (Regeneration heals). */
export const TOKEN_REMOVED: ((s: GameState, e: import('./types.js').Effect) => void)[] = [];
/** A frame went on the stack, before anyone responds (Treasure Lust asks its target first). */
export const FRAME_PUSHED: ((s: GameState, f: Frame) => void)[] = [];
/** The active wizard's turn begins, after Time Passes (Medusa's Gaze wears off). */
export const TURN_START: ((s: GameState, p: PlayerState) => void)[] = [];
/** Bestial Forces (Mythology): damage a wizard can't suffer (Eye of Horus: magical, Thor's Hammer: lightning). */
export const DAMAGE_IMMUNE: ((s: GameState, p: PlayerState, info: { magical: boolean; element?: string }) => boolean)[] = [];
/** Added to a wizard's hand size (Genie: +2). */
export const HAND_LIMIT: ((s: GameState, p: PlayerState) => number)[] = [];
/** A wizard's maintained spells don't count against his hand size (Ilmarinen's Astrolabe). */
export const MAINTAINED_FREE: ((s: GameState, p: PlayerState) => boolean)[] = [];
/** A wizard can't move out of his square (Medusa's Gaze). */
export const ROOTED: ((s: GameState, p: PlayerState) => boolean)[] = [];
/** A wizard at 0 life: return true when his death is put off (Phoenix Flames may still save him). */
export const DYING: ((s: GameState, p: PlayerState, killerId: PlayerId | null) => boolean)[] = [];
/** May the wizard take this treasure or relic (one relic or one treasure, BF-R17)? */
/** Fire damage dealt to a wizard or object in this square (Classic Grimoire: it burns away Wall of Shadow). */
export const FIRE_IN: ((s: GameState, pos: Pos) => void)[] = [];

/** A fist's base damage from items (Classic Grimoire's Dagger: 3); the punch uses the highest. */
export const PUNCH_DAMAGE: ((s: GameState, p: PlayerState) => number)[] = [];
/** Damage dealt to a wizard (target id) or a creature (null), after reductions (Classic Grimoire's Shadowstone). */
export const AFTER_DAMAGE: ((s: GameState, targetId: PlayerId | null, dealt: number, info: { magical: boolean; sourceId: PlayerId | null }) => void)[] = [];

export const CARRY_BLOCKED: ((s: GameState, p: PlayerState, what: 'treasure' | 'relic') => boolean)[] = [];

/** How a sector move (Rotate Sector; later Swap Sectors and Trade Lairs, specs/019) carries squares: which squares
 * move, where each lands and how a facing turns with it. */
export interface SquareMove {
  moves: (p: Pos) => boolean;
  to: (p: Pos) => Pos;
  dir: (d: import('./types.js').Dir) => import('./types.js').Dir;
}
/** Squares moved with their sector, after the base pieces (wizards, objects, treasures, homes) moved: expansion pieces
 * on them move too (creatures, hexes, Prismatic Mist). wiz-war-g57v */
export const SQUARES_MOVED: ((s: GameState, mv: SquareMove) => void)[] = [];

/** Creatures (Bestial Forces, specs/014-bestial-forces/creatures-design.md): their rules live in the expansion code
 * (creatures.ts) and plug in here. Callers check `s.creatures` or `s.config.expansions` first. */
export const CREATURE_RULES: {
  /** handle a creature action (activateCreature, creatureMove, creatureAttack, creatureTreasure, endActivation) */
  act?: (s: GameState, p: PlayerState, a: Action) => void;
  /** legal creature actions for the active player (inside an activation: all of them) */
  legal?: (s: GameState, pid: PlayerId) => { action: Action; label: Text; kind: string; cardId?: string }[];
  /** the active player's turn begins (creature stun, per-turn flags) */
  startTurn?: (s: GameState, p: PlayerState) => void;
  /** creatures a spell may target */
  targets?: (ctx: CastCtx, range: Range, opts: { attack?: boolean; own?: boolean }) => Target[];
  /** damage a creature from a frame; returns damage dealt */
  hit?: (s: GameState, f: Frame, creatureId: string, amount: number, opts: { magical?: boolean; element?: string; unevadable?: boolean }) => number;
  /** creatures a wizard may punch */
  punchTargets?: (s: GameState, p: PlayerState) => Target[];
  /** a cast through a creature (Genie, creature attack spells): its square and whether the cast is allowed */
  castVia?: (s: GameState, pid: PlayerId, creatureId: string, cardId: string) => Pos | null;
  /** the cast through a creature was committed (uses its attack) */
  committedVia?: (s: GameState) => void;
  /** resolve a creature's printed attack frame (kind 'creature') */
  resolve?: (s: GameState, f: Frame) => void;
  /** a creature's name, its square, damage to it (non-attack), whether a square has no creature */
  label?: (s: GameState, creatureId: string) => Text;
  pos?: (s: GameState, creatureId: string) => Pos | null;
  damage?: (s: GameState, creatureId: string, amount: number, info: { magical: boolean; element?: string; sourceId: PlayerId | null }) => number;
  /** push a creature one square (Classic Grimoire's Wall of Water); false when it can't move */
  push?: (s: GameState, creatureId: string, dir: import('./types.js').Dir, opts: { noDoors?: boolean }) => boolean;
  /** put a creature on a square, as a teleport (Classic Grimoire's Teleport Foe) */
  place?: (s: GameState, creatureId: string, pos: Pos) => void;
  squareFree?: (s: GameState, pos: Pos) => boolean;
  /** the frame is a creature's (its attack, or a spell cast through it) and the creature has Strength */
  strong?: (s: GameState, f: Frame) => boolean;
  /** the acting creature's moves and printed attacks, without labels or casts (the AI's quick plan) */
  planOptions?: (s: GameState) => { moves: { action: Action; to: Pos }[]; attacks: Action[] };
  /** a creature in Big Man Form fills this square: no one may enter it or see past it */
  bigAt?: (s: GameState, pos: Pos) => boolean;
  /** a wizard entered a square (Minotaur) */
  entered?: (s: GameState, p: PlayerState) => void;
} = {};

/** The order the expansion code's hooks run in: the order Node loads it (expansions/index.ts), whichever order the
 * client loads the schools in (wiz-war-pjh.5), so a client and the server always run a match's hooks alike. */
const HOOK_ORDER = ['Hexcraft', 'Chaos', 'Necromancy', 'creatures', 'Mythology', 'Totem', 'Draconic', 'Grimoire'];
const HOOK_RANK = new WeakMap<object, number>();
/** Add an expansion school's hook to a list, in the schools' fixed order. */
export function addHook<T extends object>(list: T[], school: (typeof HOOK_ORDER)[number], fn: T): void {
  const rank = HOOK_ORDER.indexOf(school);
  if (rank < 0) throw new Error(`unknown hook owner ${school}`);
  HOOK_RANK.set(fn, rank);
  let at = list.length;
  while (at > 0 && (HOOK_RANK.get(list[at - 1]) ?? -1) > rank) at--;
  list.splice(at, 0, fn);
}
