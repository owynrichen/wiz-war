import { num } from '../custom/params.js';
import { DELTA, edgeSquares, manhattan, onBoard, posKey, samePos, step } from '../board.js';
import { evades, hitWizard, resolvePunch, spellEnergy, takeTreasure } from '../engine.js';
import { register, type CastCtx, type Variant } from '../registry.js';
import { registerCue } from '../cues.js';
import {
  canSee,
  createEffect,
  damageWizard,
  dropItem,
  dropTreasure,
  form,
  gainItem,
  moveOne,
  objectsAt,
  requireHandLimit,
  checkStep,
  countItemsWithTrait,
  wizardsAt,
  MOVE_BLOCKING_OBJECTS,
  enterSquare,
  isHome,
  endEffect,
} from '../rules.js';
import { log, player } from '../state.js';
import { registerChoice } from '../engine.js';
import { both, card, english, list, m, type Msg, type Text } from '../msg.js';
import { inRange, objectTargets, squareTargets, targetLabel as targetLabelFor, targetPos, wizardTargets } from '../targeting.js';
import type { Dir, Frame, GameState, PlayerState, Pos, Target } from '../types.js';
import { creatureVariants, damageTarget, lands, owcTargets, v, waterAffects, wizardVariants } from './common.js';

const DIRS: Dir[] = ['N', 'E', 'S', 'W'];
const DIR_NAME: Record<Dir, string> = { N: 'north', E: 'east', S: 'south', W: 'west' };
const dirMsg = (d: Dir) => m('attacks.dir', { d: DIR_NAME[d] });
const cardOf = (s: GameState, cardId: string) => card(s.cards[cardId].defId);
/** A variant with a message label. */
const vm = (s: GameState, target: Target, label: Text, params?: Record<string, any>): Variant => ({ ...v(s, target, undefined, params), label });
const option = (id: string, label: Msg) => ({ id, label: both(label).text, msg: label });
const prompt = (msg: Msg) => ({ prompt: both(msg).text, promptMsg: msg });

// --- simple damage attacks --------------------------------------------------

register('fireball', {
  variants: (ctx) => owcTargets(ctx, 'los'),
  resolve: (s, f) => {
    damageTarget(s, f, f.target, num(f, 'damage', 5), { element: 'fire' });
  },
});

register('powerthrust', {
  variants: (ctx) => owcTargets(ctx, 'los'),
  resolve: (s, f) => {
    damageTarget(s, f, f.target, f.energy + num(f, 'bonus', 2));
  },
});

register('stone-dead', {
  variants: (ctx) => wizardVariants(ctx, 'los', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard') return;
    const t = player(s, f.target.playerId);
    damageTarget(s, f, f.target, f.energy + countItemsWithTrait(s, t, 'Magic Stone'));
  },
});

register('zot', {
  variants: (ctx) => {
    const out: Variant[] = [];
    for (const t of wizardTargets(ctx, 'los', { attack: true })) {
      out.push(v(ctx.s, t, undefined, { mode: 'damage' }));
      out.push(v(ctx.s, t, undefined, { mode: 'stun' }));
    }
    for (const t of objectTargets(ctx, 'los')) out.push(v(ctx.s, t, undefined, { mode: 'damage' }));
    for (const x of creatureVariants(ctx, 'los')) out.push({ ...x, params: { mode: 'damage' } }, { ...x, params: { mode: 'stun' } });
    return out.map((x) => ({ ...x, label: m('attacks.zot.variant', { mode: x.params!.mode === 'stun' ? 'stun' : 'damage', target: x.label }) }));
  },
  resolve: (s, f) => {
    if (f.params.mode === 'stun' && f.target.kind === 'wizard') {
      if (lands(s, f, f.target.playerId)) {
        const t = player(s, f.target.playerId);
        t.stun += 2;
        log(s, 'stun', m('attacks.stunned2', { name: t.name }), t.id);
      }
      return;
    }
    if (f.params.mode === 'stun' && f.target.kind === 'creature') {
      const c = s.creatures?.find((x) => x.id === (f.target as { creatureId: string }).creatureId);
      if (c) c.stun += 2;
      return;
    }
    damageTarget(s, f, f.target, f.energy);
  },
});

register('ka-bong', {
  variants: (ctx) => owcTargets(ctx, 'adjacent'),
  resolve: (s, f) => {
    const dealt = damageTarget(s, f, f.target, num(f, 'damage', 4), { magical: false });
    const stun = num(f, 'stun', 1);
    if (dealt > 0 && f.target.kind === 'wizard' && stun > 0) {
      const t = player(s, f.target.playerId);
      if (t.alive) {
        t.stun += stun;
        log(s, 'stun', m('attacks.stunned', { name: t.name }), t.id);
      }
    }
  },
});

register('fire-darts', {
  variants: (ctx) => {
    const single = owcTargets(ctx, 'los');
    // with 2+ darts and 2+ possible targets, the darts may be split between targets
    return ctx.energy > 1 && single.length > 1 ? [...single, vm(ctx.s, { kind: 'none' }, m('attacks.fireDarts.split', { n: ctx.energy }), { split: true })] : single;
  },
  onCast: (s, f) => {
    if (!f.params.split) return;
    const ctx = { s, casterId: f.casterId, cardId: f.cardId, energy: f.energy, origin: f.origin, aroundCorner: !!f.mods.aroundCorner, boosted: true, def: null as any };
    const targets = owcTargets(ctx as CastCtx, 'los');
    const options: { id: string; label: string; msg?: Msg }[] = [];
    targets.forEach((t, i) => {
      for (let d = 1; d <= f.energy; d++) options.push(option(`${i}#${d}`, m('attacks.fireDarts.dart', { target: t.label, d })));
    });
    s.pending.push({
      kind: 'choice',
      playerId: f.casterId,
      ...prompt(m('attacks.fireDarts.prompt', { card: cardOf(s, f.cardId), n: f.energy })),
      options,
      pick: f.energy,
      handler: 'fire-darts',
      data: { frameId: f.id, targets: targets.map((t) => t.target) },
    });
  },
  resolve: (s, f) => {
    const darts: Target[] = f.params.split ? (f.mods.darts ?? []) : Array.from({ length: f.energy }, () => f.target);
    // Each dart is a separate damage source: a Shield-type reduction applies to one dart only.
    const shielded = new Set<string>();
    for (const t of darts) {
      damageTarget(s, f, t, 1, { element: 'fire' });
      if (t.kind === 'wizard') {
        if (shielded.has(t.playerId)) continue;
        shielded.add(t.playerId);
        f.reduce[t.playerId] = 0;
      }
    }
  },
});

registerChoice('fire-darts', (s, d, ids) => {
  const f = s.stack.find((x) => x.id === d.data.frameId);
  if (!f) return;
  const targets = d.data.targets as Target[];
  f.mods.darts = ids.map((id) => targets[Number(id.split('#')[0])]);
  f.mods.targets = [...new Set(f.mods.darts.filter((t: Target) => t.kind === 'wizard').map((t: any) => t.playerId))];
  const counts = new Map<string, { label: Text; n: number }>();
  for (const t of f.mods.darts as Target[]) {
    const label = targetLabelFor(s, t);
    const c = counts.get(english(label)) ?? { label, n: 0 };
    c.n++;
    counts.set(english(label), c);
  }
  const at = [...counts.values()].map((c) => m('attacks.fireDarts.at', { n: c.n, target: c.label }));
  log(s, 'cast', m('attacks.fireDarts.fly', { card: cardOf(s, f.cardId), list: list(at) }), f.casterId);
});

// --- curses -------------------------------------------------------------------

register('acid-bath', {
  variants: (ctx) => wizardVariants(ctx, 'los', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind === 'wizard' && lands(s, f, f.target.playerId)) {
      createEffect(s, f);
      log(s, 'curse', m('attacks.acid', { name: player(s, f.target.playerId).name }), f.target.playerId);
    }
  },
});

register('slow-death', {
  variants: (ctx) => wizardVariants(ctx, 'los', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind === 'wizard' && lands(s, f, f.target.playerId)) {
      createEffect(s, f, { tokens: null });
      log(s, 'curse', m('attacks.slowDeath', { name: player(s, f.target.playerId).name, card: cardOf(s, f.cardId) }), f.target.playerId);
    }
  },
});

// --- hand / life manipulation ----------------------------------------------------

register('share-life', {
  variants: (ctx) => wizardVariants(ctx, 'los', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard' || !lands(s, f, f.target.playerId)) return;
    const me = player(s, f.casterId);
    const t = player(s, f.target.playerId);
    const total = me.life + t.life;
    me.life = Math.min(20, Math.ceil(total / 2));
    t.life = Math.min(20, Math.floor(total / 2));
    log(s, 'life', m('attacks.shareLife', { a: me.name, b: t.name, la: me.life, lb: t.life }), me.id);
  },
});

register('brain-burn', {
  variants: (ctx) => wizardVariants(ctx, 'los', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard' || !lands(s, f, f.target.playerId)) return;
    const t = player(s, f.target.playerId);
    const maint = s.effects.filter((e) => e.casterId === t.id && e.maintained).length;
    s.pending.push({
      kind: 'choice',
      playerId: t.id,
      ...prompt(m('attacks.brainBurn.prompt', { card: cardOf(s, f.cardId) })),
      options: [option('keep', m('attacks.brainBurn.keep', { n: t.hand.length + maint })), option('hand', m('attacks.brainBurn.hand', { n: maint })), option('all', m('attacks.brainBurn.all'))],
      handler: 'brain-burn',
      data: { casterId: f.casterId, reduce: f.reduce[t.id] ?? 0 },
    });
  },
});

registerChoice('brain-burn', (s, d, [opt]) => {
  const t = player(s, d.playerId);
  if (opt === 'hand' || opt === 'all') {
    s.discard.push(...t.hand);
    t.hand = [];
  }
  if (opt === 'all') {
    for (const e of s.effects.filter((x) => x.casterId === t.id && x.maintained)) endEffect(s, e.id, 'ended by caster');
  }
  const count = t.hand.length + s.effects.filter((e) => e.casterId === t.id && e.maintained).length;
  const dmg = count - (d.data.reduce ?? 0);
  log(s, 'brain-burn', m('attacks.brainBurn.log', { name: t.name }), t.id);
  if (dmg > 0) damageWizard(s, t.id, dmg, { magical: true, sourceId: d.data.casterId, isAttack: true });
});

register('thought-steal', {
  variants: (ctx) => wizardVariants(ctx, 'anywhere', { attack: true }).filter((x) => x.target.kind === 'wizard' && player(ctx.s, x.target.playerId).hand.length > 0),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard' || !lands(s, f, f.target.playerId)) return;
    const t = player(s, f.target.playerId);
    if (!t.hand.length) return;
    s.pending.push({
      kind: 'choice',
      playerId: f.casterId,
      ...prompt(m('attacks.thoughtSteal.prompt', { card: cardOf(s, f.cardId), name: t.name })),
      options: t.hand.map((c) => option(c, cardOf(s, c))),
      pick: Math.min(2, t.hand.length),
      min: 0,
      handler: 'thought-steal',
      data: { from: t.id },
    });
  },
});

registerChoice('thought-steal', (s, d, ids) => {
  const me = player(s, d.playerId);
  const t = player(s, d.data.from);
  for (const c of ids) {
    const i = t.hand.indexOf(c);
    if (i >= 0) {
      t.hand.splice(i, 1);
      me.hand.push(c);
    }
  }
  log(s, 'steal', m('attacks.steal', { name: me.name, n: ids.length, from: t.name }), me.id);
  requireHandLimit(s, me);
});

register('drop-object', {
  variants: (ctx) => {
    const out: Variant[] = [];
    for (const t of wizardTargets(ctx, 'los', { attack: true })) {
      if (t.kind !== 'wizard') continue;
      const w = player(ctx.s, t.playerId);
      if (w.treasure) out.push(vm(ctx.s, t, m('attacks.dropTreasure', { name: w.name }), { treasure: true }));
      for (const c of w.items) out.push(vm(ctx.s, t, m('attacks.dropItem', { name: w.name, card: cardOf(ctx.s, c) }), { item: c }));
    }
    return out;
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard' || !lands(s, f, f.target.playerId)) return;
    const t = player(s, f.target.playerId);
    if (f.params.treasure) dropTreasure(s, t);
    else if (f.params.item && t.items.includes(f.params.item)) dropItem(s, t, f.params.item);
  },
});

register('yoink', {
  variants: (ctx) => {
    const out: Variant[] = [];
    for (const t of wizardTargets(ctx, 'los', { attack: true })) {
      if (t.kind !== 'wizard') continue;
      const w = player(ctx.s, t.playerId);
      for (const c of w.items) out.push(vm(ctx.s, t, m('attacks.takeItem', { name: w.name, card: cardOf(ctx.s, c) }), { item: c }));
    }
    return out;
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard' || !lands(s, f, f.target.playerId)) return;
    const t = player(s, f.target.playerId);
    const c = f.params.item;
    const i = t.items.indexOf(c);
    if (i < 0) return;
    t.items.splice(i, 1);
    const me = player(s, f.casterId);
    gainItem(s, me, c, false);
    log(s, 'yoink', m('attacks.yoink', { name: me.name, card: cardOf(s, c), from: t.name }), me.id);
    requireHandLimit(s, me);
  },
});

// --- area / movement attacks ----------------------------------------------------

register('psychic-storm', {
  area: true,
  variants: (ctx) => squareTargets(ctx, 'los', () => true).map((t) => v(ctx.s, t)),
  resolve: (s, f) => {
    if (f.target.kind !== 'square') return;
    const c = f.target.pos;
    const squares = [c, ...DIRS.map((d) => ({ x: c.x + DELTA[d].x, y: c.y + DELTA[d].y }))].filter((p) => onBoard(s.board, p));
    log(s, 'storm', m('attacks.storm'), f.casterId);
    for (const q of squares) for (const w of wizardsAt(s, q)) hitWizard(s, f, w.id, f.energy, { unevadable: true });
  },
});

/** Border lines a Lightning Bolt crosses (used to offer Wall of Earth placements). */
export function lightningEdges(s: GameState, from: Pos, dir: Dir, n: number): string[] {
  const out: string[] = [];
  lightningPath(s, from, dir, n, out);
  return [...new Set(out)];
}

/** Squares a knockback of `n` in `dir` from `pos` passes through (stops at the first barrier). */
export function knockbackPath(s: GameState, pos: Pos, dir: Dir, n: number): Pos[] {
  const out: Pos[] = [];
  let cur = pos;
  for (let i = 0; i < n; i++) {
    const st = step(s.board, cur, dir);
    if (!st || st.edges.some((k) => s.board.edges[k] && s.board.edges[k].kind !== 'open')) break;
    cur = st.to;
    dir = st.dir;
    out.push(cur);
  }
  return out;
}

const energyOf = (s: GameState, pid: string, a: { energyCardIds?: string[] }) => spellEnergy(s, player(s, pid), a.energyCardIds ?? []);

registerCue('lightning-bolt', (s, pid, origin, a) => lightningPath(s, origin, (a.params as { dir: Dir }).dir, energyOf(s, pid, a)));
registerCue('waterbolt', (s, pid, _origin, a) => {
  const t = a.target?.kind === 'wizard' ? s.players.find((p) => p.id === (a.target as { playerId: string }).playerId) : undefined;
  const pr = a.params as { dir: Dir; damage?: number };
  return t ? knockbackPath(s, t.pos, pr.dir, energyOf(s, pid, a) - (pr.damage ?? 0)) : [];
});

/** Border lines crossed by knocking `pos` back `n` squares in `dir` (stops at the first barrier). */
export function knockbackEdges(s: GameState, pos: Pos, dir: Dir, n: number): string[] {
  const out: string[] = [];
  let cur = pos;
  for (let i = 0; i < n; i++) {
    const st = step(s.board, cur, dir);
    if (!st || st.edges.some((k) => s.board.edges[k] && s.board.edges[k].kind !== 'open')) break;
    out.push(st.edges[0]);
    cur = st.to;
    dir = st.dir;
  }
  return out;
}

export function lightningPath(s: GameState, from: Pos, dir: Dir, n: number, crossed?: string[]): Pos[] {
  const path: Pos[] = [];
  let cur = from;
  let d = dir;
  for (let i = 0; i < n; i++) {
    const st = step(s.board, cur, d);
    const blocked =
      !st ||
      st.edges.some((k) => {
        const e = s.board.edges[k];
        return e && e.kind !== 'open';
      }) ||
      objectsAt(s, st.to).some((o) => MOVE_BLOCKING_OBJECTS.has(o.kind));
    if (blocked) {
      d = ({ N: 'S', S: 'N', E: 'W', W: 'E' } as Record<Dir, Dir>)[d];
      path.push(cur); // re-enters its current square
      continue;
    }
    crossed?.push(st!.edges[0]);
    cur = st!.to;
    d = st!.dir;
    path.push(cur);
  }
  return path;
}

register('lightning-bolt', {
  area: true,
  variants: (ctx) =>
    DIRS.map((d) => {
      const path = lightningPath(ctx.s, ctx.origin, d, ctx.energy);
      const end = path[path.length - 1] ?? ctx.origin;
      return vm(ctx.s, { kind: 'none' }, m('attacks.shoot', { dir: dirMsg(d), n: path.length, row: end.y + 1, col: end.x + 1, back: path.length === 1 && samePos(end, ctx.origin) ? 'yes' : 'no' }), {
        dir: d,
      });
    }),
  resolve: (s, f) => {
    const path = lightningPath(s, f.origin, f.params.dir, f.energy);
    const stunned = new Set<string>();
    for (const q of path) {
      for (const w of wizardsAt(s, q)) {
        const dealt = hitWizard(s, f, w.id, num(f, 'damage', 3), { element: 'lightning' });
        if (dealt > 0) stunned.add(w.id);
      }
    }
    const stun = num(f, 'stun', 1);
    for (const id of stunned) {
      const w = player(s, id);
      if (w.alive && stun > 0) {
        w.stun += stun;
        log(s, 'stun', m('attacks.lightningStun', { name: w.name }), id);
      }
    }
  },
  isAttack: () => true,
});

/** Squares reachable by normal movement of `w` within n steps (BFS). */
export function reachable(s: GameState, w: PlayerState, n: number): Map<string, Dir[]> {
  const start = w.pos;
  const out = new Map<string, Dir[]>();
  out.set(posKey(start), []);
  let frontier: Pos[] = [start];
  const saved = w.pos;
  for (let i = 0; i < n; i++) {
    const next: Pos[] = [];
    for (const p of frontier) {
      w.pos = p;
      for (const d of DIRS) {
        const c = checkStep(s, w, d);
        if (!c.ok || !c.to) continue;
        const k = posKey(c.to);
        if (out.has(k)) continue;
        out.set(k, [...out.get(posKey(p))!, d]);
        next.push(c.to);
      }
    }
    frontier = next;
  }
  w.pos = saved;
  return out;
}

register('mental-force', {
  variants: (ctx) => {
    const out: Variant[] = [];
    for (const t of wizardTargets(ctx, 'anywhere', { attack: true })) {
      if (t.kind !== 'wizard') continue;
      const w = player(ctx.s, t.playerId);
      for (const [k, path] of reachable(ctx.s, w, ctx.energy + (ctx.def?.params?.reach ?? 3))) {
        if (!path.length) continue;
        out.push(vm(ctx.s, t, m('attacks.push', { name: w.name, pos: k }), { path }));
      }
    }
    return out;
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard' || !lands(s, f, f.target.playerId)) return;
    const w = player(s, f.target.playerId);
    for (const d of f.params.path as Dir[]) {
      if (!w.alive || !moveOne(s, w, d, { forced: true })) break;
    }
    log(s, 'move', m('attacks.forced', { name: w.name }), w.id);
  },
});

register('swap', {
  variants: (ctx) => wizardVariants(ctx, 'anywhere', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard' || !lands(s, f, f.target.playerId)) return;
    const me = player(s, f.casterId);
    const t = player(s, f.target.playerId);
    const a = me.pos;
    me.pos = t.pos;
    t.pos = a;
    log(s, 'swap', m('attacks.swap', { name: me.name, with: t.name }), me.id);
    s.turn.flags.noMove = true;
    enterSquare(s, me, t.pos);
    enterSquare(s, t, me.pos);
  },
});

/** Path length for Globe of Pain: around corners, blocked by movement-stopping things. */
export function globeDistance(s: GameState, from: Pos, to: Pos, casterId: string): number | null {
  const seen = new Map<string, number>([[posKey(from), 0]]);
  let frontier = [from];
  for (let i = 1; i <= 6; i++) {
    const next: Pos[] = [];
    for (const p of frontier)
      for (const d of DIRS) {
        const st = step(s.board, p, d);
        if (!st) continue;
        if (
          st.edges.some((k) => {
            const e = s.board.edges[k];
            return e && (e.kind === 'wall' || (e.kind === 'door' && e.homeOf !== casterId));
          })
        )
          continue;
        if (objectsAt(s, st.to).some((o) => MOVE_BLOCKING_OBJECTS.has(o.kind))) continue;
        const k = posKey(st.to);
        if (seen.has(k)) continue;
        seen.set(k, i);
        if (samePos(st.to, to)) return i;
        next.push(st.to);
      }
    frontier = next;
  }
  return null;
}

register('globe-of-pain', {
  variants: (ctx) =>
    wizardVariants(ctx, 'anywhere', { attack: true }).filter((x) => {
      if (x.target.kind !== 'wizard') return false;
      const w = player(ctx.s, x.target.playerId);
      return samePos(w.pos, ctx.origin) || globeDistance(ctx.s, ctx.origin, w.pos, ctx.casterId) !== null;
    }),
  resolve: (s, f) => {
    damageTarget(s, f, f.target, f.energy);
  },
});

register('waterbolt', {
  variants: (ctx) => {
    const out: Variant[] = [];
    const me = player(ctx.s, ctx.casterId);
    out.push(vm(ctx.s, { kind: 'wizard', playerId: me.id }, m('attacks.douse'), { damage: 0, self: true }));
    for (const t of wizardTargets(ctx, 'los', { attack: true })) {
      if (t.kind !== 'wizard') continue;
      const w = player(ctx.s, t.playerId);
      out.push(vm(ctx.s, t, m('attacks.water.damage', { name: w.name, n: ctx.energy }), { damage: ctx.energy }));
      const kb = DIRS.filter((d) => {
        if (samePos(w.pos, ctx.origin)) return true;
        const dx = w.pos.x - ctx.origin.x;
        const dy = w.pos.y - ctx.origin.y;
        const away: Dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
        return d === away;
      });
      for (const d of kb) {
        const to = (n: number) => {
          const path = knockbackPath(ctx.s, w.pos, d, n);
          const end = path[path.length - 1] ?? w.pos;
          return { row: end.y + 1, col: end.x + 1 };
        };
        out.push(vm(ctx.s, t, m('attacks.water.knock', { name: w.name, n: ctx.energy, dir: dirMsg(d), ...to(ctx.energy) }), { damage: 0, dir: d }));
        for (let k = 1; k < ctx.energy; k++) out.push(vm(ctx.s, t, m('attacks.water.both', { name: w.name, k, n: ctx.energy - k, dir: dirMsg(d), ...to(ctx.energy - k) }), { damage: k, dir: d }));
      }
    }
    for (const t of objectTargets(ctx, 'los')) out.push(v(ctx.s, t, undefined, { damage: ctx.energy }));
    return out;
  },
  isAttack: (f) => !f.params.self,
  resolve: (s, f) => {
    if (f.target.kind === 'wizard') {
      const t = player(s, f.target.playerId);
      if (!f.params.self && !lands(s, f, t.id)) return;
      waterAffects(s, t.id);
      if (f.params.damage > 0) hitWizard(s, f, t.id, f.params.damage, { element: 'water' });
      const kb = f.energy - (f.params.damage ?? 0);
      if (f.params.dir && kb > 0) {
        let kd: Dir = f.params.dir;
        for (let i = 0; i < kb && t.alive; i++) {
          const st = step(s.board, t.pos, kd);
          if (!st || !moveOne(s, t, kd, { forced: true, noDoors: true })) break;
          kd = st.dir;
        }
        log(s, 'move', m('attacks.knockedBack', { name: t.name }), t.id);
      }
      return;
    }
    if (f.target.kind === 'object') {
      const o = s.objects.find((x) => x.id === (f.target as any).objectId);
      if (o?.effectId) {
        // Fire objects affected by Waterbolt are destroyed
      }
    }
    damageTarget(s, f, f.target, f.params.damage ?? f.energy, { element: 'water' });
  },
});

register('heave-ho', {
  mundane: true,
  variants: (ctx) => {
    const me = player(ctx.s, ctx.casterId);
    if (!me.treasure) return [];
    const out: Variant[] = [...wizardTargets(ctx, 'los', { attack: true }), ...objectTargets(ctx, 'los')].map((t) => v(ctx.s, t));
    for (const t of squareTargets(ctx, 'los', (p) => !samePos(p, ctx.origin) && objectsAt(ctx.s, p).length === 0 && wizardsAt(ctx.s, p).length === 0)) out.push(v(ctx.s, t));
    return out;
  },
  resolve: (s, f) => {
    const me = player(s, f.casterId);
    if (!me.treasure) return;
    const tp = targetPos(s, f.target) ?? me.pos;
    let land = tp;
    if (f.target.kind === 'edge') {
      const [a, b] = edgeSquares(f.target.key);
      land = [a, b].filter((q) => onBoard(s.board, q)).sort((x, y) => manhattan(x, me.pos) - manhattan(y, me.pos))[0];
    }
    const dist = manhattan(me.pos, tp);
    const tid = me.treasure;
    me.treasure = null;
    const t = s.treasures.find((x) => x.id === tid)!;
    t.carriedBy = null;
    t.pos = { ...land };
    log(s, 'throw', m('attacks.heave', { name: me.name }), me.id, { target: f.target, land: { ...land } });
    if (f.target.kind !== 'square') damageTarget(s, f, f.target, dist, { magical: false });
  },
});

// Stretch's punch mode reuses the punch resolution.
export function stretchPunch(s: GameState, f: Frame) {
  resolvePunch(s, f);
}

export { evades, takeTreasure, canSee, inRange, isHome, Target };
