import { num } from '../custom/params.js';
import { SQUARES_MOVED, type SquareMove } from '../hooks.js';
import { DELTA, edgeKeyOf, isAdjacentSquare, manhattan, onBoard, posKey, samePos, sectorToBoard, SECTOR_SIZE, step } from '../board.js';
import { adjustSpeed, drawCards, registerChoice, resolvePunch, takeTreasure, treasureGlued, objectGlued } from '../engine.js';
import { implKey, register, type CastCtx, type Variant } from '../registry.js';
import { registerCue } from '../cues.js';
import { rollDie, shuffle } from '../rng.js';
import {
  canCreateAt,
  canSee,
  checkStep,
  createEdge,
  createEffect,
  destroyEdge,
  dropItem,
  dropTreasure,
  edgeAdjacentWizards,
  effectKey,
  endEffect,
  enterSquare,
  form,
  gainItem,
  healWizard,
  isHome,
  loseItemToDiscard,
  objectsAt,
  requireHandLimit,
  squareEmpty,
  treasuresAt,
  damageWizard,
  MOVE_BLOCKING_OBJECTS,
  wizardsAt,
} from '../rules.js';
import { card, english, m, type Msg } from '../msg.js';
import { objectMsg } from '../msg.js';
import { cardDef, log, newId, player } from '../state.js';
import { borderTargets, inRange, objectTargets, squareTargets, targetLabel, wizardTargets } from '../targeting.js';
import type { Dir, Frame, GameState, PlayerId, Pos, Target } from '../types.js';
import { damageTarget, edgesBordering, otherSide, owcTargets, selfTarget, transform, v, waterAffects, wizardVariants } from './common.js';
import { whenAttacked } from './counters.js';
import { teleportWizard } from '../hexes.js';

const DIRS: Dir[] = ['N', 'E', 'S', 'W'];

const selfOnly = (ctx: CastCtx): Variant[] => [v(ctx.s, selfTarget(ctx), m('neutral.yourself'))];

// --- walls & doors ------------------------------------------------------------

const createWall = {
  variants: (ctx: CastCtx) =>
    borderTargets(ctx, 'los', (k) => {
      const e = ctx.s.board.edges[k];
      return e.kind === 'open' && !e.overlay;
    }).map((t) => v(ctx.s, t, m('neutral.wallAt', { key: (t as any).key }))),
  resolve: (s: GameState, f: Frame) => {
    if (f.target.kind !== 'edge') return;
    const key = f.target.key;
    const e = s.board.edges[key];
    if (!e || e.kind !== 'open' || e.overlay) return;
    const eff = createEffect(s, f, { tokens: null });
    createEdge(s, key, 'wall', eff.id, { material: 'stone' });
    log(s, 'create', m('neutral.stoneWall'), f.casterId);
  },
};
register('create-wall', createWall);

register('destroy-wall', {
  variants: (ctx) =>
    objectTargets(ctx, 'los')
      .filter((t) => t.kind === 'edge')
      .map((t) => v(ctx.s, t, m('neutral.destroy', { target: targetLabel(ctx.s, t), key: (t as any).key }))),
  resolve: (s, f) => {
    if (f.target.kind !== 'edge') return;
    const key = f.target.key;
    const near = edgeAdjacentWizards(s, key);
    destroyEdge(s, key);
    const splash = num(f, 'splash', 2);
    for (const w of near) {
      if (splash <= 0) break;
      log(s, 'damage', m('neutral.rubble', { name: w.name }), w.id);
      damageWizard(s, w.id, splash, { magical: false, sourceId: f.casterId, isAttack: false });
    }
  },
});

register('wallivore', {
  variants: (ctx) =>
    edgesBordering(ctx.s, ctx.origin)
      .filter((k) => {
        const e = ctx.s.board.edges[k];
        return e.kind === 'wall' && e.maxCracks !== null && (!e.material || e.material === 'stone');
      })
      .map((k) => v(ctx.s, { kind: 'edge', key: k }, m('neutral.eatWall', { key: k }))),
  resolve: (s, f) => {
    if (f.target.kind !== 'edge') return;
    destroyEdge(s, f.target.key);
    healWizard(s, f.casterId, 2);
    log(s, 'heal', m('neutral.devours', { name: player(s, f.casterId).name }), f.casterId, { amount: 2 });
  },
});

register('pass-through-wall', {
  variants: (ctx) =>
    edgesBordering(ctx.s, ctx.origin)
      .filter((k) => {
        const e = ctx.s.board.edges[k];
        return e.kind !== 'open' && otherSide(ctx.s, k, ctx.origin) !== null;
      })
      .map((k) => v(ctx.s, { kind: 'edge', key: k }, m('neutral.passThrough', { key: k }))),
  resolve: (s, f) => {
    if (f.target.kind !== 'edge') return;
    const me = player(s, f.casterId);
    const to = otherSide(s, f.target.key, me.pos);
    if (!to || objectsAt(s, to).some((o) => MOVE_BLOCKING_OBJECTS.has(o.kind))) return;
    const from = me.pos;
    me.pos = { ...to };
    log(s, 'move', m('neutral.passesThrough', { name: me.name }), me.id);
    enterSquare(s, me, from);
  },
});

register('create-door', {
  variants: (ctx) =>
    borderTargets(ctx, 'los', (k) => {
      const e = ctx.s.board.edges[k];
      return (e.kind === 'open' && !e.overlay) || (e.kind === 'wall' && e.maxCracks !== null && (!e.material || e.material === 'stone'));
    }).map((t) => v(ctx.s, t, m('neutral.doorAt', { key: (t as any).key }))),
  resolve: (s, f) => {
    if (f.target.kind !== 'edge') return;
    const eff = createEffect(s, f, { tokens: null });
    createEdge(s, f.target.key, 'door', eff.id, { homeOf: f.casterId });
    log(s, 'create', m('neutral.doorAppears'), f.casterId);
  },
});

function doorTargets(ctx: CastCtx, filter: (k: string) => boolean = () => true): Variant[] {
  return edgesBordering(ctx.s, ctx.origin)
    .filter((k) => ctx.s.board.edges[k].kind === 'door' && filter(k))
    .map((k) => v(ctx.s, { kind: 'edge', key: k }, m('neutral.doorAt', { key: k })));
}

function unlock(s: GameState, key: string) {
  const e = s.board.edges[key];
  if (!e || e.kind !== 'door' || e.sealed) return;
  s.turn.flags.unlocked = [...(s.turn.flags.unlocked ?? []), key];
  log(s, 'unlock', m('neutral.unlocked'), s.players[s.turn.active].id);
}

register('pick-lock', {
  mundane: true,
  variants: (ctx) => doorTargets(ctx, (k) => !ctx.s.board.edges[k].sealed && ctx.s.board.edges[k].homeOf !== ctx.casterId),
  resolve: (s, f) => {
    if (f.target.kind === 'edge') unlock(s, f.target.key);
  },
});

register('master-key', {
  itemUses: (ctx) => doorTargets(ctx, (k) => !ctx.s.board.edges[k].sealed && ctx.s.board.edges[k].homeOf !== ctx.casterId && !(ctx.s.turn.flags.unlocked ?? []).includes(k)),
  resolve: () => {},
  resolveUse: (s, f) => {
    if (f.target.kind === 'edge') unlock(s, f.target.key);
  },
});

register('seal-door', {
  variants: (ctx) => doorTargets(ctx, (k) => !ctx.s.board.edges[k].sealed),
  resolve: (s, f) => {
    if (f.target.kind !== 'edge') return;
    const e = s.board.edges[f.target.key];
    if (!e || e.kind !== 'door') return;
    const eff = createEffect(s, f, { tokens: null });
    e.sealed = true;
    e.sealedBy = eff.id;
    log(s, 'seal', m('neutral.sealed'), f.casterId);
  },
});

register('wall-of-fire', {
  variants: (ctx) =>
    borderTargets(ctx, 'los', (k) => {
      const e = ctx.s.board.edges[k];
      // a Wall of Fire burns away a Classic Grimoire Wall of Shadow on its line
      return e.kind === 'open' && (!e.overlay || e.overlay === 'shadow');
    }).map((t) => v(ctx.s, t, m('neutral.wallOfFireAt', { key: (t as any).key }))),
  counterVariants: (ctx, f) =>
    !f.canceled && f.isSpell && f.casterId !== ctx.casterId && cardDef(ctx.s, f.cardId).traits.includes('Water') ? [{ target: { kind: 'spell', frameId: f.id }, label: m('neutral.cancelWater') }] : [],
  resolve: (s, f) => {
    if (f.target.kind === 'spell') {
      const id = f.target.frameId;
      const t = s.stack.find((x) => x.id === id);
      if (t) t.canceled = true;
      log(s, 'cancel', m('neutral.fireWater'), f.casterId);
      return;
    }
    if (f.target.kind !== 'edge') return;
    const e = s.board.edges[f.target.key];
    if (e?.overlay === 'shadow' && e.overlayBy) endEffect(s, e.overlayBy, 'destroyed');
    if (!e || e.kind !== 'open' || e.overlay) return;
    const eff = createEffect(s, f, { tokens: null });
    e.overlay = 'fire';
    e.overlayBy = eff.id;
    log(s, 'create', m('neutral.wallOfFire'), f.casterId);
  },
});

// --- creations in squares ---------------------------------------------------------

function creation(kind: string) {
  return {
    variants: (ctx: CastCtx) => squareTargets(ctx, 'los', (p) => canCreateAt(ctx.s, p)).map((t) => v(ctx.s, t, m('neutral.creationAt', { kind, pos: posKey((t as any).pos) }))),
    resolve: (s: GameState, f: Frame) => {
      if (f.target.kind !== 'square' || !canCreateAt(s, f.target.pos)) return;
      const eff = createEffect(s, f, { tokens: null });
      s.objects.push({ id: newId(s, 'o'), kind, pos: { ...f.target.pos }, effectId: eff.id, ownerId: f.casterId, cracks: 0 });
      log(s, 'create', m('neutral.creationAppears', { kind }), f.casterId);
    },
  };
}
register('rosebush', creation('rosebush'));
register('thornbush', creation('thornbush'));
register('stone-block', creation('stone-block'));
register('dust-cloud', creation('dust-cloud'));

function trapSquares(s: GameState): string[] {
  return Object.keys(s.board.squares).filter((k) => {
    const p = { x: +k.split(',')[0], y: +k.split(',')[1] };
    return squareEmpty(s, p) && !isHome(s, p) && objectsAt(s, p).length === 0;
  });
}

register('booby-trap', {
  variants: (ctx) => (trapSquares(ctx.s).length ? [v(ctx.s, { kind: 'none' }, m('neutral.placeTraps'))] : []),
  resolve: (s, f) => {
    const squares = trapSquares(s);
    if (!squares.length) return;
    const eff = createEffect(s, f, { tokens: null });
    const n = Math.min(4, squares.length);
    s.pending.push({
      kind: 'choice',
      playerId: f.casterId,
      prompt: english(m('neutral.boobyTrapSquares', { n })),
      promptMsg: m('neutral.boobyTrapSquares', { n }),
      options: squares.map(squareOption),
      pick: n,
      handler: 'booby-trap-squares',
      data: { effectId: eff.id },
    });
  },
});

function squareOption(k: string) {
  const msg = m('neutral.square', { key: k });
  return { id: k, label: english(msg), msg };
}

registerChoice('booby-trap-squares', (s, d, ids) => {
  s.pending.unshift({
    kind: 'choice',
    playerId: d.playerId,
    prompt: english(m('neutral.boobyTrapReal')),
    promptMsg: m('neutral.boobyTrapReal'),
    options: ids.map(squareOption),
    handler: 'booby-trap-real',
    data: { effectId: d.data.effectId, squares: ids },
  });
});

registerChoice('booby-trap-real', (s, d, [real]) => {
  if (!s.effects.some((e) => e.id === d.data.effectId)) return;
  for (const k of d.data.squares as string[]) {
    const [x, y] = k.split(',').map(Number);
    s.objects.push({ id: newId(s, 'o'), kind: 'trap', pos: { x, y }, effectId: d.data.effectId, ownerId: d.playerId, cracks: 0, data: { real: k === real } });
  }
  log(s, 'create', m('neutral.trapsHidden'), d.playerId);
});

register('glue', {
  variants: (ctx) => {
    const out: Variant[] = [];
    for (const o of ctx.s.objects)
      if (o.kind !== 'trap' && inRange(ctx, o.pos, 'los'))
        out.push(v(ctx.s, { kind: 'object', objectId: o.id }, m('neutral.glue', { thing: o.kind === 'item' ? card(ctx.s.cards[o.cardId!].defId) : objectMsg(o.kind, true) })));
    for (const t of ctx.s.treasures)
      if (!t.carriedBy && t.pos && inRange(ctx, t.pos, 'los'))
        out.push(v(ctx.s, { kind: 'treasure', treasureId: t.id }, m('neutral.glueTreasure', { colour: m('colour', { c: player(ctx.s, t.ownerId).color }) })));
    return out.filter((x) => !(x.target.kind === 'treasure' && treasureGlued(ctx.s, x.target.treasureId)) && !(x.target.kind === 'object' && objectGlued(ctx.s, x.target.objectId)));
  },
  resolve: (s, f) => {
    createEffect(s, f);
    log(s, 'glue', m('neutral.glued'), f.casterId);
  },
});

// --- spells on spells ------------------------------------------------------------

register('dispel', {
  variants: (ctx) =>
    ctx.s.effects
      .filter((e) => cardDef(ctx.s, e.cardId).type !== 'item')
      .map((e) => v(ctx.s, { kind: 'effect', effectId: e.id }, m('neutral.dispel', { target: targetLabel(ctx.s, { kind: 'effect', effectId: e.id }) }))),
  resolve: (s, f) => {
    if (f.target.kind === 'effect') endEffect(s, f.target.effectId, 'dispelled');
  },
});

// --- global spells ------------------------------------------------------------------

function globalSpell(key: string, onCast?: (s: GameState, f: Frame) => void, counterLabel?: Msg) {
  return {
    variants: (ctx: CastCtx) => (ctx.s.effects.some((e) => effectKey(e) === key) ? [] : [v(ctx.s, { kind: 'none' }, m('neutral.entireBoard'))]),
    counterVariants: counterLabel
      ? (ctx: CastCtx, f: Frame) => (ctx.s.effects.some((e) => effectKey(e) === key) ? [] : whenAttacked(ctx, f, counterLabel).map((x) => ({ ...x, target: { kind: 'none' } as Target })))
      : undefined,
    resolve: (s: GameState, f: Frame) => {
      createEffect(s, f, { target: { kind: 'none' } });
      onCast?.(s, f);
    },
  };
}

register(
  'flood',
  globalSpell(
    'flood',
    (s) => {
      log(s, 'global', m('neutral.flood'));
      for (const e of [...s.effects]) if (cardDef(s, e.cardId).traits.includes('Fire') && s.effects.includes(e)) endEffect(s, e.id, 'washed away');
      for (const fr of s.stack) if (fr.cardId && cardDef(s, fr.cardId).traits.includes('Fire')) fr.canceled = true;
      for (const p of s.players) for (const c of [...p.items]) if (cardDef(s, c).traits.includes('Fire')) loseItemToDiscard(s, p, c);
      for (const p of s.players) if (p.alive) waterAffects(s, p.id);
    },
    m('neutral.floodCounter'),
  ),
);
register(
  'fog',
  globalSpell('fog', (s) => log(s, 'global', m('neutral.fog'))),
);
register(
  'gravity',
  globalSpell('gravity', (s) => {
    log(s, 'global', m('neutral.gravity'));
    for (const p of s.players) {
      if (!p.alive) continue;
      if (p.treasure) dropTreasure(s, p);
      for (const c of [...p.items]) dropItem(s, p, c);
    }
  }),
);

// --- self buffs & transformations ---------------------------------------------------------

function selfEffect(key: string, counterLabel?: Msg) {
  return {
    variants: selfOnly,
    counterVariants: counterLabel ? (ctx: CastCtx, f: Frame) => whenAttacked(ctx, f, counterLabel) : undefined,
    resolve: (s: GameState, f: Frame) => {
      createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
      log(s, key, m(`neutral.self.${key}`, { name: player(s, f.casterId).name }), f.casterId);
    },
  };
}
register('pain-link', selfEffect('pain-link', m('neutral.counter.pain-link')));
register('invisible', selfEffect('invisible', m('neutral.counter.invisible')));
register('shatter', selfEffect('shatter'));
register('stone-spikes', {
  ...selfEffect('stone-spikes'),
  itemUses: (ctx: CastCtx) => owcTargets(ctx, 'los').map((x) => ({ ...x, label: m('neutral.throwSpike', { target: x.label }) })),
  // the spell targets the caster, but each spike is thrown at a target in LOS
  los: (f: Frame) => f.kind === 'use',
  useIsAttack: () => true,
  resolveUse: (s: GameState, f: Frame) => {
    damageTarget(s, f, f.target, 3, { magical: false });
  },
});
register('homunculus', {
  variants: selfOnly,
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId }, data: { life: f.energy } });
    log(s, 'create', m('neutral.homunculus', { name: player(s, f.casterId).name, n: f.energy }), f.casterId);
  },
});

register('adrenaline', {
  variants: (ctx) => wizardVariants(ctx, 'los', { self: true }),
  resolve: (s, f) => {
    createEffect(s, f);
    log(s, 'buff', m('neutral.adrenaline', { target: targetLabel(s, f.target) }), f.casterId);
  },
});

register('strength', {
  variants: selfOnly,
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
    log(s, 'buff', m('neutral.strength', { name: player(s, f.casterId).name }), f.casterId);
  },
  itemUses: (ctx) => {
    const me = player(ctx.s, ctx.casterId);
    const out: Variant[] = [];
    for (const w of wizardsAt(ctx.s, me.pos)) {
      if (w.id === me.id || form(ctx.s, w) === 'mist-body') continue;
      if (w.treasure && !me.treasure) out.push(v(ctx.s, { kind: 'wizard', playerId: w.id }, m('neutral.tearTreasure', { name: w.name }), { treasure: true }));
      for (const c of w.items) out.push(v(ctx.s, { kind: 'wizard', playerId: w.id }, m('neutral.tearItem', { card: card(ctx.s.cards[c].defId), name: w.name }), { item: c }));
    }
    return out;
  },
  useIsAttack: () => true,
  resolveUse: (s, f) => {
    if (f.target.kind !== 'wizard') return;
    const me = player(s, f.casterId);
    const w = player(s, f.target.playerId);
    const r = rollDie(s, { roller: me.id, purpose: 'tear' });
    log(s, 'roll', m('neutral.tearRoll', { name: me.name, n: r }), me.id, { value: r });
    if (r < 2) return;
    if (f.params.treasure && w.treasure && !me.treasure) {
      const tid = w.treasure;
      w.treasure = null;
      const t = s.treasures.find((x) => x.id === tid)!;
      t.carriedBy = me.id;
      me.treasure = tid;
    } else if (f.params.item && w.items.includes(f.params.item)) {
      w.items.splice(w.items.indexOf(f.params.item), 1);
      gainItem(s, me, f.params.item, false);
      requireHandLimit(s, me);
    }
  },
});

function formSpell(counterLabel?: Msg) {
  return {
    variants: selfOnly,
    counterVariants: counterLabel ? (ctx: CastCtx, f: Frame) => whenAttacked(ctx, f, counterLabel) : undefined,
    resolve: (s: GameState, f: Frame) => {
      const def = cardDef(s, f.cardId);
      transform(s, f, f.casterId, def.duration === 'permanent' ? null : undefined);
      log(s, 'transform', m(`neutral.form.${implKey(def.id)}`, { name: player(s, f.casterId).name }), f.casterId);
      const me = player(s, f.casterId);
      // only one transformation at a time; new forms may restrict movement
      if (form(s, me) === 'big-man-form') {
        // big man cannot share a square: others in his square are not affected until he moves
      }
    },
  };
}
register('big-man-form', formSpell());
register('golem-form', formSpell());
register('werewolf-form', formSpell());
register('slime-form', formSpell());
register('gnome-form', formSpell(m('neutral.counter.gnome-form')));
register('mist-body', formSpell());
register('extra-arms', {
  variants: selfOnly,
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
    log(s, 'buff', m('neutral.extraArms', { name: player(s, f.casterId).name }), f.casterId);
  },
});

register('disease', {
  variants: selfOnly,
  isAttack: () => true,
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
    log(s, 'disease', m('neutral.disease', { name: player(s, f.casterId).name }), f.casterId);
  },
});

// --- movement spells -------------------------------------------------------------------

register('mad-dash', {
  variants: selfOnly,
  resolve: (s, f) => {
    const me = player(s, f.casterId);
    if (s.players[s.turn.active].id === me.id && s.turn.movement > 0) s.turn.movement *= 2;
    if (me.treasure) dropTreasure(s, me);
    s.turn.flags.noTreasure = true;
    log(s, 'move', m('neutral.madDash', { name: me.name }), me.id);
  },
});

function windriderStops(s: GameState, from: Pos, dir: Dir, pid: PlayerId): Pos[] {
  const out: Pos[] = [];
  let cur = from;
  let d = dir;
  const me = player(s, pid);
  for (let i = 0; i < 40; i++) {
    const st = step(s.board, cur, d);
    if (!st) break;
    if (
      st.edges.some((k) => {
        const e = s.board.edges[k];
        return e && (e.kind === 'wall' || (e.kind === 'door' && e.homeOf !== pid && !(s.turn.flags.unlocked ?? []).includes(k)));
      })
    )
      break;
    if (objectsAt(s, st.to).some((o) => o.kind === 'stone-block')) break;
    if (samePos(st.to, from) || out.some((p) => samePos(p, st.to))) break;
    cur = st.to;
    d = st.dir;
    out.push(cur);
  }
  void me;
  return out;
}

registerCue('windrider', (s, pid, origin, a) => {
  const stops = windriderStops(s, origin, (a.params as { dir: Dir }).dir, pid);
  const dest = a.target?.kind === 'square' ? a.target.pos : null;
  const i = dest ? stops.findIndex((p) => samePos(p, dest)) : -1;
  return i >= 0 ? stops.slice(0, i + 1) : stops;
});

register('windrider', {
  variants: (ctx) => {
    const out: Variant[] = [];
    for (const d of DIRS)
      windriderStops(ctx.s, ctx.origin, d, ctx.casterId).forEach((p, i) =>
        out.push(v(ctx.s, { kind: 'square', pos: p }, m('neutral.windrider', { dir: d, n: i + 1, row: p.y + 1, col: p.x + 1 }), { dir: d })),
      );
    return out;
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'square') return;
    const me = player(s, f.casterId);
    const stops = windriderStops(s, me.pos, f.params.dir, me.id);
    const dest = f.target.pos;
    if (!stops.some((p) => samePos(p, dest))) return;
    const from = me.pos;
    me.pos = { ...dest };
    log(s, 'move', m('neutral.ridesWind', { name: me.name }), me.id);
    enterSquare(s, me, from);
  },
});

function teleportDests(s: GameState, from: Pos): Pos[] {
  const seen = new Set<string>([posKey(from)]);
  let frontier = [from];
  const out: Pos[] = [];
  for (let i = 0; i < 4; i++) {
    const next: Pos[] = [];
    for (const p of frontier)
      for (const d of DIRS) {
        const st = step(s.board, p, d);
        if (!st || seen.has(posKey(st.to))) continue;
        seen.add(posKey(st.to));
        next.push(st.to);
        if (!objectsAt(s, st.to).some((o) => o.kind === 'stone-block')) out.push(st.to);
      }
    frontier = next;
  }
  return out;
}

/** The teleport rule option (Malefic Curses' rule as a house rule, wiz-war-pjh.4): 1 to 4 squares in a straight line,
 * wrapping at edges and portals; the landing square is where the line ends (a Stone Block there bumps him on). */
function straightTeleports(s: GameState, from: Pos): { pos: Pos; dir: Dir; n: number }[] {
  const out: { pos: Pos; dir: Dir; n: number }[] = [];
  for (const d0 of DIRS) {
    let at = from;
    let d = d0;
    for (let n = 1; n <= 4; n++) {
      const st = step(s.board, at, d);
      if (!st) break;
      at = st.to;
      d = st.dir;
      if (!samePos(at, from)) out.push({ pos: at, dir: d0, n });
    }
  }
  return out;
}

const teleportOptions = (s: GameState, from: Pos): { target: Target; params?: Record<string, any>; label: Msg }[] =>
  s.options?.teleportRule
    ? straightTeleports(s, from).map((t) => ({
        target: { kind: 'square', pos: t.pos } as Target,
        params: { dir: t.dir, n: t.n },
        label: m('neutral.teleportLine', { pos: posKey(t.pos), dir: t.dir, n: t.n }),
      }))
    : teleportDests(s, from).map((p) => ({ target: { kind: 'square', pos: p } as Target, label: m('neutral.teleportTo', { pos: posKey(p) }) }));

register('teleport', {
  variants: (ctx) => (ctx.s.turn.flags.noMove ? [] : teleportOptions(ctx.s, ctx.origin).map((o) => v(ctx.s, o.target, o.label, o.params))),
  counterVariants: (ctx, f) => {
    if (!whenAttackedOk(ctx, f)) return [];
    const me = player(ctx.s, ctx.casterId);
    return teleportOptions(ctx.s, me.pos).map((o) => ({ target: o.target, params: { ...(o.params ?? {}), frame: f.id }, label: o.label }));
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'square') return;
    const me = player(s, f.casterId);
    const from = me.pos;
    if (s.options?.teleportRule && f.params.dir) {
      teleportWizard(s, me, f.params.dir, f.params.n ?? 1);
      if (!f.params.asCounter) s.turn.flags.noMove = true;
      evadeIfHidden(s, f, me);
      return;
    }
    me.pos = { ...f.target.pos };
    log(s, 'move', m('neutral.teleports', { name: me.name }), me.id, { teleport: true, from: { ...from }, to: { ...me.pos } });
    if (!f.params.asCounter) s.turn.flags.noMove = true;
    enterSquare(s, me, from);
    evadeIfHidden(s, f, me);
  },
});

/** Teleport as a counter: a line-of-sight attack that can no longer see him is evaded. */
function evadeIfHidden(s: GameState, f: Frame, me: { id: string; name: string; pos: Pos }) {
  if (!f.params.frame) return;
  const atk = s.stack.find((x) => x.id === f.params.frame);
  if (atk && !canSee(s, atk.origin, me.pos)) {
    atk.mods.evaded = [...(atk.mods.evaded ?? []), me.id];
    log(s, 'evade', m('neutral.teleportsOut', { name: me.name }), me.id);
  }
}

function whenAttackedOk(ctx: CastCtx, f: Frame) {
  return whenAttacked(ctx, f, '').length > 0;
}

register('stretch', {
  variants: (ctx) => {
    const { s } = ctx;
    const me = player(s, ctx.casterId);
    const out: Variant[] = [];
    if (s.turn.movement >= 1)
      for (const o of s.objects)
        if (o.kind === 'item' && !objectGlued(s, o.id) && inRange(ctx, o.pos, 'los'))
          out.push(v(s, { kind: 'object', objectId: o.id }, m('neutral.grab', { card: card(s.cards[o.cardId!].defId) }), { mode: 'pickup' }));
    if (!me.treasure && !s.turn.flags.noTreasure)
      for (const t of s.treasures)
        if (!t.carriedBy && t.pos && !treasureGlued(s, t.id) && inRange(ctx, t.pos, 'los'))
          out.push(v(s, { kind: 'treasure', treasureId: t.id }, m('neutral.grabTreasure', { colour: m('colour', { c: player(s, t.ownerId).color }) }), { mode: 'pickup' }));
    const squares = squareTargets(ctx, 'los', () => true);
    for (const sq of squares) {
      if (sq.kind !== 'square') continue;
      if (me.treasure) out.push(v(s, sq, m('neutral.dropTreasureAt', { pos: posKey(sq.pos) }), { mode: 'drop', treasure: true }));
      for (const c of me.items) out.push(v(s, sq, m('neutral.dropAt', { card: card(s.cards[c].defId), pos: posKey(sq.pos) }), { mode: 'drop', item: c }));
    }
    for (const t of wizardTargets(ctx, 'los', { attack: true })) out.push(v(s, t, m('neutral.punch', { target: targetLabel(s, t) }), { mode: 'punch' }));
    return out;
  },
  isAttack: (f) => f.params.mode === 'punch',
  // every Stretch mode reaches a target in LOS
  los: () => true,
  resolve: (s, f) => {
    const me = player(s, f.casterId);
    if (f.params.mode === 'punch') {
      resolvePunch(s, f);
      return;
    }
    if (f.params.mode === 'pickup') {
      if (f.target.kind === 'object') {
        const oid = f.target.objectId;
        const o = s.objects.find((x) => x.id === oid);
        if (!o || s.turn.movement < 1) return;
        s.turn.movement -= 1;
        s.objects = s.objects.filter((x) => x.id !== o.id);
        gainItem(s, me, o.cardId!, false);
        requireHandLimit(s, me);
        if (s.options?.heavyItems) s.turn.flags.endMoveCast = true;
      } else if (f.target.kind === 'treasure') {
        takeTreasure(s, me, f.target.treasureId);
        s.turn.flags.endMoveCast = true;
      }
      return;
    }
    if (f.target.kind !== 'square') return;
    if (f.params.treasure && me.treasure) {
      const t = s.treasures.find((x) => x.id === me.treasure)!;
      me.treasure = null;
      t.carriedBy = null;
      t.pos = { ...f.target.pos };
      log(s, 'drop', m('neutral.stretchDrop', { name: me.name }), me.id);
    } else if (f.params.item) dropItem(s, me, f.params.item, f.target.pos);
  },
});

register('meditate', {
  variants: selfOnly,
  resolve: (s, f) => {
    const me = player(s, f.casterId);
    drawCards(s, me, num(f, 'draw', 3));
    requireHandLimit(s, me);
  },
});

// --- Rotate Sector ---------------------------------------------------------------

function rotatePos(p: Pos, origin: Pos, rot: number): Pos {
  let x = p.x - origin.x;
  let y = p.y - origin.y;
  for (let i = 0; i < rot; i++) [x, y] = [SECTOR_SIZE - 1 - y, x];
  return { x: origin.x + x, y: origin.y + y };
}

/** A moved sector's border edges (Rotate Sector, Swap Sectors): created walls and overlays end, destroyed walls come
 * back, cracks are cleared. `skip`: edges that moved with the sector. */
export function resetSectorBorders(s: GameState, o: Pos, skip: (key: string) => boolean) {
  for (const e of Object.values(s.board.edges)) {
    if (skip(e.key)) continue;
    const [x, y] = e.key.slice(2).split(',').map(Number);
    const touches = e.key.startsWith('h:') ? inSector({ x, y }, o) || inSector({ x, y: y - 1 }, o) : inSector({ x, y }, o) || inSector({ x: x - 1, y }, o);
    if (!touches) continue;
    if (e.createdBy) endEffect(s, e.createdBy, 'destroyed');
    if (e.overlayBy) endEffect(s, e.overlayBy, 'destroyed');
    const cur = s.board.edges[e.key];
    if (cur.destroyed) {
      cur.kind = 'wall';
      cur.destroyed = false;
    }
    cur.cracks = 0;
  }
}

export function inSector(p: Pos, o: Pos) {
  return p.x >= o.x && p.x < o.x + SECTOR_SIZE && p.y >= o.y && p.y < o.y + SECTOR_SIZE;
}

export function rotateSector(s: GameState, index: number, rot: number) {
  const pl = s.board.sectors[index];
  const o = pl.origin;
  const CWD: Record<Dir, Dir> = { N: 'E', E: 'S', S: 'W', W: 'N' };
  const rd = (d: Dir) => {
    for (let i = 0; i < rot; i++) d = CWD[d];
    return d;
  };
  // interior edges (both sides in the sector) rotate with the board
  const old = s.board.edges;
  const moved: Record<string, any> = {};
  const interior = new Set<string>();
  for (let y = o.y; y < o.y + SECTOR_SIZE; y++)
    for (let x = o.x; x < o.x + SECTOR_SIZE; x++)
      for (const d of DIRS) {
        const k = edgeKeyOf({ x, y }, d);
        const nb = { x: x + DELTA[d].x, y: y + DELTA[d].y };
        if (!inSector(nb, o)) continue;
        interior.add(k);
        const np = rotatePos({ x, y }, o, rot);
        const nk = edgeKeyOf(np, rd(d));
        moved[nk] = { ...old[k], key: nk };
      }
  for (const k of interior) delete old[k];
  Object.assign(old, moved);
  resetSectorBorders(s, o, (k) => !!moved[k]);
  // contents rotate with the sector
  for (const p of s.players) if (inSector(p.pos, o)) p.pos = rotatePos(p.pos, o, rot);
  for (const ob of s.objects) if (inSector(ob.pos, o)) ob.pos = rotatePos(ob.pos, o, rot);
  for (const t of s.treasures) if (t.pos && inSector(t.pos, o)) t.pos = rotatePos(t.pos, o, rot);
  for (const [pid, h] of Object.entries(s.board.homes)) if (inSector(h, o)) s.board.homes[pid] = rotatePos(h, o, rot);
  if (SQUARES_MOVED.length) {
    const mv: SquareMove = { moves: (p) => inSector(p, o), to: (p) => rotatePos(p, o, rot), dir: rd };
    for (const h of SQUARES_MOVED) h(s, mv);
  }
  pl.rotation = (pl.rotation + rot) % 4;
}

register('rotate-sector', {
  variants: (ctx) => {
    const out: Variant[] = [];
    ctx.s.board.sectors.forEach((sec, i) => {
      const owner = player(ctx.s, sec.ownerId);
      for (const rot of [1, 2, 3]) out.push(v(ctx.s, { kind: 'sector', index: i }, m('neutral.rotate', { colour: m('colour', { c: owner.color }), rot }), { rot }));
    });
    return out;
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'sector') return;
    rotateSector(s, f.target.index, f.params.rot);
    log(s, 'rotate', m('neutral.rotated'), f.casterId, { sector: f.target.index, rot: f.params.rot });
  },
});

export { isAdjacentSquare, manhattan, onBoard, sectorToBoard, checkStep, adjustSpeed, treasuresAt };
