// Hexes and teleportation (specs/013-malefic-curses, rulings MC-R6 to MC-R10): a hex is a permanent effect on a
// square (not a board object), triggered each time a wizard enters the square. The table maps a hex's behaviour key to
// what it does to the entering wizard, so new hexes are data plus a function, not new rules paths.
import { posKey, samePos, step } from './board.js';
import { ENTER } from './hooks.js';
import { card, m } from './msg.js';
import { rollDie, shuffle } from './rng.js';
import { damageWizard, enterSquare, isHome, objectsAt, randomDir, setEnterHook, squareEmpty } from './rules.js';
import { log } from './state.js';
import type { Dir, Effect, GameState, PlayerId, PlayerState, Pos } from './types.js';

export type HexDef = (s: GameState, p: PlayerState, hex: Effect) => void;

export const HEXES: Record<string, HexDef> = {};

/** Hexes exist only in matches with an expansion: base matches skip every hex check. */
export const hexesPossible = (s: GameState) => !!s.config.expansions?.length;

export function hexAt(s: GameState, pos: Pos): Effect | undefined {
  return s.effects.find((e) => e.data?.hex && e.target.kind === 'square' && samePos(e.target.pos, pos));
}

/** Prismatic Mist (Chaos) on a square: one effect covering several squares (`data.mist`, `data.squares`). */
export function mistAt(s: GameState, pos: Pos): Effect | undefined {
  return s.effects.find((e) => e.data?.mist && (e.data.squares as Pos[]).some((q) => samePos(q, pos)));
}

/** Marker effects that trigger on entering: hexes and Prismatic Mist. */
export const MISTS: Record<string, HexDef> = {};

/** Where a hex may go: an empty square (no wizard, object, treasure or hex), never a home base (MC-R6, MC-L2). */
export function canHexAt(s: GameState, pos: Pos): boolean {
  return squareEmpty(s, pos) && objectsAt(s, pos).length === 0 && !isHome(s, pos) && !hexAt(s, pos) && !mistAt(s, pos);
}

/** A wizard entered `p.pos`: trigger the hex there, if any (each entry triggers again: MC-R8). */
export function triggerHexes(s: GameState, p: PlayerState) {
  if (!p.alive) return;
  const hex = hexAt(s, p.pos);
  const def = hex && HEXES[hex.data.hex as string];
  if (hex && def) {
    log(s, 'hex', m('hex.triggered', { name: p.name, hex: card(hex.defId) }), p.id, { hex: hex.data.hex, pos: { ...p.pos } });
    def(s, p, hex);
  }
  const mist = p.alive ? mistAt(s, p.pos) : undefined;
  const md = mist && MISTS[mist.data.mist as string];
  if (mist && md) {
    log(s, 'hex', m('hex.triggered', { name: p.name, hex: card(mist.defId) }), p.id, { mist: mist.data.mist, pos: { ...p.pos } });
    md(s, p, mist);
  }
}
setEnterHook((s, p) => {
  if (!hexesPossible(s)) return;
  triggerHexes(s, p);
  for (const h of ENTER) if (p.alive) h(s, p);
});

const MAX_TELEPORT_CHAIN = 8;

/**
 * Teleport `n` squares in `dir` (MC-R9, MC-R10): walls, doors, objects and hexes on the way are ignored; the map wraps
 * at its edges and through portals (`step`); a square the wizard can't occupy (a Stone Block) costs 1 physical damage
 * and he goes on one more square, repeating. The end square's objects and hexes then apply.
 */
export function teleportWizard(s: GameState, p: PlayerState, dir: Dir, n: number, chain = 0) {
  if (!p.alive) return;
  const from = { ...p.pos };
  let at = { ...p.pos };
  let d = dir;
  for (let i = 0; i < n; i++) {
    const st = step(s.board, at, d);
    if (!st) break;
    at = st.to;
    d = st.dir;
  }
  for (let guard = 0; guard < 40 && objectsAt(s, at).some((o) => o.kind === 'stone-block'); guard++) {
    log(s, 'damage', m('hex.teleportBlocked', { name: p.name }), p.id);
    damageWizard(s, p.id, 1, { magical: false, sourceId: null, isAttack: false });
    if (!p.alive) return;
    const st = step(s.board, at, d);
    if (!st) break;
    at = st.to;
    d = st.dir;
  }
  p.pos = at;
  log(s, 'move', m('hex.teleported', { name: p.name, pos: posKey(at) }), p.id, { teleport: true, from, to: { ...at } });
  if (chain < MAX_TELEPORT_CHAIN) enterSquare(s, p, from);
}

/** Discard `n` cards at random from the wizard's hand (not items or maintained spells). */
export function discardRandom(s: GameState, p: PlayerState, n: number) {
  const gone = shuffle(s, [...p.hand]).slice(0, n);
  if (!gone.length) return;
  p.hand = p.hand.filter((c) => !gone.includes(c));
  s.discard.push(...gone);
  log(s, 'discard', m('hex.discards', { name: p.name, n: gone.length }), p.id);
}

let teleportChain = 0;

HEXES['hex-of-pain'] = (s, p) => {
  const n = 1 + rollDie(s);
  log(s, 'damage', m('hex.pain', { name: p.name, n }), p.id);
  damageWizard(s, p.id, n, { magical: true, sourceId: null, isAttack: false });
};

HEXES['hex-of-amnesia'] = (s, p) => discardRandom(s, p, rollDie(s));

HEXES['hex-of-lethargy'] = (s, p) => {
  const n = p.treasure ? 2 : 1;
  p.stun += n;
  log(s, 'stun', m('hex.lethargy', { name: p.name, n }), p.id);
  // on his own turn, his Move and Cast phase ends (MC-L4)
  if (s.players[s.turn.active].id === p.id && s.turn.phase === 'moveCast') s.turn.flags.endMoveCast = true;
};

HEXES['hex-of-teleportation'] = (s, p) => {
  teleportChain += 1;
  try {
    teleportWizard(s, p, randomDir(s), 3, teleportChain);
  } finally {
    teleportChain -= 1;
  }
};

/** Counter Curse on this wizard: no counter spells while it lasts (MC-L11). */
export function counterCursed(s: GameState, pid: PlayerId): boolean {
  return hexesPossible(s) && s.effects.some((e) => e.data?.noCounters === pid);
}

/** Beguile's square, while its caster may still use it (cleared by his next cast or a move: MC-L14). */
export function beguiledFrom(s: GameState, pid: PlayerId): Pos | null {
  const b = s.turn.flags.beguile as { pos: Pos; by: PlayerId } | undefined;
  return b && b.by === pid ? b.pos : null;
}
