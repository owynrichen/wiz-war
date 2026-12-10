// Expansion hooks (specs/013-malefic-curses): moments where expansion cards act inside base rules paths. Every caller
// checks `s.config.expansions` first, so base matches never run them. Each list is filled by an expansion school's
// card module when it loads.
import type { BoardObject, Edge, Frame, GameState, PlayerId, PlayerState, Pos } from './types.js';

/** After a frame resolves (Dematerialize's teleport, Yank!'s steal). */
export const AFTER_FRAME: ((s: GameState, f: Frame) => void)[] = [];
/** Damage a frame is about to deal to a wizard: return the new amount (Dematerialize halves it). */
export const BEFORE_HIT: ((s: GameState, f: Frame, pid: PlayerId, amount: number) => number)[] = [];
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
