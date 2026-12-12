// Draconic (Bestial Forces; specs/014-bestial-forces, card data data/cards/expansions/draconic.json, rulings
// R-D1..R-D4 in rulings.md). Five creature attack spells (a wizard casts them as his attack, or a creature through
// itself: `cast` with `via`), the Drake, and Draconic's buffs and counters. Adrenaline, the flash energy and Planar
// Call share the code of the cards they reprint.
import draconic from '../../../../data/cards/expansions/draconic.json';
import { DELTA, getEdge, isAdjacentSquare, onBoard, posKey, samePos, step } from '../board.js';
import {
  CREATURES,
  CREATURE_HOOKS,
  adjacentFoes,
  creatureById,
  creatureDrops,
  creatureName,
  creatures,
  creaturesAt,
  creatureStep,
  hitCreature,
  healCreature,
  summonCreature,
  summonImpl,
} from '../creatures.js';
import { readyExpansionSchool } from '../data.js';
import { adjustSpeed, hitWizard, registerChoice, takeTreasure } from '../engine.js';
import { addHook, BEFORE_HIT, CARRY_BLOCKED, DAMAGE_IMMUNE, DAMAGE_TAKEN, FRAME_PUSHED, ROOTED, SPEED, TOKEN_REMOVED, TURN_START } from '../hooks.js';
import { both, card, m, type Msg } from '../msg.js';
import { register, type CastCtx, type Variant } from '../registry.js';
import { rollDie } from '../rng.js';
import {
  createEffect,
  damageObject,
  doorUnlockedFor,
  dropItem,
  dropTreasure,
  effectKey,
  endEffect,
  gainItem,
  healWizard,
  MOVE_BLOCKING_OBJECTS,
  moveOne,
  objectsAt,
  requireHandLimit,
  wizardsAt,
} from '../rules.js';
import { activePlayer, cardDef, log, player } from '../state.js';
import { frameLabel, squareTargets } from '../targeting.js';
import type { Creature, Dir, Frame, GameState, PlayerId, Pos, Target } from '../types.js';
import { creatureVariants, damageTarget, owcTargets, v, wizardVariants } from './common.js';

const DIRS: Dir[] = ['N', 'E', 'S', 'W'];
const option = (id: string, label: Msg) => ({ id, label: both(label).text, msg: label });
const prompt = (msg: Msg) => ({ prompt: both(msg).text, promptMsg: msg });
const viaOf = (s: GameState, f: Frame) => (f.params?.via ? creatureById(s, f.params.via as string) : undefined);
const onCreature = (s: GameState, c: Creature, key: string) => s.effects.some((e) => e.target.kind === 'creature' && e.target.creatureId === c.id && effectKey(e) === key);
const onWizard = (s: GameState, pid: PlayerId, key: string) => s.effects.some((e) => e.target.kind === 'wizard' && e.target.playerId === pid && effectKey(e) === key);

// ---------------------------------------------------------------------------------------------- the Drake

/** The Drake: 3 magical fire to an adjacent wizard or creature; guards the treasure in its square (BF-L3). */
CREATURES.drake = {
  speed: 3,
  life: 5,
  attacks: [{ label: m('creature.attack.fire'), targets: adjacentFoes, resolve: (s, f) => void damageTarget(s, f, f.target, 3, { element: 'fire' }) }],
};
const drakeImpl = summonImpl('drake');
register('summon-drake', {
  ...drakeImpl,
  // as a counter: a wizard picks up a treasure in your home sector (R-D4)
  counterVariants: (ctx, f) => {
    if (f.kind !== 'pickup' || f.casterId === ctx.casterId || f.canceled) return [];
    const picker = player(ctx.s, f.casterId);
    const sector = (p: Pos) => ctx.s.board.squares[posKey(p)]?.sector;
    if (sector(picker.pos) !== sector(ctx.s.board.homes[ctx.casterId]) || creaturesAt(ctx.s, picker.pos).length) return [];
    return [{ target: { kind: 'spell', frameId: f.id }, label: m('draco.drakeCounter', { name: picker.name }) }];
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'spell') return drakeImpl.resolve(s, f);
    const t = s.stack.find((x) => x.id === (f.target as { frameId: string }).frameId);
    if (!t) return;
    const picker = player(s, t.casterId);
    if (creaturesAt(s, picker.pos).length) return;
    const c = summonCreature(s, f, 'drake', picker.pos);
    if (!c) return;
    if (picker.treasure) dropTreasure(s, picker);
    if (activePlayer(s).id === picker.id) s.turn.flags.endTurn = true;
    log(s, 'summon', m('draco.drakeAmbush', { name: picker.name }), f.casterId, { creatureId: c.id });
  },
});
addHook(CARRY_BLOCKED, 'Draconic', (s, p, what) => what === 'treasure' && creaturesAt(s, p.pos).some((c) => c.kind === 'drake' && c.controller !== p.id));

// ---------------------------------------------------------------------------------------------- buffs

/** Dragon Scales and Regeneration: yourself or a creature. */
const selfOrCreature = (ctx: CastCtx): Variant[] => [
  v(ctx.s, { kind: 'wizard', playerId: ctx.casterId }, m('target.self')),
  ...creatures(ctx.s).map((c) => v(ctx.s, { kind: 'creature', creatureId: c.id })),
];

register('dragon-scales', {
  variants: selfOrCreature,
  resolve: (s, f) => {
    createEffect(s, f);
    log(s, 'buff', m('draco.scales'), f.casterId);
  },
});
addHook(DAMAGE_IMMUNE, 'Draconic', (s, p, info) => info.element === 'fire' && onWizard(s, p.id, 'dragon-scales'));
addHook(DAMAGE_TAKEN, 'Draconic', (s, p) => (onWizard(s, p.id, 'dragon-scales') ? -1 : 0));
addHook(CREATURE_HOOKS.damage, 'Draconic', (s, c, n, info) => (onCreature(s, c, 'dragon-scales') ? (info.element === 'fire' ? 0 : n - 1) : n));

const regen = (s: GameState, t: Target) => {
  if (t.kind === 'wizard') healWizard(s, t.playerId, 1);
  else if (t.kind === 'creature') {
    const c = creatureById(s, t.creatureId);
    if (c) healCreature(s, c, 1);
  }
};
register('regeneration', {
  variants: selfOrCreature,
  resolve: (s, f) => {
    createEffect(s, f);
    regen(s, f.target);
    log(s, 'heal', m('draco.regen'), f.casterId);
  },
});
addHook(TOKEN_REMOVED, 'Draconic', (s, e) => {
  if (effectKey(e) === 'regeneration') regen(s, e.target);
});

// Treasure Lust: your attacks give their target wizard a choice: drop a relic or treasure, or take 3 more (R-D3)
register('treasure-lust', {
  variants: (ctx) => [v(ctx.s, { kind: 'wizard', playerId: ctx.casterId }, m('target.self'))],
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
    log(s, 'buff', m('draco.lust', { name: player(s, f.casterId).name }), f.casterId);
  },
});
const carriesLoot = (s: GameState, pid: PlayerId) => {
  const p = player(s, pid);
  return !!p.treasure || p.items.some((c) => cardDef(s, c).traits.includes('Relic'));
};
addHook(FRAME_PUSHED, 'Draconic', (s, f) => {
  if (!f.isAttack || !onWizard(s, f.casterId, 'treasure-lust') || f.target.kind !== 'wizard' || f.target.playerId === f.casterId) return;
  const pid = f.target.playerId;
  if (!carriesLoot(s, pid)) return;
  const p = player(s, pid);
  const opts = [option('take', m('draco.lustTake'))];
  if (p.treasure) opts.push(option('treasure', m('draco.lustDropTreasure')));
  for (const c of p.items) if (cardDef(s, c).traits.includes('Relic')) opts.push(option(c, m('draco.lustDrop', { card: card(cardDef(s, c).id) })));
  s.pending.push({ kind: 'choice', playerId: pid, ...prompt(m('draco.lustAsk', { name: player(s, f.casterId).name })), options: opts, handler: 'treasure-lust', data: { frameId: f.id } });
});
registerChoice('treasure-lust', (s, d, [id]) => {
  const f = s.stack.find((x) => x.id === d.data.frameId);
  const p = player(s, d.playerId);
  if (f) f.mods.lust = { ...(f.mods.lust ?? {}), [p.id]: id === 'take' };
  if (id === 'treasure' && p.treasure) dropTreasure(s, p);
  else if (id !== 'take' && p.items.includes(id)) dropItem(s, p, id);
});
addHook(BEFORE_HIT, 'Draconic', (s, f, pid, amount) => (f.mods.lust?.[pid] === true ? amount + 3 : amount));

// ---------------------------------------------------------------------------------------------- creature attack spells

// Fearsome Bite: a die physical; base speed less that much until the end of his next turn (0: can't leave his square)
register('fearsome-bite', {
  variants: (ctx) => wizardVariants(ctx, 'adjacent', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard') return;
    const n = rollDie(s, { roller: f.casterId, purpose: 'fearsome-bite' });
    log(s, 'roll', m('draco.biteRoll', { n }), f.casterId, { value: n });
    const t = player(s, f.target.playerId);
    const dealt = hitWizard(s, f, t.id, n, { magical: false });
    if (dealt > 0 && t.alive) createEffect(s, f, { target: f.target, tokens: null, maintained: false, data: { bite: dealt, owner: t.id, until: (s.turnsTaken[t.id] ?? 0) + 1 } });
  },
});
addHook(SPEED, 'Draconic', (s, p) => -s.effects.filter((e) => e.data?.bite && e.target.kind === 'wizard' && e.target.playerId === p.id).reduce((n, e) => n + (e.data.bite as number), 0));
addHook(ROOTED, 'Draconic', (s, p) => s.effects.some((e) => e.data?.bite && e.target.kind === 'wizard' && e.target.playerId === p.id) && SPEED.reduce((n, h) => n + h(s, p), 0) + 3 <= 0);
addHook(TURN_START, 'Draconic', (s, p) => {
  let ended = false;
  for (const e of [...s.effects])
    if (e.data?.bite && (s.turnsTaken[e.data.owner] ?? 0) > e.data.until) {
      endEffect(s, e.id, 'expired');
      ended = true;
    }
  if (ended) adjustSpeed(s, p);
});

// Flame Breath: energy fire to everything in one square, half (down) to everything next to it
register('flame-breath', {
  area: true,
  variants: (ctx) => squareTargets(ctx, 'los', () => true).map((t) => v(ctx.s, t)),
  resolve: (s, f) => {
    if (f.target.kind !== 'square') return;
    const at = f.target.pos;
    const near = DIRS.map((d) => ({ x: at.x + DELTA[d].x, y: at.y + DELTA[d].y })).filter((q) => onBoard(s.board, q) && isAdjacentSquare(s.board, at, q));
    const burn = (q: Pos, n: number) => {
      if (n <= 0) return;
      for (const w of wizardsAt(s, q)) hitWizard(s, f, w.id, n, { element: 'fire' });
      for (const c of creaturesAt(s, q)) hitCreature(s, f, c.id, n, { element: 'fire' });
      for (const o of [...objectsAt(s, q)]) damageObject(s, o.id, n, 'fire', f.casterId);
    };
    f.mods.targets = [at, ...near].flatMap((q) => wizardsAt(s, q).map((w) => w.id));
    burn(at, f.energy);
    for (const q of near) burn(q, Math.floor(f.energy / 2));
  },
});

// Raking Talons: energy physical, or take a carried treasure or item (a creature can't keep it: it drops, BF-R10)
register('raking-talons', {
  variants: (ctx) => {
    const out: Variant[] = owcTargets(ctx, 'adjacent').map((x) => ({ ...x, params: { mode: 'damage' } }));
    const me = player(ctx.s, ctx.casterId);
    for (const t of wizardVariants(ctx, 'adjacent', { attack: true })) {
      if (t.target.kind !== 'wizard') continue;
      const w = player(ctx.s, t.target.playerId);
      if (w.treasure && !me.treasure) out.push({ ...t, label: m('draco.talonsTreasure', { name: w.name }), params: { mode: 'take', treasure: true } });
      for (const c of w.items) out.push({ ...t, label: m('draco.talonsItem', { name: w.name, card: card(cardDef(ctx.s, c).id) }), params: { mode: 'take', item: c } });
    }
    for (const c of creatures(ctx.s))
      if (c.carrying && isAdjacentSquare(ctx.s.board, ctx.origin, c.pos) && !me.treasure)
        out.push(v(ctx.s, { kind: 'creature', creatureId: c.id }, m('draco.talonsTreasure', { name: creatureName(c) }), { mode: 'take', treasure: true }));
    return out;
  },
  resolve: (s, f) => {
    if (f.params.mode !== 'take') return void damageTarget(s, f, f.target, f.energy, { magical: false });
    const me = player(s, f.casterId);
    const via = viaOf(s, f);
    const at = via?.pos ?? me.pos;
    if (f.target.kind === 'creature') {
      const c = creatureById(s, f.target.creatureId);
      if (!c?.carrying) return;
      const tid = c.carrying;
      creatureDrops(s, c);
      if (!via && !me.treasure) {
        takeTreasure(s, me, tid);
        s.turn.flags.endMoveCast = true;
      } else {
        const t = s.treasures.find((x) => x.id === tid)!;
        t.pos = { ...at };
      }
      return;
    }
    if (f.target.kind !== 'wizard') return;
    const w = player(s, f.target.playerId);
    if (f.params.treasure && w.treasure) {
      const tid = w.treasure;
      w.treasure = null;
      const t = s.treasures.find((x) => x.id === tid)!;
      t.carriedBy = null;
      if (via || me.treasure) t.pos = { ...at };
      else {
        takeTreasure(s, me, tid);
        s.turn.flags.endMoveCast = true;
      }
    } else if (f.params.item && w.items.includes(f.params.item)) {
      if (via) dropItem(s, w, f.params.item, at);
      else {
        w.items.splice(w.items.indexOf(f.params.item), 1);
        gainItem(s, me, f.params.item, false);
        requireHandLimit(s, me);
      }
    }
  },
});

/** Squares within `n` steps around corners, not through walls, others' doors or objects that block movement (R-D1). */
function slapReach(s: GameState, from: Pos, n: number, pid: PlayerId): Map<string, number> {
  const seen = new Map<string, number>([[posKey(from), 0]]);
  let frontier = [from];
  for (let i = 1; i <= n; i++) {
    const next: Pos[] = [];
    for (const p of frontier)
      for (const d of DIRS) {
        const st = step(s.board, p, d);
        if (!st || seen.has(posKey(st.to))) continue;
        if (st.edges.some((k) => blocks(s, k, pid))) continue;
        if (objectsAt(s, st.to).some((o) => MOVE_BLOCKING_OBJECTS.has(o.kind))) continue;
        seen.set(posKey(st.to), i);
        next.push(st.to);
      }
    frontier = next;
  }
  return seen;
}
function blocks(s: GameState, key: string, pid: PlayerId) {
  const e = getEdge(s.board, key);
  const kind = e?.kind;
  if (kind === 'wall') return true;
  return kind === 'door' && !doorUnlockedFor(s, e!, pid);
}

// Tail Slap: a die physical to a wizard or creature up to energy squares away; a damaged wizard drops an item or treasure
register('tail-slap', {
  variants: (ctx) => {
    const reach = slapReach(ctx.s, ctx.origin, ctx.energy, ctx.casterId);
    return [...wizardVariants(ctx, 'anywhere', { attack: true }), ...creatureVariants(ctx, 'anywhere')].filter((x) => {
      const p = x.target.kind === 'wizard' ? player(ctx.s, x.target.playerId).pos : x.target.kind === 'creature' ? creatureById(ctx.s, x.target.creatureId)?.pos : undefined;
      return !!p && !samePos(p, ctx.origin) && reach.has(posKey(p));
    });
  },
  resolve: (s, f) => {
    const n = rollDie(s, { roller: f.casterId, purpose: 'tail-slap' });
    log(s, 'roll', m('draco.slapRoll', { n }), f.casterId, { value: n });
    if (f.target.kind === 'creature') {
      const c = creatureById(s, f.target.creatureId);
      if (c && hitCreature(s, f, c.id, n, { magical: false }) > 0 && creatureById(s, c.id)) creatureDrops(s, c);
      return;
    }
    if (f.target.kind !== 'wizard') return;
    const w = player(s, f.target.playerId);
    if (hitWizard(s, f, w.id, n, { magical: false }) <= 0 || !w.alive) return;
    const opts = [...(w.treasure ? [option('treasure', m('draco.lustDropTreasure'))] : []), ...w.items.map((c) => option(c, m('draco.lustDrop', { card: card(cardDef(s, c).id) })))];
    if (opts.length === 1) return void dropChosen(s, w.id, opts[0].id);
    if (opts.length) s.pending.push({ kind: 'choice', playerId: f.casterId, ...prompt(m('draco.slapAsk', { name: w.name })), options: opts, handler: 'tail-slap', data: { target: w.id } });
  },
});
function dropChosen(s: GameState, pid: PlayerId, id: string) {
  const w = player(s, pid);
  if (id === 'treasure' && w.treasure) dropTreasure(s, w);
  else if (w.items.includes(id)) dropItem(s, w, id);
}
registerChoice('tail-slap', (s, d, [id]) => dropChosen(s, d.data.target, id));

/** The shortest walkable path from a square to another (own doors only; R-D2). */
function walkPath(s: GameState, from: Pos, to: Pos, pid: PlayerId, max = 30): Dir[] | null {
  const prev = new Map<string, { at: Pos; d: Dir } | null>([[posKey(from), null]]);
  let frontier = [from];
  for (let i = 0; i < max && frontier.length; i++) {
    const next: Pos[] = [];
    for (const p of frontier)
      for (const d of DIRS) {
        const st = step(s.board, p, d);
        if (!st || prev.has(posKey(st.to)) || st.edges.some((k) => blocks(s, k, pid)) || objectsAt(s, st.to).some((o) => MOVE_BLOCKING_OBJECTS.has(o.kind))) continue;
        prev.set(posKey(st.to), { at: p, d });
        if (samePos(st.to, to)) {
          const path: Dir[] = [];
          for (let k = posKey(to); prev.get(k);) {
            const e = prev.get(k)!;
            path.unshift(e.d);
            k = posKey(e.at);
          }
          return path;
        }
        next.push(st.to);
      }
    frontier = next;
  }
  return null;
}

// Winged Strike: into the target's square by the most direct path, then 3 physical; through a creature, it flies
register('winged-strike', {
  variants: (ctx) => {
    const via = ctx.origin;
    return [...wizardVariants(ctx, 'los', { attack: true }), ...creatureVariants(ctx, 'los')].filter((x) => {
      const p = x.target.kind === 'wizard' ? player(ctx.s, x.target.playerId).pos : x.target.kind === 'creature' ? creatureById(ctx.s, x.target.creatureId)?.pos : undefined;
      return !!p && !samePos(p, via) && !!walkPath(ctx.s, via, p, ctx.casterId);
    });
  },
  resolve: (s, f) => {
    const tp = f.target.kind === 'wizard' ? player(s, f.target.playerId).pos : f.target.kind === 'creature' ? creatureById(s, f.target.creatureId)?.pos : undefined;
    if (!tp) return;
    const via = viaOf(s, f);
    const path = walkPath(s, via?.pos ?? player(s, f.casterId).pos, tp, f.casterId);
    if (!path) return;
    if (via) {
      // one creature per square: the creature stops beside a creature it strikes
      const dest = f.target.kind === 'creature' ? path.slice(0, -1) : path;
      for (const d of dest) {
        const to = creatureStep(s, via, d);
        if (!to) break;
        via.pos = to;
      }
      log(s, 'creatureMove', m('creature.moves', { creature: creatureName(via) }), via.controller, { creatureId: via.id, to: { ...via.pos } });
    } else {
      const me = player(s, f.casterId);
      for (const d of path) if (!me.alive || !moveOne(s, me, d, { forced: true })) break;
    }
    if (f.target.kind === 'wizard') hitWizard(s, f, f.target.playerId, 3, { magical: false });
    else if (f.target.kind === 'creature') hitCreature(s, f, f.target.creatureId, 3, { magical: false });
  },
});

// ---------------------------------------------------------------------------------------------- Magic Resistance

register('magic-resistance', {
  counterVariants: (ctx, f) => {
    if (f.canceled || !f.isSpell || !f.isAttack || f.casterId === ctx.casterId) return [];
    const mine = f.target.kind === 'wizard' ? f.target.playerId === ctx.casterId : f.target.kind === 'creature' ? creatureById(ctx.s, f.target.creatureId)?.controller === ctx.casterId : false;
    return mine ? [{ target: { kind: 'spell', frameId: f.id }, label: m('draco.resist', { frame: frameLabel(ctx.s, f) }) }] : [];
  },
  resolve: (s, f) => {
    const t = f.target.kind === 'spell' ? s.stack.find((x) => x.id === (f.target as { frameId: string }).frameId) : undefined;
    if (!t || t.canceled) return;
    const attacker = player(s, t.casterId);
    const energy = attacker.hand.filter((c) => cardDef(s, c).type === 'energy');
    if (!energy.length || !attacker.alive) {
      t.canceled = true;
      log(s, 'cancel', m('draco.resisted'), f.casterId);
      return;
    }
    // the attacker chooses: an energy card, or the attack is cancelled (R-D3)
    s.pending.push({
      kind: 'choice',
      playerId: attacker.id,
      ...prompt(m('draco.resistAsk', { name: player(s, f.casterId).name })),
      options: [...energy.map((c) => option(c, m('draco.resistGive', { card: card(cardDef(s, c).id) }))), option('cancel', m('draco.resistCancel'))],
      handler: 'magic-resistance',
      data: { frameId: t.id, to: f.casterId },
    });
  },
});
registerChoice('magic-resistance', (s, d, [id]) => {
  const t = s.stack.find((x) => x.id === d.data.frameId);
  const p = player(s, d.playerId);
  if (id === 'cancel' || !p.hand.includes(id)) {
    if (t) t.canceled = true;
    log(s, 'cancel', m('draco.resisted'), d.data.to);
    return;
  }
  p.hand = p.hand.filter((c) => c !== id);
  const to = player(s, d.data.to);
  to.hand.push(id);
  requireHandLimit(s, to);
  log(s, 'steal', m('draco.resistPaid', { name: p.name, other: to.name }), p.id);
});

readyExpansionSchool('Draconic', draconic);
