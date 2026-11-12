import { DELTA, edgeKeyOf, isAdjacentSquare, manhattan, onBoard, posKey, samePos, sectorToBoard, SECTOR_SIZE, step } from '../board.js';
import { adjustSpeed, drawCards, registerChoice, resolvePunch, takeTreasure, treasureGlued, objectGlued } from '../engine.js';
import { register, type CastCtx, type Variant } from '../registry.js';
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
import { cardDef, cardName, log, newId, player } from '../state.js';
import { borderTargets, inRange, objectTargets, squareTargets, targetLabel, wizardTargets } from '../targeting.js';
import type { Dir, Frame, GameState, PlayerId, Pos, Target } from '../types.js';
import { damageTarget, edgesBordering, otherSide, owcTargets, selfTarget, transform, v, waterAffects, wizardVariants } from './common.js';
import { whenAttacked } from './counters.js';

const DIRS: Dir[] = ['N', 'E', 'S', 'W'];
const DIR_NAME: Record<Dir, string> = { N: 'north', E: 'east', S: 'south', W: 'west' };

const selfOnly = (ctx: CastCtx): Variant[] => [v(ctx.s, selfTarget(ctx), 'Yourself')];

// --- walls & doors ------------------------------------------------------------

const createWall = {
  variants: (ctx: CastCtx) =>
    borderTargets(ctx, 'los', (k) => {
      const e = ctx.s.board.edges[k];
      return e.kind === 'open' && !e.overlay;
    }).map((t) => v(ctx.s, t, `Wall at ${(t as any).key}`)),
  resolve: (s: GameState, f: Frame) => {
    if (f.target.kind !== 'edge') return;
    const key = f.target.key;
    const e = s.board.edges[key];
    if (!e || e.kind !== 'open' || e.overlay) return;
    const eff = createEffect(s, f, { tokens: null });
    createEdge(s, key, 'wall', eff.id, { material: 'stone' });
    log(s, 'create', 'A stone wall rises.', f.casterId);
  },
};
register('create-wall', createWall);

register('destroy-wall', {
  variants: (ctx) =>
    objectTargets(ctx, 'los')
      .filter((t) => t.kind === 'edge')
      .map((t) => v(ctx.s, t, `Destroy ${targetLabel(ctx.s, t)} at ${(t as any).key}`)),
  resolve: (s, f) => {
    if (f.target.kind !== 'edge') return;
    const key = f.target.key;
    const near = edgeAdjacentWizards(s, key);
    destroyEdge(s, key);
    for (const w of near) {
      log(s, 'damage', `${w.name} is struck by flying rubble.`, w.id);
      damageWizard(s, w.id, 2, { magical: false, sourceId: f.casterId, isAttack: false });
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
      .map((k) => v(ctx.s, { kind: 'edge', key: k }, `Eat wall at ${k}`)),
  resolve: (s, f) => {
    if (f.target.kind !== 'edge') return;
    destroyEdge(s, f.target.key);
    healWizard(s, f.casterId, 2);
    log(s, 'heal', `${player(s, f.casterId).name} devours the wall and gains 2 life.`, f.casterId);
  },
});

register('pass-through-wall', {
  variants: (ctx) =>
    edgesBordering(ctx.s, ctx.origin)
      .filter((k) => {
        const e = ctx.s.board.edges[k];
        return e.kind !== 'open' && otherSide(ctx.s, k, ctx.origin) !== null;
      })
      .map((k) => v(ctx.s, { kind: 'edge', key: k }, `Pass through ${k}`)),
  resolve: (s, f) => {
    if (f.target.kind !== 'edge') return;
    const me = player(s, f.casterId);
    const to = otherSide(s, f.target.key, me.pos);
    if (!to || objectsAt(s, to).some((o) => MOVE_BLOCKING_OBJECTS.has(o.kind))) return;
    const from = me.pos;
    me.pos = { ...to };
    log(s, 'move', `${me.name} passes through the wall.`, me.id);
    enterSquare(s, me, from);
  },
});

register('create-door', {
  variants: (ctx) =>
    borderTargets(ctx, 'los', (k) => {
      const e = ctx.s.board.edges[k];
      return (e.kind === 'open' && !e.overlay) || (e.kind === 'wall' && e.maxCracks !== null && (!e.material || e.material === 'stone'));
    }).map((t) => v(ctx.s, t, `Door at ${(t as any).key}`)),
  resolve: (s, f) => {
    if (f.target.kind !== 'edge') return;
    const eff = createEffect(s, f, { tokens: null });
    createEdge(s, f.target.key, 'door', eff.id, { homeOf: f.casterId });
    log(s, 'create', 'A door appears.', f.casterId);
  },
});

function doorTargets(ctx: CastCtx, filter: (k: string) => boolean = () => true): Variant[] {
  return edgesBordering(ctx.s, ctx.origin)
    .filter((k) => ctx.s.board.edges[k].kind === 'door' && filter(k))
    .map((k) => v(ctx.s, { kind: 'edge', key: k }, `Door at ${k}`));
}

function unlock(s: GameState, key: string) {
  const e = s.board.edges[key];
  if (!e || e.kind !== 'door' || e.sealed) return;
  s.turn.flags.unlocked = [...(s.turn.flags.unlocked ?? []), key];
  log(s, 'unlock', 'The door is unlocked.', s.players[s.turn.active].id);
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
    log(s, 'seal', 'The door is sealed.', f.casterId);
  },
});

register('wall-of-fire', {
  variants: (ctx) =>
    borderTargets(ctx, 'los', (k) => {
      const e = ctx.s.board.edges[k];
      return e.kind === 'open' && !e.overlay;
    }).map((t) => v(ctx.s, t, `Wall of Fire at ${(t as any).key}`)),
  counterVariants: (ctx, f) =>
    !f.canceled && f.isSpell && f.casterId !== ctx.casterId && cardDef(ctx.s, f.cardId).traits.includes('Water')
      ? [{ target: { kind: 'spell', frameId: f.id }, label: 'Cancel the Water spell' }]
      : [],
  resolve: (s, f) => {
    if (f.target.kind === 'spell') {
      const id = f.target.frameId;
      const t = s.stack.find((x) => x.id === id);
      if (t) t.canceled = true;
      log(s, 'cancel', 'Fire and water cancel each other out.', f.casterId);
      return;
    }
    if (f.target.kind !== 'edge') return;
    const e = s.board.edges[f.target.key];
    if (!e || e.kind !== 'open' || e.overlay) return;
    const eff = createEffect(s, f, { tokens: null });
    e.overlay = 'fire';
    e.overlayBy = eff.id;
    log(s, 'create', 'A Wall of Fire roars to life.', f.casterId);
  },
});

// --- creations in squares ---------------------------------------------------------

function creation(kind: string, label: string) {
  return {
    variants: (ctx: CastCtx) => squareTargets(ctx, 'los', (p) => canCreateAt(ctx.s, p)).map((t) => v(ctx.s, t, `${label} at ${posKey((t as any).pos)}`)),
    resolve: (s: GameState, f: Frame) => {
      if (f.target.kind !== 'square' || !canCreateAt(s, f.target.pos)) return;
      const eff = createEffect(s, f, { tokens: null });
      s.objects.push({ id: newId(s, 'o'), kind, pos: { ...f.target.pos }, effectId: eff.id, ownerId: f.casterId, cracks: 0 });
      log(s, 'create', `${label} appears.`, f.casterId);
    },
  };
}
register('rosebush', creation('rosebush', 'A Rosebush'));
register('thornbush', creation('thornbush', 'A Thornbush'));
register('stone-block', creation('stone-block', 'A Stone Block'));
register('dust-cloud', creation('dust-cloud', 'A Dust Cloud'));

function trapSquares(s: GameState): string[] {
  return Object.keys(s.board.squares).filter((k) => {
    const p = { x: +k.split(',')[0], y: +k.split(',')[1] };
    return squareEmpty(s, p) && !isHome(s, p) && objectsAt(s, p).length === 0;
  });
}

register('booby-trap', {
  variants: (ctx) => (trapSquares(ctx.s).length ? [v(ctx.s, { kind: 'none' }, 'Place 4 trap tokens')] : []),
  resolve: (s, f) => {
    const squares = trapSquares(s);
    if (!squares.length) return;
    const eff = createEffect(s, f, { tokens: null });
    const n = Math.min(4, squares.length);
    s.pending.push({
      kind: 'choice',
      playerId: f.casterId,
      prompt: `Booby Trap: choose ${n} empty squares for your face-down trap tokens`,
      options: squares.map((k) => ({ id: k, label: `Square ${k}` })),
      pick: n,
      handler: 'booby-trap-squares',
      data: { effectId: eff.id },
    });
  },
});

registerChoice('booby-trap-squares', (s, d, ids) => {
  s.pending.unshift({
    kind: 'choice',
    playerId: d.playerId,
    prompt: 'Booby Trap: which token is the real trap? (the others are blank)',
    options: ids.map((k) => ({ id: k, label: `Square ${k}` })),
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
  log(s, 'create', 'Trap tokens are hidden in the labyrinth.', d.playerId);
});

register('glue', {
  variants: (ctx) => {
    const out: Variant[] = [];
    for (const o of ctx.s.objects) if (o.kind !== 'trap' && inRange(ctx, o.pos, 'los')) out.push(v(ctx.s, { kind: 'object', objectId: o.id }, `Glue ${o.kind === 'item' ? cardName(ctx.s, o.cardId!) : o.kind}`));
    for (const t of ctx.s.treasures) if (!t.carriedBy && t.pos && inRange(ctx, t.pos, 'los')) out.push(v(ctx.s, { kind: 'treasure', treasureId: t.id }, `Glue ${player(ctx.s, t.ownerId).color} treasure`));
    return out.filter((x) => !(x.target.kind === 'treasure' && treasureGlued(ctx.s, x.target.treasureId)) && !(x.target.kind === 'object' && objectGlued(ctx.s, x.target.objectId)));
  },
  resolve: (s, f) => {
    createEffect(s, f);
    log(s, 'glue', 'Glued in place.', f.casterId);
  },
});

// --- spells on spells ------------------------------------------------------------

register('dispel', {
  variants: (ctx) =>
    ctx.s.effects
      .filter((e) => cardDef(ctx.s, e.cardId).type !== 'item')
      .map((e) => v(ctx.s, { kind: 'effect', effectId: e.id }, `Dispel ${targetLabel(ctx.s, { kind: 'effect', effectId: e.id })}`)),
  resolve: (s, f) => {
    if (f.target.kind === 'effect') endEffect(s, f.target.effectId, 'dispelled');
  },
});

// --- global spells ------------------------------------------------------------------

function globalSpell(key: string, onCast?: (s: GameState, f: Frame) => void, counterLabel?: string) {
  return {
    variants: (ctx: CastCtx) => (ctx.s.effects.some((e) => effectKey(e) === key) ? [] : [v(ctx.s, { kind: 'none' }, 'Entire game board')]),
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
      log(s, 'global', 'The labyrinth floods!');
      for (const e of [...s.effects]) if (cardDef(s, e.cardId).traits.includes('Fire') && s.effects.includes(e)) endEffect(s, e.id, 'washed away');
      for (const fr of s.stack) if (fr.cardId && cardDef(s, fr.cardId).traits.includes('Fire')) fr.canceled = true;
      for (const p of s.players) for (const c of [...p.items]) if (cardDef(s, c).traits.includes('Fire')) loseItemToDiscard(s, p, c);
      for (const p of s.players) if (p.alive) waterAffects(s, p.id);
    },
    'Flood the labyrinth',
  ),
);
register('fog', globalSpell('fog', (s) => log(s, 'global', 'Thick fog blankets the labyrinth.')));
register(
  'gravity',
  globalSpell('gravity', (s) => {
    log(s, 'global', 'Gravity crushes down! Everyone drops what they carry.');
    for (const p of s.players) {
      if (!p.alive) continue;
      if (p.treasure) dropTreasure(s, p);
      for (const c of [...p.items]) dropItem(s, p, c);
    }
  }),
);

// --- self buffs & transformations ---------------------------------------------------------

function selfEffect(key: string, msg: string, counterLabel?: string) {
  return {
    variants: selfOnly,
    counterVariants: counterLabel ? (ctx: CastCtx, f: Frame) => whenAttacked(ctx, f, counterLabel) : undefined,
    resolve: (s: GameState, f: Frame) => {
      createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
      log(s, key, `${player(s, f.casterId).name} ${msg}`, f.casterId);
    },
  };
}
register('pain-link', selfEffect('pain-link', 'forges a Pain Link.', 'Cast Pain Link'));
register('invisible', selfEffect('invisible', 'turns invisible.', 'Turn invisible'));
register('shatter', selfEffect('shatter', 'channels shattering force.'));
register('stone-spikes', {
  ...selfEffect('stone-spikes', 'can now hurl stone spikes.'),
  itemUses: (ctx: CastCtx) => owcTargets(ctx, 'los').map((x) => ({ ...x, label: `Throw a spike at ${x.label}` })),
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
    log(s, 'create', `${player(s, f.casterId).name} creates a Homunculus (life ${f.energy}).`, f.casterId);
  },
});

register('adrenaline', {
  variants: (ctx) => wizardVariants(ctx, 'los', { self: true }),
  resolve: (s, f) => {
    createEffect(s, f);
    log(s, 'buff', `${targetLabel(s, f.target)} surges with adrenaline.`, f.casterId);
  },
});

register('strength', {
  variants: selfOnly,
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
    log(s, 'buff', `${player(s, f.casterId).name} gains great strength.`, f.casterId);
  },
  itemUses: (ctx) => {
    const me = player(ctx.s, ctx.casterId);
    const out: Variant[] = [];
    for (const w of wizardsAt(ctx.s, me.pos)) {
      if (w.id === me.id || form(ctx.s, w) === 'mist-body') continue;
      if (w.treasure && !me.treasure) out.push(v(ctx.s, { kind: 'wizard', playerId: w.id }, `Tear treasure from ${w.name}`, { treasure: true }));
      for (const c of w.items) out.push(v(ctx.s, { kind: 'wizard', playerId: w.id }, `Tear ${cardName(ctx.s, c)} from ${w.name}`, { item: c }));
    }
    return out;
  },
  useIsAttack: () => true,
  resolveUse: (s, f) => {
    if (f.target.kind !== 'wizard') return;
    const me = player(s, f.casterId);
    const w = player(s, f.target.playerId);
    const r = rollDie(s);
    log(s, 'roll', `${me.name} rolls ${r} trying to tear it away.`, me.id, { value: r });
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

function formSpell(msg: string, counterLabel?: string) {
  return {
    variants: selfOnly,
    counterVariants: counterLabel ? (ctx: CastCtx, f: Frame) => whenAttacked(ctx, f, counterLabel) : undefined,
    resolve: (s: GameState, f: Frame) => {
      const def = cardDef(s, f.cardId);
      transform(s, f, f.casterId, def.duration === 'permanent' ? null : undefined);
      log(s, 'transform', `${player(s, f.casterId).name} ${msg}`, f.casterId);
      const me = player(s, f.casterId);
      // only one transformation at a time; new forms may restrict movement
      if (form(s, me) === 'big-man-form') {
        // big man cannot share a square: others in his square are not affected until he moves
      }
    },
  };
}
register('big-man-form', formSpell('becomes a big man!'));
register('golem-form', formSpell('becomes a golem!'));
register('werewolf-form', formSpell('becomes a werewolf!'));
register('slime-form', formSpell('becomes a slime!'));
register('gnome-form', formSpell('shrinks into a gnome!', 'Shrink into a gnome'));
register('mist-body', formSpell('evaporates into mist!'));
register('extra-arms', {
  variants: selfOnly,
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
    log(s, 'buff', `${player(s, f.casterId).name} grows extra arms!`, f.casterId);
  },
});

register('disease', {
  variants: selfOnly,
  isAttack: () => true,
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
    log(s, 'disease', `${player(s, f.casterId).name} becomes a plague carrier!`, f.casterId);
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
    log(s, 'move', `${me.name} makes a mad dash!`, me.id);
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
    if (st.edges.some((k) => {
      const e = s.board.edges[k];
      return e && (e.kind === 'wall' || (e.kind === 'door' && e.homeOf !== pid && !(s.turn.flags.unlocked ?? []).includes(k)));
    })) break;
    if (objectsAt(s, st.to).some((o) => o.kind === 'stone-block')) break;
    if (samePos(st.to, from) || out.some((p) => samePos(p, st.to))) break;
    cur = st.to;
    d = st.dir;
    out.push(cur);
  }
  void me;
  return out;
}

register('windrider', {
  variants: (ctx) => {
    const out: Variant[] = [];
    for (const d of DIRS)
      windriderStops(ctx.s, ctx.origin, d, ctx.casterId).forEach((p, i) =>
        out.push(v(ctx.s, { kind: 'square', pos: p }, `Ride the wind ${DIR_NAME[d]} ${i + 1} square(s)`, { dir: d })),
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
    log(s, 'move', `${me.name} rides the wind.`, me.id);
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

register('teleport', {
  variants: (ctx) => (ctx.s.turn.flags.noMove ? [] : teleportDests(ctx.s, ctx.origin).map((p) => v(ctx.s, { kind: 'square', pos: p }, `Teleport to ${posKey(p)}`))),
  counterVariants: (ctx, f) => {
    if (!whenAttackedOk(ctx, f)) return [];
    const me = player(ctx.s, ctx.casterId);
    return teleportDests(ctx.s, me.pos).map((p) => ({ target: { kind: 'square', pos: p } as Target, params: { frame: f.id }, label: `Teleport to ${posKey(p)}` }));
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'square') return;
    const me = player(s, f.casterId);
    const from = me.pos;
    me.pos = { ...f.target.pos };
    log(s, 'move', `${me.name} teleports.`, me.id);
    if (!f.params.asCounter) s.turn.flags.noMove = true;
    enterSquare(s, me, from);
    if (f.params.frame) {
      const atk = s.stack.find((x) => x.id === f.params.frame);
      if (atk && !canSee(s, atk.origin, me.pos)) {
        atk.mods.evaded = [...(atk.mods.evaded ?? []), me.id];
        log(s, 'evade', `${me.name} teleports out of sight!`, me.id);
      }
    }
  },
});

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
        if (o.kind === 'item' && !objectGlued(s, o.id) && inRange(ctx, o.pos, 'los')) out.push(v(s, { kind: 'object', objectId: o.id }, `Grab ${cardName(s, o.cardId!)}`, { mode: 'pickup' }));
    if (!me.treasure && !s.turn.flags.noTreasure)
      for (const t of s.treasures)
        if (!t.carriedBy && t.pos && !treasureGlued(s, t.id) && inRange(ctx, t.pos, 'los')) out.push(v(s, { kind: 'treasure', treasureId: t.id }, `Grab ${player(s, t.ownerId).color} treasure`, { mode: 'pickup' }));
    const squares = squareTargets(ctx, 'los', () => true);
    for (const sq of squares) {
      if (sq.kind !== 'square') continue;
      if (me.treasure) out.push(v(s, sq, `Drop treasure at ${posKey(sq.pos)}`, { mode: 'drop', treasure: true }));
      for (const c of me.items) out.push(v(s, sq, `Drop ${cardName(s, c)} at ${posKey(sq.pos)}`, { mode: 'drop', item: c }));
    }
    for (const t of wizardTargets(ctx, 'los', { attack: true })) out.push(v(s, t, `Punch ${targetLabel(s, t)}`, { mode: 'punch' }));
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
      log(s, 'drop', `${me.name} stretches and drops a treasure.`, me.id);
    } else if (f.params.item) dropItem(s, me, f.params.item, f.target.pos);
  },
});

register('meditate', {
  variants: selfOnly,
  resolve: (s, f) => {
    const me = player(s, f.casterId);
    drawCards(s, me, 3);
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

function inSector(p: Pos, o: Pos) {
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
  // border edges of the sector: created walls are destroyed, damaged walls repaired
  for (const e of Object.values(old)) {
    if (interior.has(e.key) && moved[e.key]) continue;
    const touches = e.key.startsWith('h:')
      ? (() => {
          const [x, y] = e.key.slice(2).split(',').map(Number);
          return inSector({ x, y }, o) || inSector({ x, y: y - 1 }, o);
        })()
      : (() => {
          const [x, y] = e.key.slice(2).split(',').map(Number);
          return inSector({ x, y }, o) || inSector({ x: x - 1, y }, o);
        })();
    if (!touches || moved[e.key]) continue;
    if (e.createdBy) endEffect(s, e.createdBy, 'destroyed');
    if (e.overlayBy) endEffect(s, e.overlayBy, 'destroyed');
    const cur = s.board.edges[e.key];
    if (cur.destroyed) {
      cur.kind = 'wall';
      cur.destroyed = false;
    }
    cur.cracks = 0;
  }
  // contents rotate with the sector
  for (const p of s.players) if (inSector(p.pos, o)) p.pos = rotatePos(p.pos, o, rot);
  for (const ob of s.objects) if (inSector(ob.pos, o)) ob.pos = rotatePos(ob.pos, o, rot);
  for (const t of s.treasures) if (t.pos && inSector(t.pos, o)) t.pos = rotatePos(t.pos, o, rot);
  for (const [pid, h] of Object.entries(s.board.homes)) if (inSector(h, o)) s.board.homes[pid] = rotatePos(h, o, rot);
  pl.rotation = (pl.rotation + rot) % 4;
}

register('rotate-sector', {
  variants: (ctx) => {
    const out: Variant[] = [];
    ctx.s.board.sectors.forEach((sec, i) => {
      const owner = player(ctx.s, sec.ownerId);
      for (const [rot, name] of [
        [1, '90° clockwise'],
        [2, '180°'],
        [3, '90° counter-clockwise'],
      ] as const)
        out.push(v(ctx.s, { kind: 'sector', index: i }, `Rotate ${owner.color} sector ${name}`, { rot }));
    });
    return out;
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'sector') return;
    rotateSector(s, f.target.index, f.params.rot);
    log(s, 'rotate', 'A sector of the labyrinth grinds around!', f.casterId);
  },
});

export { isAdjacentSquare, manhattan, onBoard, sectorToBoard, checkStep, adjustSpeed, treasuresAt };
