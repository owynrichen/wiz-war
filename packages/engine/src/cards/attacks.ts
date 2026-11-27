import { DELTA, edgeSquares, manhattan, onBoard, posKey, samePos, step } from '../board.js';
import { evades, hitWizard, resolvePunch, takeTreasure } from '../engine.js';
import { register, type CastCtx, type Variant } from '../registry.js';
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
import { cardName, log, player } from '../state.js';
import { registerChoice } from '../engine.js';
import { english } from '../msg.js';
import { inRange, objectTargets, squareTargets, targetLabel as targetLabelFor, targetPos, wizardTargets } from '../targeting.js';
import type { Dir, Frame, GameState, PlayerState, Pos, Target } from '../types.js';
import { damageTarget, lands, owcTargets, v, waterAffects, wizardVariants } from './common.js';

const DIRS: Dir[] = ['N', 'E', 'S', 'W'];
const DIR_NAME: Record<Dir, string> = { N: 'north', E: 'east', S: 'south', W: 'west' };

// --- simple damage attacks --------------------------------------------------

register('fireball', {
  variants: (ctx) => owcTargets(ctx, 'los'),
  resolve: (s, f) => {
    damageTarget(s, f, f.target, 5, { element: 'fire' });
  },
});

register('powerthrust', {
  variants: (ctx) => owcTargets(ctx, 'los'),
  resolve: (s, f) => {
    damageTarget(s, f, f.target, f.energy + 2);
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
    return out.map((x) => ({ ...x, label: `${x.params!.mode === 'stun' ? 'Stun' : 'Damage'} ${x.label}` }));
  },
  resolve: (s, f) => {
    if (f.params.mode === 'stun' && f.target.kind === 'wizard') {
      if (lands(s, f, f.target.playerId)) {
        const t = player(s, f.target.playerId);
        t.stun += 2;
        log(s, 'stun', `${t.name} is stunned for 2 turns.`, t.id);
      }
      return;
    }
    damageTarget(s, f, f.target, f.energy);
  },
});

register('ka-bong', {
  variants: (ctx) => owcTargets(ctx, 'adjacent'),
  resolve: (s, f) => {
    const dealt = damageTarget(s, f, f.target, 4, { magical: false });
    if (dealt > 0 && f.target.kind === 'wizard') {
      const t = player(s, f.target.playerId);
      if (t.alive) {
        t.stun += 1;
        log(s, 'stun', `${t.name} is stunned.`, t.id);
      }
    }
  },
});

register('fire-darts', {
  variants: (ctx) => {
    const single = owcTargets(ctx, 'los');
    // with 2+ darts and 2+ possible targets, the darts may be split between targets
    return ctx.energy > 1 && single.length > 1 ? [...single, v(ctx.s, { kind: 'none' }, `Split ${ctx.energy} darts between targets`, { split: true })] : single;
  },
  onCast: (s, f) => {
    if (!f.params.split) return;
    const ctx = { s, casterId: f.casterId, cardId: f.cardId, energy: f.energy, origin: f.origin, aroundCorner: !!f.mods.aroundCorner, boosted: true, def: null as any };
    const targets = owcTargets(ctx as CastCtx, 'los');
    const options: { id: string; label: string }[] = [];
    targets.forEach((t, i) => {
      for (let d = 1; d <= f.energy; d++) options.push({ id: `${i}#${d}`, label: `${t.label} (dart ${d})` });
    });
    s.pending.push({
      kind: 'choice',
      playerId: f.casterId,
      prompt: `Fire Darts: aim your ${f.energy} darts (several may hit the same target)`,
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
  const counts = new Map<string, number>();
  for (const t of f.mods.darts as Target[]) counts.set(english(targetLabelFor(s, t)), (counts.get(english(targetLabelFor(s, t))) ?? 0) + 1);
  log(s, 'cast', `Fire Darts fly: ${[...counts].map(([l, n]) => `${n} at ${l}`).join(', ')}.`, f.casterId);
});

// --- curses -------------------------------------------------------------------

register('acid-bath', {
  variants: (ctx) => wizardVariants(ctx, 'los', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind === 'wizard' && lands(s, f, f.target.playerId)) {
      createEffect(s, f);
      log(s, 'curse', `${player(s, f.target.playerId).name} is drenched in acid.`, f.target.playerId);
    }
  },
});

register('slow-death', {
  variants: (ctx) => wizardVariants(ctx, 'los', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind === 'wizard' && lands(s, f, f.target.playerId)) {
      createEffect(s, f, { tokens: null });
      log(s, 'curse', `${player(s, f.target.playerId).name} is cursed with Slow Death.`, f.target.playerId);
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
    log(s, 'life', `${me.name} and ${t.name} share life (${me.life} / ${t.life}).`, me.id);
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
      prompt: 'Brain Burn: discard cards before suffering damage equal to the cards you keep.',
      options: [
        { id: 'keep', label: `Keep everything (${t.hand.length + maint} damage)` },
        { id: 'hand', label: `Discard your hand (${maint} damage)` },
        { id: 'all', label: 'Discard hand and end maintained spells (0 damage)' },
      ],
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
  log(s, 'brain-burn', `${t.name}'s mind burns.`, t.id);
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
      prompt: `Thought Steal: take up to 2 cards from ${t.name}'s hand.`,
      options: t.hand.map((c) => ({ id: c, label: cardName(s, c) })),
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
  log(s, 'steal', `${me.name} steals ${ids.length} card(s) from ${t.name}.`, me.id);
  requireHandLimit(s, me);
});

register('drop-object', {
  variants: (ctx) => {
    const out: Variant[] = [];
    for (const t of wizardTargets(ctx, 'los', { attack: true })) {
      if (t.kind !== 'wizard') continue;
      const w = player(ctx.s, t.playerId);
      if (w.treasure) out.push(v(ctx.s, t, `${w.name}: drop treasure`, { treasure: true }));
      for (const c of w.items) out.push(v(ctx.s, t, `${w.name}: drop ${cardName(ctx.s, c)}`, { item: c }));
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
      for (const c of w.items) out.push(v(ctx.s, t, `${w.name}: take ${cardName(ctx.s, c)}`, { item: c }));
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
    log(s, 'yoink', `${me.name} yoinks ${cardName(s, c)} from ${t.name}.`, me.id);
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
    log(s, 'storm', 'A psychic storm howls!', f.casterId);
    for (const q of squares) for (const w of wizardsAt(s, q)) hitWizard(s, f, w.id, f.energy, { unevadable: true });
  },
});

/** Border lines a Lightning Bolt crosses (used to offer Wall of Earth placements). */
export function lightningEdges(s: GameState, from: Pos, dir: Dir, n: number): string[] {
  const out: string[] = [];
  lightningPath(s, from, dir, n, out);
  return [...new Set(out)];
}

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

function lightningPath(s: GameState, from: Pos, dir: Dir, n: number, crossed?: string[]): Pos[] {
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
  variants: (ctx) => DIRS.map((d) => v(ctx.s, { kind: 'none' }, `Shoot ${DIR_NAME[d]}`, { dir: d })),
  resolve: (s, f) => {
    const path = lightningPath(s, f.origin, f.params.dir, f.energy);
    const stunned = new Set<string>();
    for (const q of path) {
      for (const w of wizardsAt(s, q)) {
        const dealt = hitWizard(s, f, w.id, 3, { element: 'lightning' });
        if (dealt > 0) stunned.add(w.id);
      }
    }
    for (const id of stunned) {
      const w = player(s, id);
      if (w.alive) {
        w.stun += 1;
        log(s, 'stun', `${w.name} is stunned by the lightning.`, id);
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
      for (const [k, path] of reachable(ctx.s, w, ctx.energy + 3)) {
        if (!path.length) continue;
        out.push(v(ctx.s, t, `Push ${w.name} to ${k}`, { path }));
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
    log(s, 'move', `${w.name} is forced to move.`, w.id);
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
    log(s, 'swap', `${me.name} swaps places with ${t.name}.`, me.id);
    s.turn.flags.noMove = true;
    enterSquare(s, me, t.pos);
    enterSquare(s, t, me.pos);
  },
});

/** Path length for Globe of Pain: around corners, blocked by movement-stopping things. */
function globeDistance(s: GameState, from: Pos, to: Pos, casterId: string): number | null {
  const seen = new Map<string, number>([[posKey(from), 0]]);
  let frontier = [from];
  for (let i = 1; i <= 6; i++) {
    const next: Pos[] = [];
    for (const p of frontier)
      for (const d of DIRS) {
        const st = step(s.board, p, d);
        if (!st) continue;
        if (st.edges.some((k) => {
          const e = s.board.edges[k];
          return e && (e.kind === 'wall' || (e.kind === 'door' && e.homeOf !== casterId));
        })) continue;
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
    out.push(v(ctx.s, { kind: 'wizard', playerId: me.id }, 'Douse yourself', { damage: 0, self: true }));
    for (const t of wizardTargets(ctx, 'los', { attack: true })) {
      if (t.kind !== 'wizard') continue;
      const w = player(ctx.s, t.playerId);
      out.push(v(ctx.s, t, `${w.name}: ${ctx.energy} damage`, { damage: ctx.energy }));
      const kb = DIRS.filter((d) => {
        if (samePos(w.pos, ctx.origin)) return true;
        const dx = w.pos.x - ctx.origin.x;
        const dy = w.pos.y - ctx.origin.y;
        const away: Dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
        return d === away;
      });
      for (const d of kb) {
        out.push(v(ctx.s, t, `${w.name}: knock back ${ctx.energy} ${DIR_NAME[d]}`, { damage: 0, dir: d }));
        for (let k = 1; k < ctx.energy; k++)
          out.push(v(ctx.s, t, `${w.name}: ${k} damage, knock back ${ctx.energy - k} ${DIR_NAME[d]}`, { damage: k, dir: d }));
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
        log(s, 'move', `${t.name} is knocked back.`, t.id);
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
    for (const t of squareTargets(ctx, 'los', (p) => !samePos(p, ctx.origin) && objectsAt(ctx.s, p).length === 0 && wizardsAt(ctx.s, p).length === 0))
      out.push(v(ctx.s, t));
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
    log(s, 'throw', `${me.name} heaves a treasure!`, me.id);
    if (f.target.kind !== 'square') damageTarget(s, f, f.target, dist, { magical: false });
  },
});

// Stretch's punch mode reuses the punch resolution.
export function stretchPunch(s: GameState, f: Frame) {
  resolvePunch(s, f);
}

export { evades, takeTreasure, canSee, inRange, isHome, Target };
