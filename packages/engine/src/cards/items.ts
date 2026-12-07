import { num } from '../custom/params.js';
import { edgeSquares, isAdjacentSquare, manhattan, onBoard, posKey } from '../board.js';
import { drawCards } from '../engine.js';
import { register } from '../registry.js';
import { canCreateAt, destroyEdge, endEffect, loseItemToDiscard, removeObject, objectsAt } from '../rules.js';
import { log, newId, player } from '../state.js';
import { m, objectMsg } from '../msg.js';
import { frameIsLos, inRange, objectTargets, squareTargets, targetLabel, targetPos } from '../targeting.js';
import type { Frame, GameState } from '../types.js';
import { damageTarget, owcTargets, threatens, v } from './common.js';

function consume(s: GameState, f: Frame) {
  const p = player(s, f.casterId);
  loseItemToDiscard(s, p, f.cardId);
}

register('large-rock', {
  itemUses: (ctx) => owcTargets(ctx, 'los').map((x) => ({ ...x, label: m('items.throw', { target: x.label }) })),
  useIsAttack: () => true,
  resolve: () => {},
  resolveUse: (s, f) => {
    const me = player(s, f.casterId);
    let land = targetPos(s, f.target) ?? me.pos;
    if (f.target.kind === 'edge') {
      const [a, b] = edgeSquares(f.target.key);
      land = [a, b].filter((q) => onBoard(s.board, q)).sort((x, y) => manhattan(x, me.pos) - manhattan(y, me.pos))[0];
    }
    if (f.target.kind === 'object') {
      const o = s.objects.find((x) => x.id === (f.target as any).objectId);
      if (o?.kind === 'stone-block') land = me.pos;
    }
    damageTarget(s, f, f.target, num(f, 'damage', 2), { magical: false });
    const i = me.items.indexOf(f.cardId);
    if (i >= 0) {
      me.items.splice(i, 1);
      s.objects.push({ id: newId(s, 'o'), kind: 'item', pos: { ...land }, cardId: f.cardId, cracks: 0 });
      log(s, 'throw', m('items.rockThuds'), me.id, { defId: s.cards[f.cardId]?.defId, target: f.target, land: { ...land } });
    }
  },
});

register('boomstone', {
  itemUses: (ctx) => owcTargets(ctx, 'los').map((x) => ({ ...x, label: m('items.throwBoomstone', { target: x.label }) })),
  useIsAttack: () => true,
  resolve: () => {},
  resolveUse: (s, f) => {
    consume(s, f);
    damageTarget(s, f, f.target, 4, { element: 'fire' });
  },
});

register('universal-solvent', {
  itemUses: (ctx) => {
    const out = objectTargets(ctx, 'los').map((t) => v(ctx.s, t, m('items.dissolve', { target: targetLabel(ctx.s, t) })));
    for (const o of ctx.s.objects)
      if ((o.kind === 'item' || o.kind === 'dust-cloud' || o.kind === 'tacks') && inRange(ctx, o.pos, 'los'))
        out.push(v(ctx.s, { kind: 'object', objectId: o.id }, m('items.dissolve', { target: objectMsg(o.kind, true) })));
    return out;
  },
  resolve: () => {},
  resolveUse: (s, f) => {
    consume(s, f);
    if (f.target.kind === 'edge') destroyEdge(s, f.target.key);
    else if (f.target.kind === 'object') {
      const o = s.objects.find((x) => x.id === (f.target as any).objectId);
      if (o?.effectId) endEffect(s, o.effectId, 'destroyed');
      else if (o) removeObject(s, o.id);
    }
    log(s, 'solvent', m('items.solvent'), f.casterId);
  },
});

register('null-powder', {
  itemUses: (ctx) => ctx.s.effects.map((e) => v(ctx.s, { kind: 'effect', effectId: e.id }, m('items.end', { target: targetLabel(ctx.s, { kind: 'effect', effectId: e.id }) }))),
  itemCounterUses: (ctx, f) =>
    !f.canceled && f.isSpell && f.casterId !== ctx.casterId && frameIsLos(ctx.s, f) && threatens(ctx.s, f, ctx.casterId) && !f.mods.area
      ? [{ target: { kind: 'spell', frameId: f.id }, label: m('items.nullPowder') }]
      : [],
  resolve: () => {},
  resolveUse: (s, f) => {
    consume(s, f);
    if (f.target.kind === 'effect') endEffect(s, f.target.effectId, 'dispelled');
    if (f.target.kind === 'spell') {
      const id = f.target.frameId;
      const t = s.stack.find((x) => x.id === id);
      if (t) t.canceled = true;
    }
  },
});

register('wizardblade', {
  itemUses: (ctx) => (ctx.boosted ? owcTargets(ctx, 'adjacent').map((x) => ({ ...x, label: m('items.strike', { target: x.label, n: ctx.energy }) })) : []),
  useIsAttack: () => true,
  resolve: () => {},
  resolveUse: (s, f) => {
    damageTarget(s, f, f.target, f.energy, { perPoint: true });
  },
});

register('handful-of-tacks', {
  itemUses: (ctx) =>
    squareTargets(
      ctx,
      'adjacent',
      (p) => canCreateAt(ctx.s, p) || (objectsAt(ctx.s, p).length === 0 && isAdjacentSquare(ctx.s.board, ctx.origin, p) && !ctx.s.players.some((w) => w.alive && posKey(w.pos) === posKey(p))),
    ).map((t) => v(ctx.s, t, m('items.scatterAt', { key: posKey((t as any).pos) }))),
  resolve: () => {},
  resolveUse: (s, f) => {
    if (f.target.kind !== 'square') return;
    const me = player(s, f.casterId);
    const i = me.items.indexOf(f.cardId);
    if (i < 0) return;
    me.items.splice(i, 1);
    s.objects.push({ id: newId(s, 'o'), kind: 'tacks', pos: { ...f.target.pos }, cardId: f.cardId, ownerId: me.id, cracks: 0 });
    log(s, 'tacks', m('items.scatters', { name: me.name }), me.id);
  },
});

register('brainstone', {
  resolve: () => {},
  onAcquire: (s, pid, cardId, firstTime) => {
    const flag = `brainstone:${cardId}`;
    if (!firstTime || s.turn.flags[flag]) return;
    const p = player(s, pid);
    log(s, 'draw', m('items.brainstone'), pid);
    drawCards(s, p, 2);
  },
  onLose: (s, pid) => {
    const p = player(s, pid);
    if (!p.alive || !p.hand.length) return;
    s.pending.push({ kind: 'discardToLimit', playerId: pid, count: Math.min(2, p.hand.length) });
  },
});
