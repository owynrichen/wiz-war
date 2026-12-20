import { DELTA, edgeBlocksLos, edgeKeyOf, edgeSquares, getEdge, hasLos, isAdjacentSquare, OPPOSITE, onBoard, posKey, samePos, step } from './board.js';
import { losLimit, withinSight } from './globals.js';
import { hasStatus, statusEffects } from './statuses.js';
import { formMods, itemStat } from './modifiers.js';
import { AFTER_DAMAGE, CREATURE_RULES, FIRE_IN, SPEED, SECTOR_ENTER, DAMAGE_IMMUNE, DAMAGE_TAKEN, DYING, HAND_LIMIT, MAINTAINED_FREE, OBJECT_GONE, STEP_THROUGH } from './hooks.js';
import { card, english, m, objectMsg } from './msg.js';
import { implKey, implFor } from './registry.js';
import { rollDie } from './rng.js';
import { stepCue } from './cues.js';
import { BASE_SPEED, cardDef, cardName, HAND_LIMIT as HAND_LIMIT_BASE, log, MAX_LIFE, newId, player } from './state.js';
import type { BoardObject, Dir, Edge, Effect, Frame, GameState, PlayerId, PlayerState, Pos, Target } from './types.js';

// ---------------------------------------------------------------------------
// Basic queries
// ---------------------------------------------------------------------------

export function alivePlayers(s: GameState): PlayerState[] {
  return s.players.filter((p) => p.alive);
}

export function keyOfCard(s: GameState, cardId: string): string {
  return implKey(s.cards[cardId].defId);
}

export function hasItem(s: GameState, p: PlayerState, key: string): boolean {
  return p.items.some((c) => keyOfCard(s, c) === key);
}

export function countItemsWithTrait(s: GameState, p: PlayerState, trait: string): number {
  return p.items.filter((c) => cardDef(s, c).traits.includes(trait)).length;
}

export function effectKey(e: Effect): string {
  // a building-block card's status (custom/blocks.ts) uses the rules of the effect it names
  return e.data?.status ?? implKey(e.defId);
}

/** Effects whose target is the given wizard. */
export function effectsOn(s: GameState, pid: PlayerId, key?: string): Effect[] {
  return s.effects.filter((e) => e.target.kind === 'wizard' && e.target.playerId === pid && (!key || effectKey(e) === key));
}

export function globalEffect(s: GameState, key: string): Effect | undefined {
  return s.effects.find((e) => effectKey(e) === key);
}

export function form(s: GameState, p: PlayerState): string | null {
  if (!p.transformation) return null;
  const e = s.effects.find((x) => x.id === p.transformation);
  return e ? effectKey(e) : null;
}

export function baseSpeed(s: GameState, p: PlayerState): number {
  // Curse of Ice (Malefic Curses): base speed 2 while it lasts
  if (s.config.expansions && effectsOn(s, p.id, 'curse-of-ice').length) return 2;
  const extra = s.config.expansions ? SPEED.reduce((n, h) => n + h(s, p), 0) : 0;
  const v = (formMods(s, p).speed ?? BASE_SPEED) + itemStat(s, p, 'speed') + extra;
  return s.config.expansions ? Math.max(0, v) : v;
}

export function handLimit(s: GameState, p: PlayerState): number {
  const extra = s.config.expansions ? HAND_LIMIT.reduce((n, h) => n + h(s, p), 0) : 0;
  return HAND_LIMIT_BASE + itemStat(s, p, 'handLimit') + extra;
}

export function maintainedBy(s: GameState, pid: PlayerId): Effect[] {
  return s.effects.filter((e) => e.casterId === pid && e.maintained);
}

export function handCount(s: GameState, p: PlayerState): number {
  const itemsCount = effectsOn(s, p.id, 'extra-arms').length ? 0 : p.items.length;
  const maintained = s.options?.unclutteredMinds || (s.config.expansions && MAINTAINED_FREE.some((h) => h(s, p))) ? 0 : maintainedBy(s, p.id).length;
  return p.hand.length + maintained + itemsCount;
}

export function victoryPoints(s: GameState, p: PlayerState): number {
  const home = s.board.homes[p.id];
  const stolen = s.treasures.filter((t) => t.ownerId !== p.id && !t.carriedBy && t.pos && samePos(t.pos, home)).length;
  return (s.options?.treasureHunters ? 0 : p.killVP) + stolen;
}

/** Deadly Treasures: a wizard whose two treasures both lie in enemy home bases dies (no VP). */
export function checkDeadlyTreasures(s: GameState) {
  if (!s.options?.deadlyTreasures) return;
  for (const p of s.players) {
    if (!p.alive) continue;
    const mine = s.treasures.filter((t) => t.ownerId === p.id);
    const lost = mine.filter((t) => !t.carriedBy && t.pos && Object.entries(s.board.homes).some(([pid, h]) => pid !== p.id && samePos(h, t.pos!)));
    if (mine.length && lost.length === mine.length) {
      log(s, 'death', m('log.deadlyTreasures', { name: p.name }), p.id);
      killWizard(s, p.id, null);
    }
  }
}

export function wizardsAt(s: GameState, pos: Pos): PlayerState[] {
  return s.players.filter((p) => p.alive && samePos(p.pos, pos));
}

export function objectsAt(s: GameState, pos: Pos): BoardObject[] {
  return s.objects.filter((o) => samePos(o.pos, pos));
}

export function treasuresAt(s: GameState, pos: Pos) {
  return s.treasures.filter((t) => !t.carriedBy && t.pos && samePos(t.pos, pos));
}

// boneyard: Necromancy (Malefic Curses); only expansion matches create one
export const LOS_BLOCKING_OBJECTS = new Set(['rosebush', 'thornbush', 'stone-block', 'dust-cloud', 'boneyard']);
export const MOVE_BLOCKING_OBJECTS = new Set(['stone-block']);

export function isHome(s: GameState, pos: Pos): boolean {
  return Object.values(s.board.homes).some((h) => samePos(h, pos));
}

export function squareEmpty(s: GameState, pos: Pos): boolean {
  return onBoard(s.board, pos) && objectsAt(s, pos).filter((o) => o.kind !== 'trap').length === 0 && treasuresAt(s, pos).length === 0 && wizardsAt(s, pos).length === 0;
}

/** Square valid for a Creation (empty, not a home base). */
export function canCreateAt(s: GameState, pos: Pos): boolean {
  return squareEmpty(s, pos) && !isHome(s, pos) && objectsAt(s, pos).length === 0;
}

function isBigMan(s: GameState, p: PlayerState) {
  return form(s, p) === 'big-man-form';
}

export function squareBlocksLos(s: GameState, pos: Pos): boolean {
  if (objectsAt(s, pos).some((o) => LOS_BLOCKING_OBJECTS.has(o.kind))) return true;
  return wizardsAt(s, pos).some((p) => isBigMan(s, p)) || (!!s.creatures?.length && !!CREATURE_RULES.bigAt?.(s, pos));
}

export interface SeeOptions {
  /** ignore up to one wall/door (Visionstone) */
  throughOneWall?: boolean;
}

/** Can a wizard standing at `from` see square `to`? */
export function canSee(s: GameState, from: Pos, to: Pos, opts: SeeOptions = {}): boolean {
  if (samePos(from, to)) return true;
  const limit = losLimit(s);
  if (limit !== null && !withinSight(s.board, from, to, limit)) return false;
  if (objectsAt(s, from).some((o) => o.kind === 'dust-cloud')) return false;
  if (objectsAt(s, to).some((o) => o.kind === 'dust-cloud')) {
    // the dust cloud itself is visible but not things inside it; we treat its square as seeable
  }
  const squareBlocks = (p: Pos) => squareBlocksLos(s, p);
  // Visionstone: only an edge that blocked one of the lines tried can be the one wall seen through, so retry with
  // each of those ignored rather than every edge on the board (that took over a second per action, wiz-war-pfmr)
  const hit: Edge[] = [];
  const edgeBlocks = opts.throughOneWall
    ? (x: Edge) => {
        const b = edgeBlocksLos(x);
        if (b && !hit.includes(x)) hit.push(x);
        return b;
      }
    : undefined;
  if (hasLos(s.board, from, to, { squareBlocks, edgeBlocks })) return true;
  for (const e of hit) {
    if (e.kind === 'open' || e.outer) continue;
    if (hasLos(s.board, from, to, { squareBlocks, edgeBlocks: (x) => edgeBlocksLos(x) && x.key !== e.key })) return true;
  }
  return false;
}

/** Can a wizard at `from` see edge `key` (target walls/doors/border lines)? */
export function canSeeEdge(s: GameState, from: Pos, key: string): boolean {
  const [a, b] = edgeSquares(key);
  const sides = [a, b].filter((p) => onBoard(s.board, p));
  // seeing a border line: need LOS to one adjacent square without crossing that edge itself
  return sides.some((p) => {
    if (samePos(p, from)) return true;
    const limit = losLimit(s);
    if (limit !== null && !withinSight(s.board, from, p, limit)) return false;
    return (
      hasLos(s.board, from, p, {
        squareBlocks: (q) => squareBlocksLos(s, q) && !samePos(q, p),
        edgeBlocks: (x) => edgeBlocksLos(x) && x.key !== key,
      }) && !crossesEdge(from, p, key)
    );
  });
}

function crossesEdge(from: Pos, to: Pos, key: string): boolean {
  const [a, b] = edgeSquares(key);
  return (samePos(from, a) && samePos(to, b)) || (samePos(from, b) && samePos(to, a));
}

// ---------------------------------------------------------------------------
// Doors & movement
// ---------------------------------------------------------------------------

export function doorUnlockedFor(s: GameState, e: Edge, pid: PlayerId): boolean {
  if (e.sealed) return false;
  if (e.heldBy || e.unlocked) return true;
  if (e.homeOf === pid) return true;
  // Stryker disable next-line all: the fallback array is thrown away, whatever it holds
  const unlocked: string[] = s.turn.flags.unlocked ?? [];
  return unlocked.includes(e.key);
}

export interface MoveCheck {
  ok: boolean;
  to?: Pos;
  edges?: string[];
  reason?: string;
}

export function checkStep(s: GameState, p: PlayerState, dir: Dir, opts: { ignoreWalls?: boolean; noDoors?: boolean } = {}): MoveCheck {
  const st = step(s.board, p.pos, dir);
  if (!st) return { ok: false, reason: 'edge of board' };
  const f = form(s, p);
  const mist = f === 'mist-body';
  const slime = f === 'slime-form';
  for (const k of st.edges) {
    const e = getEdge(s.board, k);
    // Stryker disable next-line all: an open edge falls through every check below, so skipping it is only a shortcut
    if (!e || e.kind === 'open') continue;
    if (opts.ignoreWalls) {
      if (e.outer) return { ok: false, reason: 'outer wall' };
      continue;
    }
    if (s.config.expansions && !e.outer && STEP_THROUGH.some((h) => h(s, p, e))) continue;
    if (e.kind === 'wall') return { ok: false, reason: 'wall' };
    // Stryker disable next-line all: a wall has returned above and an open edge was skipped, so only doors reach here
    if (e.kind === 'door') {
      if (opts.noDoors && form(s, p) !== 'mist-body') return { ok: false, reason: 'closed door' };
      if (doorUnlockedFor(s, e, p.id)) continue;
      if ((mist || slime) && !e.sealed) continue;
      if (mist) continue;
      return { ok: false, reason: 'locked door' };
    }
  }
  if (objectsAt(s, st.to).some((o) => MOVE_BLOCKING_OBJECTS.has(o.kind))) return { ok: false, reason: 'blocked' };
  if (s.creatures?.length && CREATURE_RULES.bigAt?.(s, st.to)) return { ok: false, reason: 'big man' };
  const others = wizardsAt(s, st.to).filter((w) => w.id !== p.id);
  if (others.some((w) => isBigMan(s, w)) && !mist) return { ok: false, reason: 'big man' };
  if (isBigMan(s, p) && others.length) {
    // big man pushes everyone in front of him down the corridor; they need somewhere to go
    for (const o of others) {
      if (!pushDirs(s, o, dir).length) return { ok: false, reason: 'cannot push' };
    }
  }
  return { ok: true, to: st.to, edges: st.edges };
}

export interface MoveOptions {
  /** wizard is moved by an effect, not voluntarily */
  forced?: boolean;
  ignoreWalls?: boolean;
  /** skip enter-square triggers (e.g. intermediate windrider squares) */
  skipEnter?: boolean;
  /** cannot open doors (moved by Featherweight / knockback) */
  noDoors?: boolean;
}

/** Move a wizard one step. Returns true if it moved. Applies crossing/entering effects. */
export function moveOne(s: GameState, p: PlayerState, dir: Dir, opts: MoveOptions = {}): boolean {
  const chk = checkStep(s, p, dir, { ignoreWalls: opts.ignoreWalls, noDoors: opts.noDoors });
  if (!chk.ok || !chk.to) return false;
  const from = p.pos;
  // big man pushes: onward if that's the only way, otherwise the pushed wizard chooses
  if (isBigMan(s, p)) {
    for (const o of wizardsAt(s, chk.to).filter((w) => w.id !== p.id)) {
      const ways = pushDirs(s, o, dir);
      if (ways.length === 1) moveOne(s, o, ways[0], { forced: true });
      else if (ways.length > 1)
        s.pending.push({
          kind: 'choice',
          playerId: o.id,
          prompt: english(m('prompt.bigManShove', { name: p.name })),
          promptMsg: m('prompt.bigManShove', { name: p.name }),
          options: ways.map((d) => dirOption(s, o.pos, d, 'option.go')),
          handler: 'pushed',
          data: {},
        });
    }
  }
  // slime dropping treasure through closed door
  for (const k of chk.edges!) {
    const e = getEdge(s.board, k);
    if (e && e.kind === 'door' && !doorUnlockedFor(s, e, p.id) && form(s, p) === 'slime-form' && p.treasure) {
      dropTreasure(s, p);
    }
  }
  p.pos = { ...chk.to };
  // a wizard walking through a closed door opens it as they pass (the client animates it from this data)
  for (const k of chk.edges!) {
    const e = getEdge(s.board, k);
    if (e?.kind === 'door' && !e.heldBy && !e.sealed && !opts.ignoreWalls && form(s, p) !== 'mist-body')
      log(s, 'door', m('log.passesDoor', { name: p.name }), p.id, { key: k, action: 'pass', from, to: { ...chk.to } });
  }
  // relock doors that were passed
  const unlocked: string[] = s.turn.flags.unlocked ?? [];
  for (const k of chk.edges!) {
    const i = unlocked.indexOf(k);
    if (i >= 0) unlocked.splice(i, 1);
  }
  // treasure carried moves with wizard (pos tracked via carriedBy)
  // Wall of Fire crossing
  for (const k of chk.edges!) {
    const e = getEdge(s.board, k);
    if (e?.overlay === 'fire' && form(s, p) !== 'mist-body') {
      log(s, 'damage', m('log.wallOfFire', { name: p.name }), p.id);
      damageWizard(s, p.id, 4, { magical: true, element: 'fire', sourceId: null, isAttack: false });
      if (!p.alive) return true;
    }
  }
  if (!opts.skipEnter) enterSquare(s, p, from);
  return true;
}

/** Effects of a wizard entering its current square. */
/** Expansion squares (hexes.ts) react to a wizard entering; base matches never set anything off here. */
let enterHook: ((s: GameState, p: PlayerState) => void) | null = null;
export function setEnterHook(h: typeof enterHook) {
  enterHook = h;
}

export function enterSquare(s: GameState, p: PlayerState, _from: Pos) {
  if (!p.alive) return;
  if (s.config.expansions && SECTOR_ENTER.length && s.board.squares[posKey(_from)]?.sector !== s.board.squares[posKey(p.pos)]?.sector) for (const h of SECTOR_ENTER) if (p.alive) h(s, p);
  if (!p.alive) return;
  const f = form(s, p);
  const here = p.pos;
  if (f !== 'mist-body') {
    for (const o of objectsAt(s, here)) {
      if (!p.alive) return;
      if (o.kind === 'rosebush') {
        log(s, 'damage', m('log.rosebush', { name: p.name }), p.id);
        damageWizard(s, p.id, 3, { magical: false, sourceId: null, isAttack: false });
      } else if (o.kind === 'thornbush') {
        log(s, 'damage', m('log.thornbush', { name: p.name }), p.id);
        damageWizard(s, p.id, 1, { magical: false, sourceId: null, isAttack: false });
        if (p.alive) {
          p.stun += 1;
          if (s.players[s.turn.active].id === p.id && s.turn.phase === 'moveCast') s.turn.flags.endMoveCast = true;
        }
      } else if (o.kind === 'tacks') {
        log(s, 'damage', m('log.tacks', { name: p.name }), p.id);
        damageWizard(s, p.id, 3, { magical: false, sourceId: null, isAttack: false });
      } else if (o.kind === 'trap' && o.ownerId !== p.id) {
        triggerTrap(s, p, o);
      }
    }
  }
  if (!p.alive) return;
  // Disease: carrier deals damage to others in the square
  for (const e of effectsOn(s, p.id, 'disease')) {
    const hit: string[] = (e.data.hitTurn === s.turn.number ? e.data.hit : []) ?? [];
    for (const o of wizardsAt(s, here)) {
      if (o.id === p.id || hit.includes(o.id)) continue;
      hit.push(o.id);
      log(s, 'damage', m('log.disease', { name: p.name, other: o.name }), o.id);
      damageWizard(s, o.id, 3, { magical: false, sourceId: p.id, isAttack: false });
    }
    // creatures in the square too (Bestial Forces)
    if (s.creatures?.length)
      for (const c of s.creatures.filter((x) => samePos(x.pos, here))) {
        if (hit.includes(c.id)) continue;
        hit.push(c.id);
        CREATURE_RULES.damage?.(s, c.id, 3, { magical: false, sourceId: p.id });
      }
    e.data.hit = hit;
    e.data.hitTurn = s.turn.number;
  }
  if (f === 'slime-form') {
    for (const o of wizardsAt(s, here)) {
      if (o.id === p.id) continue;
      log(s, 'damage', m('log.slime', { name: p.name, other: o.name }), o.id);
      damageWizard(s, o.id, 1, { magical: false, sourceId: p.id, isAttack: false });
    }
  }
  if (enterHook && p.alive) enterHook(s, p);
  if (s.creatures?.length && p.alive) CREATURE_RULES.entered?.(s, p);
}

function triggerTrap(s: GameState, p: PlayerState, trap: BoardObject) {
  const effectId = trap.effectId!;
  if (trap.data?.real) {
    // which token, and that it was real (public now: the client springs that token's trap)
    log(s, 'trap', m('log.boobyTrap', { name: p.name }), p.id, { objectId: trap.id, real: true });
    endEffect(s, effectId, 'spent');
    damageWizard(s, p.id, 4, { magical: true, sourceId: null, isAttack: false });
  } else {
    log(s, 'trap', m('log.blankTrap', { name: p.name }), p.id, { objectId: trap.id, real: false });
    s.objects = s.objects.filter((o) => o.id !== trap.id);
  }
}

/** Random direction from the die (1=N, 2=E, 3=S, 4=W). */
export function randomDir(s: GameState): Dir {
  return (['N', 'E', 'S', 'W'] as Dir[])[rollDie(s, { roller: null, purpose: 'random-direction' }) - 1];
}

// ---------------------------------------------------------------------------
// Items, treasures
// ---------------------------------------------------------------------------

export function dropTreasure(s: GameState, p: PlayerState) {
  if (!p.treasure) return;
  const t = s.treasures.find((x) => x.id === p.treasure)!;
  t.carriedBy = null;
  t.pos = { ...p.pos };
  p.treasure = null;
  log(s, 'drop', m('log.dropTreasure', { name: p.name, colour: m('colour', { c: player(s, t.ownerId).color }) }), p.id);
}

export function dropItem(s: GameState, p: PlayerState, cardId: string, at?: Pos) {
  const i = p.items.indexOf(cardId);
  if (i < 0) return;
  p.items.splice(i, 1);
  const pos = at ?? p.pos;
  const key = keyOfCard(s, cardId);
  s.objects.push({
    id: newId(s, 'o'),
    kind: key === 'handful-of-tacks' ? 'tacks' : 'item',
    pos: { ...pos },
    cardId,
    cracks: 0,
  });
  log(s, 'drop', m('log.drop', { name: p.name, card: card(s.cards[cardId].defId) }), p.id);
  implFor(s.cards[cardId].defId)?.onLose?.(s, p.id, cardId);
}

/** Put an item card into a player's possession. */
export function gainItem(s: GameState, p: PlayerState, cardId: string, firstTime: boolean) {
  p.items.push(cardId);
  implFor(s.cards[cardId].defId)?.onAcquire?.(s, p.id, cardId, firstTime);
}

export function loseItemToDiscard(s: GameState, p: PlayerState, cardId: string) {
  const i = p.items.indexOf(cardId);
  if (i < 0) return;
  p.items.splice(i, 1);
  s.discard.push(cardId);
  implFor(s.cards[cardId].defId)?.onLose?.(s, p.id, cardId);
}

// ---------------------------------------------------------------------------
// Damage
// ---------------------------------------------------------------------------

export interface DamageInfo {
  magical: boolean;
  element?: 'fire' | 'water' | 'lightning';
  sourceId: PlayerId | null;
  isAttack: boolean;
  /** source location (for Fire Cloak / Featherweight) */
  sourcePos?: Pos;
  /** cannot be converted (Featherweight remainder etc.) */
  raw?: boolean;
  /** cannot be increased or reduced by any other means (Siren Song, Zeus' Fury) */
  exact?: boolean;
  /** the damage comes from this creature's attack (Pain Link and Fire Cloak strike back at it) */
  sourceCreature?: string;
}

export function damageWizard(s: GameState, pid: PlayerId, amount: number, info: DamageInfo): number {
  const p = player(s, pid);
  if (!p.alive || amount <= 0) return 0;
  if (info.element === 'fire' && s.config.expansions) for (const h of FIRE_IN) h(s, p.pos);
  let dmg = amount;
  if (s.config.expansions && DAMAGE_IMMUNE.some((h) => h(s, p, info))) {
    log(s, 'damage', m('log.shrugsOff', { name: p.name }), pid);
    return 0;
  }
  if (!info.exact) dmg += (formMods(s, p).damageTaken ?? 0) + itemStat(s, p, 'damageTaken');
  if (s.config.expansions && !info.exact) for (const h of DAMAGE_TAKEN) dmg += h(s, p);
  // a player-made card's toughen step (custom/interpret.ts): only such effects carry data.reduce
  if (!info.exact) for (const e of s.effects) if (e.data?.reduce && e.target.kind === 'wizard' && e.target.playerId === pid) dmg -= e.data.reduce as number;
  if (dmg <= 0) {
    log(s, 'damage', m('log.shrugsOff', { name: p.name }), pid);
    return 0;
  }
  // Featherweight: damage becomes knockback
  if (!info.raw && !info.exact && hasStatus(s, pid, 'featherweight')) {
    const src = info.sourcePos ?? (info.sourceId ? player(s, info.sourceId).pos : null);
    let dir: Dir | null = null;
    if (src && !samePos(src, p.pos)) {
      const dx = p.pos.x - src.x;
      const dy = p.pos.y - src.y;
      dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
    }
    log(s, 'featherweight', m('log.featherweight', { name: p.name }), pid);
    const r = featherMove(s, pid, dmg, dir, info);
    if (r.deferred || r.left <= 0 || !p.alive) return 0;
    dmg = r.left;
  }
  const floor = s.minLife?.[pid];
  if (floor !== undefined) {
    dmg = Math.min(dmg, p.life - floor);
    if (dmg <= 0) {
      log(s, 'damage', m('log.shrugsOff', { name: p.name }), pid);
      return 0;
    }
  }
  p.life -= dmg;
  if (s.config.expansions) for (const h of AFTER_DAMAGE) h(s, pid, dmg, info);
  // a player-made item's lifesteal (as Shadowstone): physical damage its carrier deals heals them as much
  if (!info.magical && info.sourceId && info.sourceId !== pid) {
    const src = player(s, info.sourceId);
    if (src.alive && itemStat(s, src, 'lifesteal') > 0) {
      healWizard(s, src.id, dmg);
      log(s, 'heal', m('custom.lifesteal', { name: src.name, n: dmg }), src.id);
    }
  }
  log(s, 'damage', m('log.suffers', { name: p.name, n: dmg, magical: info.magical ? 'yes' : 'no', element: info.element || 'none', life: Math.max(p.life, 0) }), pid, { amount: dmg });

  // Pain Link
  if (info.isAttack && info.sourceCreature) {
    for (const e of statusEffects(s, pid, 'painLink')) {
      void e;
      CREATURE_RULES.damage?.(s, info.sourceCreature, dmg, { magical: true, sourceId: null });
    }
  } else if (info.isAttack && info.sourceId && info.sourceId !== pid) {
    for (const e of statusEffects(s, pid, 'painLink')) {
      void e;
      const src = player(s, info.sourceId);
      if (src.alive) {
        log(s, 'damage', m('log.painLink', { name: src.name }), src.id);
        damageWizard(s, src.id, dmg, { magical: true, sourceId: null, isAttack: false });
      }
    }
  }
  if (p.life <= 0) {
    killWizard(s, pid, info.isAttack ? info.sourceId : null);
    return dmg;
  }
  if (info.element === 'fire') destroyMagicStones(s, p);
  if (info.element === 'water') {
    for (const c of [...p.items])
      if (keyOfCard(s, c) === 'fire-cloak') {
        log(s, 'item', m('log.fireCloakOut', { name: p.name }), pid);
        loseItemToDiscard(s, p, c);
      }
  }
  // Fire Cloak retaliation
  if (info.sourceCreature && info.element !== 'water') {
    const cloaks = p.items.filter((c) => keyOfCard(s, c) === 'fire-cloak').length;
    const at = CREATURE_RULES.pos?.(s, info.sourceCreature);
    if (cloaks && at && (isAdjacentSquare(s.board, at, p.pos) || samePos(at, p.pos))) CREATURE_RULES.damage?.(s, info.sourceCreature, 2 * cloaks, { magical: true, element: 'fire', sourceId: null });
  } else if (info.sourceId && info.sourceId !== pid && info.element !== 'water') {
    const src = player(s, info.sourceId);
    const cloaks = p.items.filter((c) => keyOfCard(s, c) === 'fire-cloak').length;
    if (cloaks && src.alive && isAdjacentSquare(s.board, src.pos, p.pos)) {
      log(s, 'damage', m('log.fireCloakBurns', { name: p.name, other: src.name }), src.id);
      damageWizard(s, src.id, 2 * cloaks, { magical: true, element: 'fire', sourceId: null, isAttack: false });
    }
  }
  return dmg;
}

/** Doors this wizard could open right now (home sector, unlocked this turn, or already held by them). */
export function canHoldDoor(s: GameState, p: PlayerState, e: Edge): boolean {
  if (e.kind !== 'door' || e.sealed || !p.alive) return false;
  const [a, b] = edgeSquares(e.key);
  if (!samePos(a, p.pos) && !samePos(b, p.pos)) return false;
  return e.heldBy === p.id || e.homeOf === p.id || (s.turn.flags.unlocked ?? []).includes(e.key);
}

/** Doors close as soon as their holder is no longer next to them or is killed. */
export function closeAbandonedDoors(s: GameState) {
  for (const e of Object.values(s.board.edges)) {
    if (!e.heldBy) continue;
    const h = s.players.find((p) => p.id === e.heldBy);
    const [a, b] = edgeSquares(e.key);
    if (!h || !h.alive || (!samePos(a, h.pos) && !samePos(b, h.pos))) {
      delete e.heldBy;
      log(s, 'door', m('log.doorLocks'), h?.id, { key: e.key, action: 'release' });
    }
  }
}

/** A one-square choice of direction, labelled by where it lands rather than by compass (wiz-war-3e3.15). */
function dirOption(s: GameState, from: Pos, d: Dir, key: 'option.go' | 'option.float') {
  const cue = stepCue(s, from, d);
  const to = cue.path[0] ?? from;
  const msg = m(key, { dir: d, row: to.y + 1, col: to.x + 1 });
  return { id: d, label: english(msg), msg, cue };
}

export const DIR_WORD: Record<Dir, string> = { N: 'north', E: 'east', S: 'south', W: 'west' };

/**
 * Move a Featherweight wizard up to `remaining` squares, continuing in `last` where that is the only way.
 * Where there is more than one way to go (an intersection), the wizard chooses: a choice is queued and
 * the movement resumes in the 'featherweight' handler. Returns squares left unmoved when blocked.
 */
export function featherMove(s: GameState, pid: PlayerId, remaining: number, last: Dir | null, info: DamageInfo): { left: number; deferred: boolean } {
  const p = player(s, pid);
  while (remaining > 0 && p.alive) {
    const dirs = last ? [last, ...(['N', 'E', 'S', 'W'] as Dir[]).filter((d) => d !== last && d !== OPPOSITE[last!])] : (['N', 'E', 'S', 'W'] as Dir[]);
    const open = dirs.filter((d) => checkStep(s, p, d, { noDoors: true }).ok);
    if (!open.length) break;
    if (open.length > 1) {
      s.pending.push({
        kind: 'choice',
        playerId: pid,
        prompt: english(m('prompt.featherweight', { n: remaining })),
        promptMsg: m('prompt.featherweight', { n: remaining }),
        options: open.map((d) => dirOption(s, p.pos, d, 'option.float')),
        handler: 'featherweight',
        data: { remaining, info },
      });
      return { left: remaining, deferred: true };
    }
    const st = step(s.board, p.pos, open[0]);
    moveOne(s, p, open[0], { forced: true, noDoors: true });
    last = st?.dir ?? open[0];
    remaining--;
  }
  return { left: remaining, deferred: false };
}

/** Directions a wizard pushed by a Big Man moving `dir` may go: onward or to the side, never back. */
export function pushDirs(s: GameState, w: PlayerState, dir: Dir): Dir[] {
  return (['N', 'E', 'S', 'W'] as Dir[]).filter((d) => d !== OPPOSITE[dir] && checkStep(s, w, d).ok);
}

export function healWizard(s: GameState, pid: PlayerId, amount: number) {
  const p = player(s, pid);
  if (!p.alive) return;
  p.life = Math.min(MAX_LIFE, p.life + amount);
}

export function destroyMagicStones(s: GameState, p: PlayerState) {
  const stones = p.items.filter((c) => cardDef(s, c).traits.includes('Magic Stone'));
  if (!stones.length) return;
  let boom = 0;
  for (const c of stones) {
    if (keyOfCard(s, c) === 'boomstone') boom++;
    loseItemToDiscard(s, p, c);
  }
  log(s, 'item', m('log.magicStonesShatter', { name: p.name }), p.id);
  for (let i = 0; i < boom && p.alive; i++) {
    log(s, 'damage', m('log.boomstone'), p.id);
    damageWizard(s, p.id, 4, { magical: true, element: 'fire', sourceId: null, isAttack: false });
  }
}

export function killWizard(s: GameState, pid: PlayerId, killerId: PlayerId | null) {
  const p = player(s, pid);
  if (!p.alive) return;
  if (s.config.expansions && DYING.some((h) => h(s, p, killerId))) return;
  p.alive = false;
  p.life = Math.min(p.life, 0);
  p.eliminatedBy = killerId;
  log(s, 'death', killerId ? m('log.slainBy', { name: p.name, killer: player(s, killerId).name }) : m('log.slain', { name: p.name }), pid);
  // drop items & treasure where he died
  if (p.treasure) dropTreasure(s, p);
  for (const c of [...p.items]) dropItem(s, p, c);
  // end maintained spells and spells affecting him
  for (const e of [...s.effects]) {
    if (e.casterId === pid) endEffect(s, e.id, 'caster died');
    else if (e.target.kind === 'wizard' && e.target.playerId === pid) endEffect(s, e.id, 'target died');
  }
  // hand
  if (killerId && killerId !== pid) {
    const k = player(s, killerId);
    k.killVP += 1;
    k.hand.push(...p.hand);
    p.hand = [];
    requireHandLimit(s, k);
  } else {
    s.discard.push(...p.hand);
    p.hand = [];
  }
  p.stun = 0;
}

/** Queue a discard-to-limit decision if a player is over the hand limit. */
export function requireHandLimit(s: GameState, p: PlayerState) {
  if (!p.alive) return;
  const over = handCount(s, p) - handLimit(s, p);
  if (over > 0 && !s.pending.some((d) => d.kind === 'discardToLimit' && d.playerId === p.id)) {
    s.pending.push({ kind: 'discardToLimit', playerId: p.id, count: Math.min(over, p.hand.length) });
  }
}

// ---------------------------------------------------------------------------
// Object damage
// ---------------------------------------------------------------------------

export function cracksFor(s: GameState, sourceId: PlayerId | null, amount: number, perPoint = false): number {
  const shatter = sourceId ? hasStatus(s, sourceId, 'shatter') : false;
  return perPoint || shatter ? amount : Math.floor(amount / 3);
}

export function destroyEdge(s: GameState, key: string) {
  const e = s.board.edges[key];
  if (!e) return;
  if (e.createdBy) {
    const eff = s.effects.find((x) => x.id === e.createdBy);
    if (eff) {
      endEffect(s, eff.id, 'destroyed');
      return;
    }
  }
  const was = e.kind;
  e.kind = 'open';
  e.cracks = 0;
  e.destroyed = true;
  e.sealed = false;
  log(s, 'destroy', m('log.edgeDestroyed', { kind: was }));
}

export function damageEdge(s: GameState, key: string, amount: number, sourceId: PlayerId | null, perPoint = false) {
  const e = s.board.edges[key];
  if (!e || e.kind === 'open' || e.maxCracks === null) return;
  const cracks = cracksFor(s, sourceId, amount, perPoint);
  if (cracks <= 0) {
    log(s, 'damage', m('log.edgeUnharmed', { kind: e.kind }));
    return;
  }
  e.cracks += cracks;
  log(s, 'damage', m('log.edgeCracks', { kind: e.kind, n: cracks, cracks: e.cracks, max: e.maxCracks }));
  if (e.cracks >= e.maxCracks) destroyEdge(s, key);
}

export const OBJECT_CRACKS: Record<string, number> = { 'stone-block': 8, rosebush: 1, thornbush: 1, boneyard: 1, 'skull-servant': 1 };

/** Objects that any damage destroys (the Totem spirits join when Bestial Forces loads). */
export const FRAGILE_OBJECTS = new Set<string>();

export function objectDamageable(o: BoardObject): boolean {
  return o.kind in OBJECT_CRACKS;
}

export function damageObject(s: GameState, objectId: string, amount: number, element: string | undefined, sourceId: PlayerId | null, perPoint = false) {
  const o = s.objects.find((x) => x.id === objectId);
  if (!o || !objectDamageable(o)) return;
  if (element === 'fire' && amount > 0 && s.config.expansions) for (const h of FIRE_IN) h(s, o.pos);
  if (((o.kind === 'rosebush' || o.kind === 'thornbush') && element === 'fire' && amount > 0) || (FRAGILE_OBJECTS.has(o.kind) && amount > 0)) {
    removeObject(s, o.id);
    return;
  }
  const cracks = cracksFor(s, sourceId, amount, perPoint);
  if (cracks <= 0) return;
  o.cracks += cracks;
  if (o.cracks >= OBJECT_CRACKS[o.kind]) removeObject(s, o.id);
}

/** Remove a created object; ends its effect if it was the only object of that effect. */
export function removeObject(s: GameState, objectId: string) {
  const o = s.objects.find((x) => x.id === objectId);
  if (!o) return;
  s.objects = s.objects.filter((x) => x.id !== objectId);
  log(s, 'destroy', m('log.objectDestroyed', { object: objectMsg(o.kind) }));
  if (s.config.expansions) for (const h of OBJECT_GONE) h(s, o);
  if (o.effectId && !s.objects.some((x) => x.effectId === o.effectId)) endEffect(s, o.effectId, 'destroyed');
  if (o.cardId && !o.effectId) s.discard.push(o.cardId);
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

export function createEffect(s: GameState, frame: Frame, opts: { target?: Target; tokens?: number | null; maintained?: boolean; data?: Record<string, any> } = {}): Effect {
  const def = cardDef(s, frame.cardId);
  if (s.options?.permanentCreations && def.traits.includes('Creation')) opts = { ...opts, tokens: null, maintained: false };
  const tokens = opts.tokens !== undefined ? opts.tokens : def.duration === 'temporary' ? Math.max(0, frame.energy - frame.durationReduction) : null;
  const e: Effect = {
    id: newId(s, 'e'),
    cardId: frame.cardId,
    defId: frame.defId,
    casterId: frame.casterId,
    target: opts.target ?? frame.target,
    energy: frame.energy,
    tokens,
    maintained: opts.maintained ?? true,
    // a Wrath of Quetzalcoatl copy shares its original's card, which is discarded with the original: the effect it makes
    // must not discard it again (wiz-war-nhll.1)
    data: frame.mods.reflected && frame.kept ? { ...opts.data, noCard: true } : (opts.data ?? {}),
  };
  s.effects.push(e);
  frame.kept = true;
  return e;
}

export type EndReason = 'expired' | 'ended by caster' | 'dispelled' | 'destroyed' | 'replaced' | 'caster died' | 'target died' | 'washed away' | 'to make room' | 'spent';

export function endEffect(s: GameState, effectId: string, reason?: EndReason) {
  const e = s.effects.find((x) => x.id === effectId);
  if (!e) return;
  s.effects = s.effects.filter((x) => x.id !== effectId);
  implFor(e.defId)?.onEnd?.(s, effectId, e);
  // created objects/walls
  for (const o of s.objects.filter((x) => x.effectId === effectId)) {
    s.objects = s.objects.filter((x) => x.id !== o.id);
    if (s.config.expansions) for (const h of OBJECT_GONE) h(s, o);
  }
  for (const edge of Object.values(s.board.edges)) {
    if (edge.createdBy === effectId) restoreEdge(edge);
    if (edge.overlayBy === effectId) {
      delete edge.overlay;
      delete edge.overlayBy;
    }
    if (edge.sealedBy === effectId) {
      edge.sealed = false;
      delete edge.sealedBy;
    }
  }
  for (const p of s.players) if (p.transformation === effectId) p.transformation = null;
  if (!e.data?.noCard) s.discard.push(e.cardId);
  const caster = s.players.find((p) => p.id === e.casterId)?.name ?? '?';
  log(
    s,
    'end',
    reason
      ? m('log.effectEndsReason', { name: caster, card: card(s.cards[e.cardId].defId), reason: reason.replace(/ /g, '-') })
      : m('log.effectEnds', { name: caster, card: card(s.cards[e.cardId].defId) }),
    e.casterId,
    {
      effectId: e.id,
      cardId: e.cardId,
      defId: e.defId,
      reason: reason ?? null,
      targetId: e.target.kind === 'wizard' ? e.target.playerId : null,
    },
  );
  // end spells affecting this spell
  for (const x of [...s.effects]) if (x.target.kind === 'effect' && x.target.effectId === effectId) endEffect(s, x.id, reason);
}

function restoreEdge(edge: Edge) {
  const prev = edge.prev;
  if (prev) {
    edge.kind = prev.kind;
    edge.cracks = prev.cracks;
    edge.maxCracks = prev.maxCracks;
    edge.homeOf = prev.homeOf;
    edge.destroyed = prev.destroyed;
  } else {
    edge.kind = 'open';
    edge.cracks = 0;
    edge.maxCracks = null;
    edge.homeOf = undefined;
  }
  delete edge.prev;
  delete edge.createdBy;
  delete edge.material;
}

/** Replace an edge with a created wall/door, remembering what was there. */
export function createEdge(s: GameState, key: string, kind: 'wall' | 'door', effectId: string, extra: Partial<Edge> = {}) {
  const existing = s.board.edges[key] ?? { key, kind: 'open', cracks: 0, maxCracks: null };
  s.board.edges[key] = {
    ...existing,
    prev: {
      kind: existing.kind,
      cracks: existing.cracks,
      maxCracks: existing.maxCracks,
      homeOf: existing.homeOf,
      destroyed: existing.destroyed,
    },
    kind,
    cracks: 0,
    maxCracks: kind === 'wall' ? 5 : 3,
    createdBy: effectId,
    ...extra,
  };
}

export function edgeAdjacentWizards(s: GameState, key: string): PlayerState[] {
  const [a, b] = edgeSquares(key);
  return s.players.filter((p) => p.alive && (samePos(p.pos, a) || samePos(p.pos, b)));
}

export { edgeKeyOf, DELTA, posKey };
