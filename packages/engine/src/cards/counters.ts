import { posKey, samePos } from '../board.js';
import { register, type CastCtx, type Variant } from '../registry.js';
import { rollDie } from '../rng.js';
import { canSee, createEffect, damageWizard, dropTreasure, objectsAt, wizardsAt } from '../rules.js';
import { cardDef, log, player } from '../state.js';
import { registerChoice } from '../engine.js';
import { borderTargets, frameIsLos, frameLabel, targetPos } from '../targeting.js';
import type { Frame, GameState } from '../types.js';
import { attackedBy, threatens } from './common.js';
import { knockbackEdges, lightningEdges } from './attacks.js';

function spellTarget(s: GameState, f: Frame, label?: string): Variant {
  return { target: { kind: 'spell', frameId: f.id }, label: label ?? `Counter ${frameLabel(s, f)}` };
}

function cancellable(s: GameState, f: Frame): boolean {
  void s;
  return !f.canceled && f.isSpell;
}

function uncancelable(f: Frame): boolean {
  return f.defId.endsWith('anti-anti');
}

function frameById(s: GameState, f: Frame): Frame | undefined {
  if (f.target.kind !== 'spell') return undefined;
  const id = f.target.frameId;
  return s.stack.find((x) => x.id === id);
}

function cancel(s: GameState, f: Frame): Frame | undefined {
  const t = frameById(s, f);
  if (t && !uncancelable(t)) {
    t.canceled = true;
    return t;
  }
  return undefined;
}

register('full-shield', {
  counterVariants: (ctx, f) =>
    cancellable(ctx.s, f) && !uncancelable(f) && f.casterId !== ctx.casterId && threatens(ctx.s, f, ctx.casterId) && !f.mods.area
      ? [spellTarget(ctx.s, f)]
      : [],
  resolve: (s, f) => {
    cancel(s, f);
  },
});

register('negate-neutral', {
  counterVariants: (ctx, f) =>
    cancellable(ctx.s, f) && !uncancelable(f) && f.casterId !== ctx.casterId && cardDef(ctx.s, f.cardId).type === 'neutral' ? [spellTarget(ctx.s, f)] : [],
  resolve: (s, f) => {
    cancel(s, f);
  },
});

register('absorb-spell', {
  counterVariants: (ctx, f) => (cancellable(ctx.s, f) && !uncancelable(f) && f.casterId !== ctx.casterId ? [spellTarget(ctx.s, f)] : []),
  resolve: (s, f) => {
    const t = cancel(s, f);
    if (t) t.mods.absorbedBy = f.casterId;
  },
});

register('anti-anti', {
  uncancelable: true,
  counterVariants: (ctx, f) => {
    if (!cancellable(ctx.s, f) || f.casterId === ctx.casterId) return [];
    if (cardDef(ctx.s, f.cardId).type !== 'counter' && !f.params.asCounter) return [];
    const orig = ctx.s.stack.find((x) => x.id === f.respondsTo);
    return orig && orig.casterId === ctx.casterId ? [spellTarget(ctx.s, f)] : [];
  },
  resolve: (s, f) => {
    cancel(s, f);
  },
});

register('backlash', {
  counterVariants: (ctx, f) =>
    cancellable(ctx.s, f) && !uncancelable(f) && f.isAttack && cardDef(ctx.s, f.cardId).type === 'attack' && attackedBy(ctx.s, f, ctx.casterId) && !f.mods.area
      ? [spellTarget(ctx.s, f)]
      : [],
  resolve: (s, f) => {
    const t = cancel(s, f);
    if (t) {
      const c = player(s, t.casterId);
      log(s, 'backlash', `Backlash! ${c.name} suffers ${t.energy} damage.`, c.id);
      damageWizard(s, c.id, t.energy, { magical: true, sourceId: null, isAttack: false });
    }
  },
});

register('shield', {
  counterVariants: (ctx, f) =>
    !f.canceled && f.kind !== 'pickup' && f.casterId !== ctx.casterId && threatens(ctx.s, f, ctx.casterId)
      ? [spellTarget(ctx.s, f, `Shield against ${frameLabel(ctx.s, f)} (-${ctx.energy + 2})`)]
      : [],
  resolve: (s, f) => {
    const t = frameById(s, f);
    if (t) t.reduce[f.casterId] = (t.reduce[f.casterId] ?? 0) + f.energy + 2;
  },
});

function earthBlocks(s: GameState, f: Frame, key: string): boolean {
  const tp = targetPos(s, f.target);
  if (!tp || f.target.kind === 'edge') return false;
  const e = s.board.edges[key];
  const prev = e.kind;
  e.kind = 'wall';
  const blocked = !canSee(s, f.origin, tp);
  e.kind = prev;
  return blocked;
}

/** Border lines an attack will move something across (Lightning Bolt path, Waterbolt knockback). */
function movementEdges(s: GameState, f: Frame): string[] {
  const key = f.defId.replace(/^[a-z]+-/, '');
  if (key === 'lightning-bolt' && f.params.dir) return lightningEdges(s, f.origin, f.params.dir, f.energy);
  if (key === 'waterbolt' && f.params.dir && f.target.kind === 'wizard') {
    const kb = f.energy - (f.params.damage ?? 0);
    const tid = f.target.playerId;
    const t = s.players.find((p) => p.id === tid);
    if (t && kb > 0) return knockbackEdges(s, t.pos, f.params.dir, kb);
  }
  return [];
}

register('wall-of-earth', {
  counterVariants: (ctx, f) => {
    if (f.canceled || !f.isAttack || f.casterId === ctx.casterId) return [];
    const out: Variant[] = [];
    // block the attack's line of sight: the attack is stopped
    if (frameIsLos(ctx.s, f) && (f.target.kind === 'wizard' || f.target.kind === 'object'))
      for (const t of borderTargets(ctx, 'los', (k) => ctx.s.board.edges[k].kind === 'open' && earthBlocks(ctx.s, f, k)))
        out.push({ target: { kind: 'spell', frameId: f.id }, params: { edge: (t as any).key }, label: `Raise earth wall at ${(t as any).key} (blocks the attack)` });
    // block movement the attack causes (FAQ): the wall stands for the whole attack
    const along = new Set(movementEdges(ctx.s, f));
    if (along.size)
      for (const t of borderTargets(ctx, 'los', (k) => along.has(k) && ctx.s.board.edges[k].kind === 'open'))
        if (!out.some((o) => o.params!.edge === (t as any).key))
          out.push({ target: { kind: 'spell', frameId: f.id }, params: { edge: (t as any).key, mode: 'move' }, label: `Raise earth wall at ${(t as any).key} (in the path)` });
    return out;
  },
  resolve: (s, f) => {
    const t = frameById(s, f);
    if (!t) return;
    if (f.params.mode === 'move') {
      t.mods.earth = [...(t.mods.earth ?? []), f.params.edge];
      log(s, 'block', 'A Wall of Earth rises in the path.', f.casterId);
      return;
    }
    if (earthBlocks(s, t, f.params.edge)) {
      t.canceled = true;
      log(s, 'block', 'A Wall of Earth blocks the attack and collapses.', f.casterId);
    }
  },
});

function homeSectorOwner(s: GameState, pos: { x: number; y: number }): string | undefined {
  const sq = s.board.squares[posKey(pos)];
  return sq ? s.board.sectors[sq.sector].ownerId : undefined;
}

register('ward', {
  counterVariants: (ctx, f) => {
    if (f.kind !== 'pickup' || f.target.kind !== 'treasure' || f.casterId === ctx.casterId) return [];
    const tid = f.target.treasureId;
    const t = ctx.s.treasures.find((x) => x.id === tid);
    return t && t.ownerId === ctx.casterId ? [{ target: { kind: 'wizard', playerId: f.casterId }, label: `Ward against ${player(ctx.s, f.casterId).name}` }] : [];
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard') return;
    const w = player(s, f.target.playerId);
    log(s, 'ward', `A Ward strikes ${w.name}!`, w.id);
    damageWizard(s, w.id, 3, { magical: true, sourceId: f.casterId, isAttack: false });
    if (!w.alive) return;
    const r = rollDie(s);
    log(s, 'roll', `${w.name} rolls ${r}.`, w.id, { value: r });
    if (r <= 2 && w.treasure) dropTreasure(s, w);
  },
});

register('fool-s-gold', {
  counterVariants: (ctx, f) => {
    if (f.kind !== 'pickup' || f.casterId === ctx.casterId) return [];
    const picker = player(ctx.s, f.casterId);
    return homeSectorOwner(ctx.s, picker.pos) === ctx.casterId ? [{ target: f.target, label: 'The treasure is a fake!' }] : [];
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'treasure') return;
    const tid = f.target.treasureId;
    const t = s.treasures.find((x) => x.id === tid);
    if (!t || !t.carriedBy) return;
    const picker = player(s, t.carriedBy);
    picker.treasure = null;
    t.carriedBy = null;
    t.pos = { ...picker.pos };
    if (s.players[s.turn.active].id === picker.id) s.turn.flags.endTurn = true;
    log(s, 'fools-gold', `Fool's Gold! ${picker.name}'s treasure was a fake.`, f.casterId);
    const options = Object.keys(s.board.squares)
      .filter((k) => homeSectorOwner(s, { x: +k.split(',')[0], y: +k.split(',')[1] }) === f.casterId && k !== posKey(picker.pos))
      .map((k) => ({ id: k, label: `Square ${k}` }));
    s.pending.push({ kind: 'choice', playerId: f.casterId, prompt: "Fool's Gold: hide the real treasure", options, handler: 'fools-gold', data: { tid } });
  },
});

registerChoice('fools-gold', (s, d, [k]) => {
  const t = s.treasures.find((x) => x.id === d.data.tid);
  if (!t || t.carriedBy) return;
  const [x, y] = k.split(',').map(Number);
  t.pos = { x, y };
});

/** Spells that "when attacked, you may cast this spell as a counter". */
export function whenAttacked(ctx: CastCtx, f: Frame, label: string): Variant[] {
  return attackedBy(ctx.s, f, ctx.casterId) && !f.canceled ? [{ target: { kind: 'wizard', playerId: ctx.casterId }, label }] : [];
}

register('featherweight', {
  counterVariants: (ctx, f) => whenAttacked(ctx, f, 'Become light as a feather'),
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
    log(s, 'feather', `${player(s, f.casterId).name} becomes light as a feather.`, f.casterId);
  },
});

export { samePos, objectsAt, wizardsAt };
