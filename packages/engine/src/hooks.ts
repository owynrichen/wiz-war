// Expansion hooks (specs/013-malefic-curses): moments where expansion cards act inside base rules paths. Every caller
// checks `s.config.expansions` first, so base matches never run them. Each list is filled by an expansion school's
// card module when it loads.
import type { Frame, GameState, PlayerId, PlayerState, Pos } from './types.js';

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
