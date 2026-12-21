// Chaos (Malefic Curses; specs/013-malefic-curses, card data data/cards/expansions/chaos.json, rulings in rulings.md).
// Random energy is engine.ts committedEnergy; teleporting is hexes.ts teleportWizard; the hooks are hooks.ts.
import chaos from '../../../../data/cards/expansions/chaos.json';
import { isAdjacentSquare, posKey } from '../board.js';
import { readyExpansionSchool } from '../data.js';
import { drawCards, hitWizard, registerChoice } from '../engine.js';
import { canHexAt, MISTS, discardRandom, teleportWizard } from '../hexes.js';
import { addHook, AFTER_FRAME, AFTER_HIT, BEFORE_HIT, EXPANSION_STEP_RUNNERS, PUNCH, SEES } from '../hooks.js';
import { both, card, m, type Msg } from '../msg.js';
import { register, type CastCtx, type Variant } from '../registry.js';
import { rollDie, shuffle } from '../rng.js';
import { canSee, createEffect, damageEdge, damageObject, damageWizard, dropItem, effectsOn, randomDir, requireHandLimit, wizardsAt } from '../rules.js';
import { cardDef, log, player } from '../state.js';
import { frameLabel, squareTargets } from '../targeting.js';
import type { Frame, GameState, PlayerId, PlayerState, Pos } from '../types.js';
import { attackedBy, edgesBordering, lands, threatens, v, wizardVariants } from './common.js';

const option = (id: string, label: Msg) => ({ id, label: both(label).text, msg: label });
const sectorOf = (s: GameState, p: Pos) => s.board.squares[posKey(p)]?.sector;
const frameOf = (s: GameState, f: Frame) => (f.target.kind === 'spell' ? s.stack.find((x) => x.id === (f.target as { frameId: string }).frameId) : undefined);
const spellTarget = (f: Frame, label: Msg): Variant => ({ target: { kind: 'spell', frameId: f.id }, label });
const isAttackSpellOnMe = (ctx: CastCtx, f: Frame) => f.isSpell && !f.canceled && attackedBy(ctx.s, f, ctx.casterId);

/** Move `n` random cards from one hand to another (spell cards only: items and maintained spells aren't in hand). */
function stealRandom(s: GameState, from: PlayerState, to: PlayerState, n: number) {
  const got = shuffle(s, [...from.hand]).slice(0, n);
  if (!got.length) return;
  from.hand = from.hand.filter((c) => !got.includes(c));
  to.hand.push(...got);
  log(s, 'steal', m('chaos.steals', { name: to.name, other: from.name, n: got.length }), to.id);
  requireHandLimit(s, to);
}

// --- Chaos Claws: punches roll on a table ----------------------------------------------------

register('chaos-claws', {
  variants: (ctx) => [v(ctx.s, { kind: 'wizard', playerId: ctx.casterId }, m('target.self'))],
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
    log(s, 'curse', m('chaos.claws', { name: player(s, f.casterId).name }), f.casterId);
  },
});

function clawEffect(s: GameState, f: Frame, p: PlayerState, t: PlayerState, n: number) {
  if (n === 1) hitWizard(s, f, t.id, 4, { magical: true, unevadable: true });
  else if (n === 2) stealRandom(s, t, p, 2);
  else if (n === 3) {
    t.stun += 2;
    log(s, 'stun', m('hex.stunned', { name: t.name, n: 2 }), t.id);
  }
}

addHook(PUNCH, 'Chaos', (s, f, p, t) => {
  if (!effectsOn(s, p.id, 'chaos-claws').length) return false;
  const n = rollDie(s, { roller: p.id, purpose: 'chaos-claws' });
  log(s, 'roll', m('chaos.clawsRoll', { name: p.name, n }), p.id, { value: n });
  if (n === 4) {
    const msg = m('chaos.clawsChoose', { name: t.name });
    s.pending.push({
      kind: 'choice',
      playerId: p.id,
      prompt: both(msg).text,
      promptMsg: msg,
      options: [option('1', m('chaos.claws1')), option('2', m('chaos.claws2')), option('3', m('chaos.claws3'))],
      handler: 'chaos-claws',
      data: { target: t.id, frame: { ...f, mods: {} } },
    });
  } else clawEffect(s, f, p, t, n);
  return true;
});

registerChoice('chaos-claws', (s, d, [k]) => {
  const p = player(s, d.playerId);
  const t = player(s, d.data.target);
  if (p.alive && t.alive) clawEffect(s, d.data.frame as Frame, p, t, Number(k));
});

// --- Chaos Shards: 3 to everyone in line of sight, 3 cracks around you --------------------------

register('chaos-shards', {
  area: true,
  variants: (ctx) => [v(ctx.s, { kind: 'none' }, m('chaos.shards'))],
  resolve: (s, f) => {
    const at = f.origin;
    const hit = s.players.filter((w) => w.alive && w.id !== f.casterId && canSee(s, at, w.pos));
    f.mods.targets = hit.map((w) => w.id);
    for (const w of hit) hitWizard(s, f, w.id, 3, { unevadable: true });
    for (const k of edgesBordering(s, at)) {
      const e = s.board.edges[k];
      if (e && (e.kind === 'wall' || e.kind === 'door') && !e.outer) damageEdge(s, k, 3, f.casterId);
    }
    for (const o of [...s.objects]) if (isAdjacentSquare(s.board, at, o.pos) && s.objects.includes(o)) damageObject(s, o.id, 3, undefined, f.casterId);
  },
});

// --- Dematerialize: half the damage, then teleport 1 square --------------------------------------

register('dematerialize', {
  counterVariants: (ctx, f) => (isAttackSpellOnMe(ctx, f) ? [spellTarget(f, m('chaos.dematerialize', { frame: frameLabel(ctx.s, f) }))] : []),
  resolve: (s, f) => {
    const t = frameOf(s, f);
    if (t) t.mods.demat = [...(t.mods.demat ?? []), f.casterId];
  },
});

addHook(BEFORE_HIT, 'Chaos', (s, f, pid, amount) => (f.mods.demat?.includes(pid) ? Math.floor(amount / 2) : amount));

addHook(AFTER_FRAME, 'Chaos', (s, f) => {
  for (const pid of (f.mods.demat ?? []) as PlayerId[]) {
    const p = player(s, pid);
    if (p.alive) teleportWizard(s, p, randomDir(s), 1);
  }
});

// --- Dispelport: cancel, then swap squares --------------------------------------------------

register('dispelport', {
  counterVariants: (ctx, f) =>
    isAttackSpellOnMe(ctx, f) && !f.mods.area && !f.defId.endsWith('anti-anti') && threatens(ctx.s, f, ctx.casterId) ? [spellTarget(f, m('chaos.dispelport', { frame: frameLabel(ctx.s, f) }))] : [],
  resolve: (s, f) => {
    const t = frameOf(s, f);
    if (!t || t.canceled) return;
    t.canceled = true;
    const me = player(s, f.casterId);
    const them = player(s, t.casterId);
    if (!them.alive) return;
    // both teleport, and ignore tokens and obstacles in their new squares (no enterSquare)
    const a = { ...me.pos };
    me.pos = { ...them.pos };
    them.pos = a;
    log(s, 'move', m('chaos.dispelportLog', { a: me.name, b: them.name }), me.id, { teleport: true });
  },
});

// --- Mind Meld: shuffle both hands together and deal them out --------------------------------

register('mind-meld', {
  variants: (ctx) => wizardVariants(ctx, 'anywhere', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard' || !lands(s, f, f.target.playerId)) return;
    const me = player(s, f.casterId);
    const t = player(s, f.target.playerId);
    // a reflected Mind Meld aims at its own caster: melding with yourself changes nothing (it used to deal every card
    // twice, wiz-war-nhll.1)
    if (t.id === me.id) return;
    const pool = shuffle(s, [...me.hand, ...t.hand]);
    const mine = Math.ceil(pool.length / 2);
    me.hand = pool.slice(0, mine);
    t.hand = pool.slice(mine);
    log(s, 'steal', m('chaos.mindMeld', { a: me.name, b: t.name }), me.id);
    requireHandLimit(s, me);
    requireHandLimit(s, t);
  },
});

// --- Nevermind: damaging attacks steal a random card ----------------------------------------------

register('nevermind', {
  variants: (ctx) => [v(ctx.s, { kind: 'wizard', playerId: ctx.casterId }, m('target.self'))],
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
    log(s, 'curse', m('chaos.nevermind', { name: player(s, f.casterId).name }), f.casterId);
  },
});

addHook(AFTER_HIT, 'Chaos', (s, f, pid) => {
  if (!f.isAttack || pid === f.casterId || !effectsOn(s, f.casterId, 'nevermind').length) return;
  const done: PlayerId[] = f.mods.nevermind ?? [];
  if (done.includes(pid)) return;
  f.mods.nevermind = [...done, pid];
  // "may": taken whenever there is a card (MC-L17)
  stealRandom(s, player(s, pid), player(s, f.casterId), 1);
});

// --- Prismatic Bolt: 1 + a die, then half to another --------------------------------------------

register('prismatic-bolt', {
  variants: (ctx) => wizardVariants(ctx, 'los', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard') return;
    const n = 1 + rollDie(s, { roller: f.casterId, purpose: 'prismatic-bolt' });
    const first = f.target.playerId;
    hitWizard(s, f, first, n);
    const half = Math.floor(n / 2);
    const others = s.players.filter((w) => w.alive && w.id !== first && w.id !== f.casterId && canSee(s, f.origin, w.pos));
    if (!half || !others.length) return;
    const msg = m('chaos.boltSecond', { n: half });
    s.pending.push({
      kind: 'choice',
      playerId: f.casterId,
      prompt: both(msg).text,
      promptMsg: msg,
      options: [...others.map((w) => option(w.id, m('chaos.boltAt', { name: w.name }))), option('none', m('chaos.none'))],
      handler: 'prismatic-bolt',
      data: { frame: { ...f, mods: {} }, n: half },
    });
  },
});

registerChoice('prismatic-bolt', (s, d, [pid]) => {
  if (pid === 'none') return;
  const t = s.players.find((w) => w.id === pid);
  if (t?.alive) hitWizard(s, d.data.frame as Frame, t.id, d.data.n as number);
});

// --- Prismatic Mist: a cloud of markers with a table -----------------------------------------

register('prismatic-mist', {
  variants: (ctx) => squareTargets(ctx, 'sector', (p) => canHexAt(ctx.s, p)).map((t) => v(ctx.s, t, m('hex.placeAt', { pos: posKey((t as { pos: Pos }).pos) }))),
  resolve: (s, f) => mist(s, f),
});
// a player-made card's createMist step (custom/blocks.ts v9, wiz-war-bf9s): the same cloud
EXPANSION_STEP_RUNNERS.createMist = (s, f) => mist(s, f);

function mist(s: GameState, f: Frame) {
  {
    if (f.target.kind !== 'square' || !canHexAt(s, f.target.pos)) return;
    const c = f.target.pos;
    const squares = [c];
    // each empty adjacent square, not across walls or doors
    for (const d of ['N', 'E', 'S', 'W'] as const) {
      const q = { x: c.x + { N: 0, E: 1, S: 0, W: -1 }[d], y: c.y + { N: -1, E: 0, S: 1, W: 0 }[d] };
      if (!s.board.squares[posKey(q)] || !isAdjacentSquare(s.board, c, q) || !canSee(s, c, q)) continue;
      if (canHexAt(s, q)) squares.push(q);
    }
    createEffect(s, f, { tokens: null, data: { mist: 'prismatic-mist', squares } });
    log(s, 'create', m('chaos.mist', { n: squares.length }), f.casterId, { squares });
  }
}

MISTS['prismatic-mist'] = (s, p) => {
  const n = rollDie(s, { roller: p.id, purpose: 'prismatic-mist' });
  log(s, 'roll', m('chaos.mistRoll', { name: p.name, n }), p.id, { value: n });
  if (n === 1) damageWizard(s, p.id, 2, { magical: true, sourceId: null, isAttack: false });
  else if (n === 2) discardRandom(s, p, 2);
  else if (n === 3) {
    if (s.players[s.turn.active].id === p.id) s.turn.movement = Math.max(0, s.turn.movement - 2);
    log(s, 'slow', m('chaos.mistSlow', { name: p.name }), p.id);
  } else {
    drawCards(s, p, 2);
    requireHandLimit(s, p);
  }
};

// --- Prismatic Storm: two dice to everyone else in your sector, half to you ---------------------

register('prismatic-storm', {
  area: true,
  variants: (ctx) => [v(ctx.s, { kind: 'none' }, m('chaos.storm'))],
  resolve: (s, f) => {
    const me = player(s, f.casterId);
    const sec = sectorOf(s, me.pos);
    const n = rollDie(s, { roller: f.casterId, purpose: 'prismatic-storm' }) + rollDie(s, { roller: f.casterId, purpose: 'prismatic-storm' });
    log(s, 'roll', m('chaos.stormRoll', { n }), f.casterId, { value: n });
    const hit = s.players.filter((w) => w.alive && w.id !== me.id && sectorOf(s, w.pos) === sec);
    f.mods.targets = hit.map((w) => w.id);
    for (const w of hit) hitWizard(s, f, w.id, n, { unevadable: true });
    if (me.alive) damageWizard(s, me.id, Math.floor(n / 2), { magical: true, sourceId: me.id, isAttack: false });
  },
});

// --- Second Sight: line of sight to every wizard in your sector --------------------------------

register('second-sight', {
  variants: (ctx) => [v(ctx.s, { kind: 'wizard', playerId: ctx.casterId }, m('target.self'))],
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
    log(s, 'curse', m('chaos.secondSight', { name: player(s, f.casterId).name }), f.casterId);
  },
});

addHook(SEES, 'Chaos', (s, casterId, _from, to) => {
  if (!effectsOn(s, casterId, 'second-sight').length || !wizardsAt(s, to).length) return false;
  return sectorOf(s, player(s, casterId).pos) === sectorOf(s, to);
});

// --- Yank!: after an attack's damage, steal a treasure or item from the attacker -----------------

register('yank', {
  counterVariants: (ctx, f) => {
    if (!f.isAttack || f.canceled || !attackedBy(ctx.s, f, ctx.casterId)) return [];
    const a = player(ctx.s, f.casterId);
    const out: Variant[] = [];
    if (a.treasure) out.push({ ...spellTarget(f, m('chaos.yankTreasure', { name: a.name })), params: { treasure: true } });
    for (const c of a.items) out.push({ ...spellTarget(f, m('chaos.yankItem', { name: a.name, card: card(cardDef(ctx.s, c).id) })), params: { item: c } });
    return out;
  },
  resolve: (s, f) => {
    const t = frameOf(s, f);
    if (t) t.mods.yank = [...(t.mods.yank ?? []), { pid: f.casterId, treasure: !!f.params.treasure, item: f.params.item ?? null }];
  },
});

addHook(AFTER_FRAME, 'Chaos', (s, f) => {
  for (const y of (f.mods.yank ?? []) as { pid: PlayerId; treasure: boolean; item: string | null }[]) {
    if (!(f.mods.dealt?.[y.pid] > 0)) continue;
    const me = player(s, y.pid);
    const a = player(s, f.casterId);
    if (y.treasure && a.treasure) {
      const tr = s.treasures.find((x) => x.id === a.treasure)!;
      a.treasure = null;
      tr.carriedBy = null;
      tr.pos = { ...me.pos };
      log(s, 'steal', m('chaos.yanked', { name: me.name, other: a.name }), me.id);
    } else if (y.item && a.items.includes(y.item)) {
      dropItem(s, a, y.item, me.pos);
      log(s, 'steal', m('chaos.yanked', { name: me.name, other: a.name }), me.id);
    }
  }
});

readyExpansionSchool('Chaos', chaos);
