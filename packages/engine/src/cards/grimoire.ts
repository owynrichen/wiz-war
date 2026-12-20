// Classic Grimoire (specs/019-classic-grimoire, wiz-war-420k): our own 16 cards in the 9th edition's spirit, one
// school. Each card bead (420k.8, .9, .10, .14) registers its cards here; the school is marked ready, and so joins
// decks and the lobby, only once every card in data/cards/expansions/grimoire.json is implemented.
import grimoire from '../../../../data/cards/expansions/grimoire.json';
import grimoireMessages from '../../../../data/locales/engine/en.grimoire.json';
import { DELTA, edgeKeyOf, manhattan, posKey, samePos, SECTOR_SIZE, step } from '../board.js';
import { readyExpansionSchool } from '../data.js';
import { adjustSpeed, checkWin, respondentsFor } from '../engine.js';
import {
  addHook,
  AFTER_DAMAGE,
  AFTER_FRAME,
  BEFORE_HIT,
  BLOCK_EFFECT_END,
  EXPANSION_STEP_RUNNERS,
  PUNCH_DAMAGE,
  CARRY_BLOCKED,
  CREATURE_RULES,
  FIRE_IN,
  SPEED,
  SQUARES_MOVED,
  type SquareMove,
} from '../hooks.js';
import { ENGINE_MESSAGES, m } from '../msg.js';
import { hasImpl, register, type CastCtx, type Variant } from '../registry.js';
import { canSee, checkStep, createEffect, damageWizard, dropTreasure, endEffect, enterSquare, healWizard, moveOne } from '../rules.js';
import { hasStatus, statusEffects } from '../statuses.js';
import { borderTargets, frameIsLos, targetLabel, targetPos, wizardTargets } from '../targeting.js';
import { cardDef, log, newId, player } from '../state.js';
import type { Dir, Edge, Frame, GameState, PlayerId, PlayerState, Pos, Target } from '../types.js';
import { attackedBy, damageTarget, edgesBordering, lands, owcTargets, v } from './common.js';
import { whenAttacked } from './counters.js';
import { inSector, resetSectorBorders } from './neutral.js';

export const GRIMOIRE_MESSAGES: Record<string, string> = Object.fromEntries(Object.entries(grimoireMessages as Record<string, string>).filter(([k]) => !k.startsWith('_')));
Object.assign(ENGINE_MESSAGES, GRIMOIRE_MESSAGES);

const colourOf = (s: GameState, pid: PlayerId) => m('colour', { c: player(s, pid).color });

// ---------------------------------------------------------------------------------------------------------------------
// Board (420k.8): Swap Sectors, Trade Lairs, Abolish Portals, Renew Portals
// ---------------------------------------------------------------------------------------------------------------------

/** Exchange two sector boards without turning them (spec §2.1): interior walls and doors move, borders are reset as
 * Rotate Sector does, and everything on them moves (wizards, objects, treasures, homes, then creatures and hexes). */
export function swapSectors(s: GameState, a: number, b: number) {
  const A = s.board.sectors[a];
  const B = s.board.sectors[b];
  const oa = { ...A.origin };
  const ob = { ...B.origin };
  const shift = (p: Pos): Pos => (inSector(p, oa) ? { x: p.x - oa.x + ob.x, y: p.y - oa.y + ob.y } : inSector(p, ob) ? { x: p.x - ob.x + oa.x, y: p.y - ob.y + oa.y } : p);
  const moves = (p: Pos) => inSector(p, oa) || inSector(p, ob);
  // interior edges (both sides in one sector) move with it
  const old = s.board.edges;
  const moved: Record<string, Edge> = {};
  const interior = new Set<string>();
  for (const o of [oa, ob])
    for (let y = o.y; y < o.y + SECTOR_SIZE; y++)
      for (let x = o.x; x < o.x + SECTOR_SIZE; x++)
        for (const d of ['N', 'E', 'S', 'W'] as Dir[]) {
          const k = edgeKeyOf({ x, y }, d);
          const n = { x: x + DELTA[d].x, y: y + DELTA[d].y };
          if (!inSector(n, o) || interior.has(k)) continue;
          interior.add(k);
          const nk = edgeKeyOf(shift({ x, y }), d);
          moved[nk] = { ...old[k], key: nk };
        }
  for (const k of interior) delete old[k];
  Object.assign(old, moved);
  for (const o of [oa, ob]) resetSectorBorders(s, o, (k) => !!moved[k]);
  for (const p of s.players) if (moves(p.pos)) p.pos = shift(p.pos);
  for (const ob2 of s.objects) if (moves(ob2.pos)) ob2.pos = shift(ob2.pos);
  for (const t of s.treasures) if (t.pos && moves(t.pos)) t.pos = shift(t.pos);
  for (const [pid, h] of Object.entries(s.board.homes)) if (moves(h)) s.board.homes[pid] = shift(h);
  if (SQUARES_MOVED.length) {
    const mv: SquareMove = { moves, to: shift, dir: (d) => d };
    for (const h of SQUARES_MOVED) h(s, mv);
  }
  A.origin = ob;
  B.origin = oa;
  // new square objects, not edits: the AI's scratch copies of a state share the board's squares with the real one
  // (wiz-war-nhll.2), and a swap it only simulated must not move the real board's sectors
  const squares: typeof s.board.squares = { ...s.board.squares };
  for (const [k, sq] of Object.entries(squares)) {
    const [x, y] = k.split(',').map(Number);
    if (inSector({ x, y }, ob)) squares[k] = { ...sq, sector: a };
    else if (inSector({ x, y }, oa)) squares[k] = { ...sq, sector: b };
  }
  s.board.squares = squares;
}

register('swap-sectors', {
  energyless: true,
  variants: (ctx) => {
    const out: Variant[] = [];
    const secs = ctx.s.board.sectors;
    for (let a = 0; a < secs.length; a++)
      for (let b = a + 1; b < secs.length; b++)
        out.push(v(ctx.s, { kind: 'sector', index: a }, m('grimoire.swapSectors.variant', { a: colourOf(ctx.s, secs[a].ownerId), b: colourOf(ctx.s, secs[b].ownerId) }), { with: b }));
    return out;
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'sector') return;
    const b = f.params.with as number;
    if (typeof b !== 'number' || !s.board.sectors[b] || b === f.target.index) return;
    swapSectors(s, f.target.index, b);
    log(s, 'swapSectors', m('grimoire.swapSectors.log'), f.casterId, { a: f.target.index, b });
  },
});

/** Your home base and an enemy's change places (spec §2.2): owners and doors swap, everything lying on the two squares
 * goes with its home, wizards and creatures stay. */
export function tradeLairs(s: GameState, me: PlayerId, foe: PlayerId) {
  const hm = { ...s.board.homes[me] };
  const hf = { ...s.board.homes[foe] };
  s.board.homes[me] = hf;
  s.board.homes[foe] = hm;
  for (const e of Object.values(s.board.edges)) {
    if (e.homeOf === me) e.homeOf = foe;
    else if (e.homeOf === foe) e.homeOf = me;
  }
  const other = (p: Pos): Pos | null => (samePos(p, hm) ? hf : samePos(p, hf) ? hm : null);
  for (const o of s.objects) {
    const to = other(o.pos);
    if (to) o.pos = { ...to };
  }
  for (const t of s.treasures) {
    const to = t.pos && !t.carriedBy ? other(t.pos) : null;
    if (to) t.pos = { ...to };
  }
  // hexes lie on the squares too (not creatures, not Prismatic Mist clouds)
  for (const e of s.effects) {
    const to = e.data?.hex && e.target.kind === 'square' ? other(e.target.pos) : null;
    if (to) e.target = { kind: 'square', pos: { ...to } };
  }
  checkWin(s);
}

register('trade-lairs', {
  energyless: true,
  variants: (ctx) => {
    const me = player(ctx.s, ctx.casterId);
    const mine = ctx.s.board.homes[me.id];
    if (!mine) return [];
    return ctx.s.players
      .filter((p) => p.alive && p.id !== me.id && ctx.s.board.homes[p.id])
      .filter((p) => canSee(ctx.s, me.pos, mine) || canSee(ctx.s, me.pos, ctx.s.board.homes[p.id]))
      .map((p) => v(ctx.s, { kind: 'wizard', playerId: p.id }, m('grimoire.tradeLairs.variant', { name: p.name })));
  },
  isAttack: () => false,
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard') return;
    const foe = player(s, f.target.playerId);
    if (!foe.alive || !player(s, f.casterId).alive) return;
    tradeLairs(s, f.casterId, foe.id);
    log(s, 'tradeLairs', m('grimoire.tradeLairs.log', { name: player(s, f.casterId).name, foe: foe.name }), f.casterId, { with: foe.id });
  },
});

/** Every seam a board has: the two wraps and its portal pairs. */
export function seams(s: GameState): string[] {
  return ['we', 'ns', ...(s.board.portals ?? []).map((p) => `portal:${p.color}`)];
}
const seamMsg = (seam: string) => (seam.startsWith('portal:') ? m('grimoire.seam.portal', { c: m('colour', { c: seam.slice(7) }) }) : m(`grimoire.seam.${seam}`));

register('abolish-portals', {
  energyless: true,
  variants: (ctx) => {
    const closed = ctx.s.board.closedSeams ?? [];
    return seams(ctx.s)
      .filter((x) => !closed.includes(x))
      .map((seam) => v(ctx.s, { kind: 'none' }, m('grimoire.abolish.variant', { seam: seamMsg(seam) }), { seam }));
  },
  resolve: (s, f) => {
    const seam = f.params.seam as string;
    if (!seams(s).includes(seam) || s.board.closedSeams?.includes(seam)) return;
    createEffect(s, f, { target: { kind: 'none' }, tokens: null, maintained: false, data: { seam } });
    s.board.closedSeams = [...(s.board.closedSeams ?? []), seam];
    log(s, 'global', m('grimoire.abolish.log', { seam: seamMsg(seam) }), f.casterId, { seam });
  },
  onEnd: (s, _id, e) => {
    const seam = e?.data?.seam as string | undefined;
    if (!seam || !s.board.closedSeams) return;
    s.board.closedSeams = s.board.closedSeams.filter((x) => x !== seam);
    if (!s.board.closedSeams.length) delete s.board.closedSeams;
  },
});

const implKeyIs = (defId: string, name: string) => (grimoire as { id: string; name: string }[]).some((c) => c.id === defId && c.name === name);

register('renew-portals', {
  energyless: true,
  variants: (ctx: CastCtx) => (ctx.s.effects.some((e) => implKeyIs(e.defId, 'Abolish Portals')) ? [v(ctx.s, { kind: 'none' }, m('grimoire.renew.variant'))] : []),
  counterVariants: (ctx: CastCtx, f: Frame) =>
    !f.canceled && f.casterId !== ctx.casterId && f.kind === 'card' && implKeyIs(f.defId, 'Abolish Portals') ? [{ target: { kind: 'spell', frameId: f.id }, label: m('grimoire.renew.counter') }] : [],
  resolve: (s, f) => {
    if (f.target.kind === 'spell') {
      const id = f.target.frameId;
      const t = s.stack.find((x) => x.id === id);
      if (t) t.canceled = true;
      log(s, 'cancel', m('grimoire.renew.countered'), f.casterId);
      return;
    }
    for (const e of [...s.effects]) if (implKeyIs(e.defId, 'Abolish Portals')) endEffect(s, e.id, 'dispelled');
    log(s, 'global', m('grimoire.renew.log'), f.casterId);
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Walls, doors and statuses (420k.9): Wall of Water, Wall of Shadow, Remove Lock, Shrink, Ugly
// ---------------------------------------------------------------------------------------------------------------------

const DIR4: Dir[] = ['N', 'E', 'S', 'W'];
/** Straight away from `from`, along the larger offset (ties: west-east). */
function awayDir(from: Pos, to: Pos): Dir {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
}

/** Wall of Water (spec §2.5): everyone else within 2 squares in LOS is washed 2 squares away; each square they
 * can't move costs 1 physical damage. Not an attack. */
function wave(s: GameState, f: Frame) {
  const me = player(s, f.casterId);
  const near = (p: Pos) => !samePos(p, me.pos) && manhattan(p, me.pos) <= 2 && canSee(s, me.pos, p);
  const wizards = s.players.filter((p) => p.alive && p.id !== me.id && near(p.pos));
  const creatures = (s.creatures ?? []).filter((c) => near(c.pos));
  log(s, 'wave', m('grimoire.wave.log', { name: me.name }), me.id);
  for (const w of wizards) {
    let d = awayDir(me.pos, w.pos);
    let stuck = 0;
    for (let i = 0; i < 2; i++) {
      const st = w.alive ? step(s.board, w.pos, d) : null;
      if (!st || !moveOne(s, w, d, { forced: true, noDoors: true })) {
        stuck = 2 - i;
        break;
      }
      d = st.dir;
    }
    if (stuck && w.alive) {
      log(s, 'wave', m('grimoire.wave.crush', { name: w.name, n: stuck }), w.id);
      damageWizard(s, w.id, stuck, { magical: false, sourceId: me.id, isAttack: false, sourcePos: me.pos });
    }
  }
  for (const c of creatures) {
    const d = awayDir(me.pos, c.pos);
    let stuck = 0;
    for (let i = 0; i < 2; i++)
      if (!CREATURE_RULES.push?.(s, c.id, d, { noDoors: true })) {
        stuck = 2 - i;
        break;
      }
    if (stuck && CREATURE_RULES.pos?.(s, c.id)) CREATURE_RULES.damage?.(s, c.id, stuck, { magical: false, sourceId: me.id });
  }
}

register('wall-of-water', {
  energyless: true,
  variants: (ctx) => [v(ctx.s, { kind: 'wizard', playerId: ctx.casterId }, m('grimoire.wave.variant'))],
  counterVariants: (ctx, f) =>
    attackedBy(ctx.s, f, ctx.casterId) && !f.canceled && f.kind === 'card' && cardDef(ctx.s, f.cardId).traits.includes('Fire')
      ? [{ target: { kind: 'spell', frameId: f.id }, label: m('grimoire.wave.counter') }]
      : [],
  isAttack: () => false,
  resolve: (s, f) => {
    if (f.target.kind === 'spell') {
      const id = f.target.frameId;
      const t = s.stack.find((x) => x.id === id);
      if (t) t.canceled = true;
      log(s, 'cancel', m('grimoire.wave.quenched'), f.casterId);
      return;
    }
    wave(s, f);
  },
});

/** Raise a shadow curtain on an open border line (spec §2.6). */
function raiseShadow(s: GameState, f: Frame, key: string) {
  const e = s.board.edges[key];
  if (!e || e.kind !== 'open' || e.overlay) return false;
  const eff = createEffect(s, f, { target: { kind: 'edge', key } });
  e.overlay = 'shadow';
  e.overlayBy = eff.id;
  log(s, 'create', m('grimoire.shadow.log'), f.casterId, { key });
  return true;
}

register('wall-of-shadow', {
  energyless: true,
  variants: (ctx) =>
    borderTargets(ctx, 'los', (k) => {
      const e = ctx.s.board.edges[k];
      return e.kind === 'open' && !e.overlay;
    }).map((t) => v(ctx.s, t, m('grimoire.shadow.variant', { key: (t as { key: string }).key }))),
  counterVariants: (ctx, f) => {
    if (!attackedBy(ctx.s, f, ctx.casterId) || f.canceled || !frameIsLos(ctx.s, f)) return [];
    const me = player(ctx.s, ctx.casterId);
    // a border line of the wizard's square that, shadowed, breaks the attacker's LOS
    return edgesBordering(ctx.s, me.pos)
      .filter((k) => {
        const e = ctx.s.board.edges[k];
        if (e.kind !== 'open' || e.overlay) return false;
        e.overlay = 'shadow';
        const blocked = !canSee(ctx.s, f.origin, me.pos);
        delete e.overlay;
        return blocked;
      })
      .map((k) => ({ target: { kind: 'edge', key: k } as Target, label: m('grimoire.shadow.counter', { key: k }), params: { evade: f.id } }));
  },
  isAttack: () => false,
  resolve: (s, f) => {
    if (f.target.kind !== 'edge' || !raiseShadow(s, f, f.target.key)) return;
    const atk = s.stack.find((x) => x.id === f.params.evade);
    if (atk) (atk.mods.evaded ??= []).push(f.casterId);
  },
});

// fire in either square of a shadow curtain burns it away
addHook(FIRE_IN, 'Grimoire', (s, pos) => {
  for (const k of edgesBordering(s, pos)) {
    const e = s.board.edges[k];
    if (e?.overlay === 'shadow' && e.overlayBy) {
      endEffect(s, e.overlayBy, 'destroyed');
      log(s, 'end', m('grimoire.shadow.burned'), undefined, { key: k });
    }
  }
});

register('remove-lock', {
  energyless: true,
  variants: (ctx) => {
    const me = player(ctx.s, ctx.casterId);
    return edgesBordering(ctx.s, me.pos)
      .filter((k) => {
        const e = ctx.s.board.edges[k];
        return e.kind === 'door' && !e.sealed && !e.unlocked && !e.destroyed;
      })
      .map((k) => v(ctx.s, { kind: 'edge', key: k }, m('grimoire.removeLock.variant', { key: k })));
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'edge') return;
    const e = s.board.edges[f.target.key];
    if (!e || e.kind !== 'door' || e.sealed) return;
    e.unlocked = true;
    log(s, 'door', m('grimoire.removeLock.log', { name: player(s, f.casterId).name }), f.casterId, { key: e.key, action: 'unlock' });
  },
});

const shrunk = (s: GameState, pid: PlayerId) => hasStatus(s, pid, 'shrunk');
register('shrink', {
  variants: (ctx) => (player(ctx.s, ctx.casterId).transformation ? [] : [v(ctx.s, { kind: 'wizard', playerId: ctx.casterId }, m('neutral.yourself'))]),
  counterVariants: (ctx, f) => (player(ctx.s, ctx.casterId).transformation ? [] : whenAttacked(ctx, f, m('grimoire.shrink.counter'))),
  resolve: (s, f) => {
    const p = player(s, f.casterId);
    if (p.transformation || shrunk(s, p.id)) return;
    createEffect(s, f, { target: { kind: 'wizard', playerId: p.id } });
    dropTreasure(s, p);
    adjustSpeed(s, p);
    log(s, 'shrink', m('grimoire.shrink.log', { name: p.name }), p.id);
  },
  onEnd: (s, _id, e) => {
    if (e?.target.kind === 'wizard') adjustSpeed(s, player(s, e.target.playerId));
  },
});
addHook(SPEED, 'Grimoire', (s, p) => (shrunk(s, p.id) ? -1 : 0));
addHook(CARRY_BLOCKED, 'Grimoire', (s, p, what) => what === 'treasure' && shrunk(s, p.id));
// one body change at a time: a Transformation ends Shrink
addHook(AFTER_FRAME, 'Grimoire', (s, f) => {
  if (f.kind !== 'card' || f.canceled || !f.cardId || !cardDef(s, f.cardId).traits.includes('Transformation')) return;
  for (const e of statusEffects(s, f.casterId, 'shrunk')) endEffect(s, e.id, 'replaced');
});

/** Ugly (spec §2.9): the first shortest route (N, E, S, W order) of up to 4 steps that ends out of the caster's LOS. */
export function uglyRoute(s: GameState, caster: Pos, w: PlayerState): Dir[] | null {
  const home = w.pos;
  const seen = new Set([posKey(home)]);
  let frontier: { pos: Pos; path: Dir[] }[] = [{ pos: home, path: [] }];
  try {
    for (let n = 0; n < 4; n++) {
      const next: typeof frontier = [];
      for (const cur of frontier)
        for (const d of DIR4) {
          w.pos = cur.pos;
          const chk = checkStep(s, w, d);
          if (!chk.ok || !chk.to || seen.has(posKey(chk.to))) continue;
          seen.add(posKey(chk.to));
          const path = [...cur.path, d];
          if (!canSee(s, caster, chk.to)) return path;
          next.push({ pos: chk.to, path });
        }
      frontier = next;
    }
    return null;
  } finally {
    w.pos = home;
  }
}

register('ugly', {
  energyless: true,
  variants: (ctx) => (hasStatus(ctx.s, ctx.casterId, 'invisible') ? [] : [v(ctx.s, { kind: 'wizard', playerId: ctx.casterId }, m('neutral.yourself'))]),
  isAttack: () => false,
  resolve: (s, f) => ugly(s, f),
});

/** Foes who see the caster flee out of sight (Ugly, and a player-made card's ugly step). */
function ugly(s: GameState, f: Frame) {
  {
    const me = player(s, f.casterId);
    if (!me.alive || hasStatus(s, me.id, 'invisible')) return;
    log(s, 'ugly', m('grimoire.ugly.log', { name: me.name }), me.id);
    const foes = s.players.filter((p) => p.alive && p.id !== me.id && canSee(s, me.pos, p.pos) && canSee(s, p.pos, me.pos));
    for (const w of foes) {
      const route = uglyRoute(s, me.pos, w);
      if (!route) continue;
      for (const d of route) if (!w.alive || !moveOne(s, w, d, { forced: true })) break;
      log(s, 'move', m('grimoire.ugly.flee', { name: w.name }), w.id);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Items and attacks (420k.10): Dagger, Teleport Foe, Drag, Shadowstone
// ---------------------------------------------------------------------------------------------------------------------

const carries = (s: GameState, p: PlayerState, name: string) => p.items.some((c) => cardDef(s, c).name === name && cardDef(s, c).school === 'Grimoire');

// Dagger (spec §2.10): punches deal 3 to wizards and creatures (the higher of this and the fist; no stacking)
addHook(PUNCH_DAMAGE, 'Grimoire', (s, p) => (carries(s, p, 'Dagger') ? 3 : 0));
register('dagger', {
  itemUses: (ctx) =>
    owcTargets(ctx, 'los')
      .filter((x) => x.target.kind === 'wizard' || x.target.kind === 'creature')
      .map((x) => ({ ...x, label: m('grimoire.dagger.throw', { target: x.label }) })),
  useIsAttack: () => true,
  resolve: () => {},
  resolveUse: (s, f) => {
    const me = player(s, f.casterId);
    const land = targetPos(s, f.target) ?? me.pos;
    damageTarget(s, f, f.target, 3, { magical: false });
    const i = me.items.indexOf(f.cardId);
    if (i >= 0) {
      me.items.splice(i, 1);
      s.objects.push({ id: newId(s, 'o'), kind: 'item', pos: { ...land }, cardId: f.cardId, cracks: 0 });
      log(s, 'throw', m('grimoire.dagger.lands'), me.id, { defId: s.cards[f.cardId]?.defId, target: f.target, land: { ...land } });
    }
  },
});

/** Squares a target can be teleported to within n steps (spec §2.11): ignoring walls, doors and objects but not
 * closed seams; not into a square-filling object or a Big Man's square. */
export function teleportFoeSquares(s: GameState, from: Pos, n: number): Pos[] {
  const seen = new Set([posKey(from)]);
  let frontier = [from];
  const out: Pos[] = [];
  for (let i = 0; i < n; i++) {
    const next: Pos[] = [];
    for (const p of frontier)
      for (const d of DIR4) {
        const st = step(s.board, p, d);
        if (!st || seen.has(posKey(st.to))) continue;
        seen.add(posKey(st.to));
        next.push(st.to);
        const filled = s.objects.some((o) => samePos(o.pos, st.to) && SQUARE_FILLING.has(o.kind)) || !!CREATURE_RULES.bigAt?.(s, st.to);
        if (!filled) out.push(st.to);
      }
    frontier = next;
  }
  return out;
}
const SQUARE_FILLING = new Set(['stone-block', 'thornbush', 'rosebush', 'boneyard']);

register('teleport-foe', {
  variants: (ctx) => {
    const out: Variant[] = [];
    for (const t of [...wizardTargets(ctx, 'los', { attack: true }), ...(ctx.s.creatures?.length ? (CREATURE_RULES.targets?.(ctx, 'los', { attack: true }) ?? []) : [])]) {
      const at = t.kind === 'wizard' ? player(ctx.s, t.playerId).pos : t.kind === 'creature' ? CREATURE_RULES.pos?.(ctx.s, t.creatureId) : null;
      if (!at || (t.kind === 'wizard' && t.playerId === ctx.casterId)) continue;
      for (const to of teleportFoeSquares(ctx.s, at, ctx.energy)) out.push(v(ctx.s, t, m('grimoire.teleportFoe.variant', { target: targetLabel(ctx.s, t), pos: posKey(to) }), { to }));
    }
    return out;
  },
  resolve: (s, f) => {
    const to = f.params.to as Pos | undefined;
    if (!to) return;
    if (f.target.kind === 'wizard') {
      const t = player(s, f.target.playerId);
      if (!lands(s, f, t.id)) return;
      const from = { ...t.pos };
      t.pos = { ...to };
      log(s, 'move', m('grimoire.teleportFoe.log', { name: t.name }), t.id, { teleport: true, from, to: { ...to } });
      enterSquare(s, t, from);
    } else if (f.target.kind === 'creature') {
      CREATURE_RULES.place?.(s, f.target.creatureId, to);
    }
  },
});

/** The direction from `from` towards `to` when they share a row or column, else null. */
function lineDir(from: Pos, to: Pos): Dir | null {
  if (from.x === to.x && from.y !== to.y) return to.y < from.y ? 'N' : 'S';
  if (from.y === to.y && from.x !== to.x) return to.x < from.x ? 'W' : 'E';
  return null;
}
/** One step of a pulled item or treasure: stopped by walls, closed doors and square-filling objects. */
function slideStep(s: GameState, at: Pos, d: Dir): Pos | null {
  const st = step(s.board, at, d);
  if (!st) return null;
  for (const k of st.edges) {
    const e = s.board.edges[k];
    if (e && e.kind !== 'open' && !(e.kind === 'door' && e.heldBy)) return null;
  }
  if (s.objects.some((o) => samePos(o.pos, st.to) && SQUARE_FILLING.has(o.kind)) || CREATURE_RULES.bigAt?.(s, st.to)) return null;
  return st.to;
}
const drakeGuards = (s: GameState, pos: Pos) => (s.creatures ?? []).some((c) => c.kind === 'drake' && samePos(c.pos, pos));

register('drag', {
  variants: (ctx) => {
    const me = player(ctx.s, ctx.casterId);
    const inLine = (p: Pos | null | undefined) => !!p && !!lineDir(me.pos, p) && canSee(ctx.s, me.pos, p);
    const out: Variant[] = [];
    for (const t of wizardTargets(ctx, 'los', { attack: true })) if (t.kind === 'wizard' && t.playerId !== me.id && inLine(player(ctx.s, t.playerId).pos)) out.push(v(ctx.s, t));
    if (ctx.s.creatures?.length)
      for (const t of CREATURE_RULES.targets?.(ctx, 'los', { attack: true }) ?? []) if (t.kind === 'creature' && inLine(CREATURE_RULES.pos?.(ctx.s, t.creatureId))) out.push(v(ctx.s, t));
    for (const o of ctx.s.objects) if (o.kind === 'item' && inLine(o.pos)) out.push(v(ctx.s, { kind: 'object', objectId: o.id }));
    for (const t of ctx.s.treasures)
      if (t.pos && !t.carriedBy && inLine(t.pos) && !drakeGuards(ctx.s, t.pos))
        out.push(v(ctx.s, { kind: 'treasure', treasureId: t.id }, m('grimoire.drag.treasure', { colour: m('colour', { c: player(ctx.s, t.ownerId).color }) })));
    return out;
  },
  isAttack: (f) => f.target.kind === 'wizard' || f.target.kind === 'creature',
  resolve: (s, f) => {
    const me = player(s, f.casterId);
    const n = f.energy;
    if (f.target.kind === 'wizard') {
      const t = player(s, f.target.playerId);
      const d = lineDir(t.pos, me.pos);
      if (!d || !lands(s, f, t.id)) return;
      for (let i = 0; i < n && t.alive && !samePos(t.pos, me.pos); i++) if (!moveOne(s, t, d, { forced: true, noDoors: true })) break;
      log(s, 'move', m('grimoire.drag.log', { name: t.name }), t.id);
    } else if (f.target.kind === 'creature') {
      const id = f.target.creatureId;
      const at = CREATURE_RULES.pos?.(s, id);
      const d = at && lineDir(at, me.pos);
      if (!d) return;
      for (let i = 0; i < n; i++) {
        const cur = CREATURE_RULES.pos?.(s, id);
        if (!cur || samePos(cur, me.pos) || !CREATURE_RULES.push?.(s, id, d, { noDoors: true })) break;
      }
    } else if (f.target.kind === 'object' || f.target.kind === 'treasure') {
      const tid = f.target.kind === 'treasure' ? f.target.treasureId : null;
      const thing = tid ? s.treasures.find((t) => t.id === tid) : s.objects.find((o) => o.id === (f.target as { objectId: string }).objectId);
      if (!thing?.pos || (tid && (thing as { carriedBy: string | null }).carriedBy)) return;
      const d = lineDir(thing.pos, me.pos);
      if (!d) return;
      for (let i = 0; i < n && !samePos(thing.pos, me.pos); i++) {
        const nx = slideStep(s, thing.pos, d);
        if (!nx) break;
        thing.pos = nx;
      }
      log(s, 'move', m('grimoire.drag.pulled'), me.id, { to: { ...thing.pos } });
      // a treasure pulled into or out of a home base scores at once
      if (tid) checkWin(s);
    }
  },
});

// Shadowstone (spec §2.13): physical damage its carrier deals to a wizard or creature heals them as much
addHook(AFTER_DAMAGE, 'Grimoire', (s, targetId, dealt, info) => {
  if (info.magical || !info.sourceId || info.sourceId === targetId || dealt <= 0) return;
  const src = player(s, info.sourceId);
  if (!src.alive || !carries(s, src, 'Shadowstone')) return;
  healWizard(s, src.id, dealt);
  log(s, 'heal', m('grimoire.shadowstone.heal', { name: src.name, n: dealt }), src.id);
});
register('shadowstone', { resolve: () => {} });

// ---------------------------------------------------------------------------------------------------------------------
// Counters and self (420k.14): Reflection, Heal, Power Run
// ---------------------------------------------------------------------------------------------------------------------

/** An attack spell aimed at this wizard alone (not an area, not several targets, not a punch or a creature's). */
const aimedOnlyAt = (s: GameState, f: Frame, pid: PlayerId) =>
  f.kind === 'card' &&
  f.isAttack &&
  !f.canceled &&
  !f.params?.via &&
  cardDef(s, f.cardId).type === 'attack' &&
  f.target.kind === 'wizard' &&
  f.target.playerId === pid &&
  !f.mods.area &&
  !f.mods.targets &&
  f.casterId !== pid;

register('reflection', {
  counterVariants: (ctx, f) => (aimedOnlyAt(ctx.s, f, ctx.casterId) ? [{ target: { kind: 'spell', frameId: f.id }, label: m('grimoire.reflection.counter') }] : []),
  resolve: (s, f) => reflect(s, f),
});

/** Turn the answered attack back on its caster (Reflection, and a player-made card's reflect step). */
function reflect(s: GameState, f: Frame) {
  {
    if (f.target.kind !== 'spell') return;
    const id = f.target.frameId;
    const atk = s.stack.find((x) => x.id === id);
    const me = player(s, f.casterId);
    if (!atk || atk.canceled || atk.target.kind !== 'wizard' || atk.target.playerId !== me.id) return;
    const caster = player(s, atk.casterId);
    atk.target = { kind: 'wizard', playerId: caster.id };
    // the reflector counts as the attacker (a kill scores for them); the caster may now respond to their own spell
    atk.mods.reflectedBy = me.id;
    atk.queue = respondentsFor(s, atk).filter((p) => p !== me.id);
    if (caster.alive && !atk.queue.includes(caster.id)) atk.queue.unshift(caster.id);
    log(s, 'reflect', m('grimoire.reflection.log', { name: me.name, caster: caster.name }), me.id, { frameId: atk.id });
  }
}

register('heal', {
  counterVariants: (ctx, f) =>
    f.isSpell &&
    !f.canceled &&
    f.casterId !== ctx.casterId &&
    (attackedBy(ctx.s, f, ctx.casterId) || (f.target.kind === 'wizard' && f.target.playerId === ctx.casterId)) &&
    !f.mods.healFor?.includes(ctx.casterId)
      ? [{ target: { kind: 'spell', frameId: f.id }, label: m('grimoire.heal.counter') }]
      : [],
  resolve: (s, f) => healInstead(s, f),
});
/** Magical damage the answered spell deals the caster heals instead (Heal, and a player-made card's healInstead). */
function healInstead(s: GameState, f: Frame) {
  {
    if (f.target.kind !== 'spell') return;
    const id = f.target.frameId;
    const atk = s.stack.find((x) => x.id === id);
    if (!atk) return;
    atk.mods.healFor = [...(atk.mods.healFor ?? []), f.casterId];
    log(s, 'heal', m('grimoire.heal.log', { name: player(s, f.casterId).name }), f.casterId);
  }
}
// magical damage from a spell answered by Heal heals instead (after Shield's reduction)
addHook(BEFORE_HIT, 'Grimoire', (s, f, pid, amount, info) => {
  if (!f.mods.healFor?.includes(pid) || !info?.magical || amount <= 0) return amount;
  const red = f.reduce[pid] ?? 0;
  const heal = Math.max(0, amount - red);
  if (red) f.reduce[pid] = Math.max(0, red - amount);
  if (heal) {
    healWizard(s, pid, heal);
    log(s, 'heal', m('grimoire.heal.healed', { name: player(s, pid).name, n: heal }), pid);
  }
  return 0;
});

register('power-run', {
  energyless: true,
  variants: (ctx) => {
    const me = player(ctx.s, ctx.casterId);
    if (ctx.s.turn.stunned && ctx.s.turn.attacked) return [];
    const out: Variant[] = [];
    for (let n = 1; n <= Math.min(4, me.life - 1); n++) out.push(v(ctx.s, { kind: 'wizard', playerId: me.id }, m('grimoire.powerRun.variant', { n }), { n }));
    return out;
  },
  resolve: (s, f) => {
    const me = player(s, f.casterId);
    const n = Math.min(Number(f.params.n) || 0, 4, me.life - 1);
    if (n <= 0 || !me.alive) return;
    // losing life, not damage: nothing reduces, evades or turns it back
    me.life -= n;
    if (s.players[s.turn.active]?.id === me.id && s.turn.phase === 'moveCast') s.turn.movement += n;
    log(s, 'powerRun', m('grimoire.powerRun.log', { name: me.name, n }), me.id);
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Player-made cards' Grimoire steps (custom/blocks.ts interpreter 6, wiz-war-hyq5): the same rules as the cards above
// ---------------------------------------------------------------------------------------------------------------------

EXPANSION_STEP_RUNNERS.swapSectors = (s, f) => {
  const b = f.params.with as number;
  if (f.target.kind !== 'sector' || typeof b !== 'number' || !s.board.sectors[b] || b === f.target.index) return;
  swapSectors(s, f.target.index, b);
  log(s, 'swapSectors', m('grimoire.swapSectors.log'), f.casterId, { a: f.target.index, b });
};
EXPANSION_STEP_RUNNERS.closeSeam = (s, f) => {
  const seam = f.params.seam as string;
  if (!seams(s).includes(seam) || s.board.closedSeams?.includes(seam)) return;
  createEffect(s, f, { target: { kind: 'none' }, data: { seam } });
  s.board.closedSeams = [...(s.board.closedSeams ?? []), seam];
  log(s, 'global', m('grimoire.abolish.log', { seam: seamMsg(seam) }), f.casterId, { seam });
};
EXPANSION_STEP_RUNNERS.openSeams = (s, f) => {
  for (const e of [...s.effects]) if (typeof e.data?.seam === 'string') endEffect(s, e.id, 'dispelled');
  log(s, 'global', m('grimoire.renew.log'), f.casterId);
};
EXPANSION_STEP_RUNNERS.reflect = (s, f) => reflect(s, f);
EXPANSION_STEP_RUNNERS.shadowWall = (s, f) => {
  if (f.target.kind === 'edge') raiseShadow(s, f, f.target.key);
};
EXPANSION_STEP_RUNNERS.waterWave = (s, f) => wave(s, f);
EXPANSION_STEP_RUNNERS.ugly = (s, f) => ugly(s, f);
EXPANSION_STEP_RUNNERS.tradeLairs = (s, f) => {
  if (f.target.kind !== 'wizard') return;
  const foe = player(s, f.target.playerId);
  if (!foe.alive || !player(s, f.casterId).alive || foe.id === f.casterId) return;
  tradeLairs(s, f.casterId, foe.id);
  log(s, 'tradeLairs', m('grimoire.tradeLairs.log', { name: player(s, f.casterId).name, foe: foe.name }), f.casterId, { with: foe.id });
};
EXPANSION_STEP_RUNNERS.healInstead = (s, f) => healInstead(s, f);
BLOCK_EFFECT_END.push((s, _id, e) => {
  const seam = e?.data?.seam as string | undefined;
  if (seam && s.board.closedSeams) {
    s.board.closedSeams = s.board.closedSeams.filter((x) => x !== seam);
    if (!s.board.closedSeams.length) delete s.board.closedSeams;
  }
  if (e?.data?.status === 'shrink' && e.target.kind === 'wizard') adjustSpeed(s, player(s, e.target.playerId));
});

// the card beads register their rules above this line
/** The Grimoire cards still without rules code (empty once the school is built). */
export const GRIMOIRE_MISSING = (grimoire as { id: string; name: string }[]).filter((c) => !hasImpl(c.name)).map((c) => c.id);
if (!GRIMOIRE_MISSING.length) readyExpansionSchool('Grimoire', grimoire);
