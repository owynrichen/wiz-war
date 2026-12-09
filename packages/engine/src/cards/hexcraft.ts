// Hexcraft (Malefic Curses; specs/013-malefic-curses, card data data/cards/expansions/hexcraft.json, rulings in
// rulings.md). Hexes live in hexes.ts; this module registers the cards and marks the school ready.
import hexcraft from '../../../../data/cards/expansions/hexcraft.json';
import { posKey } from '../board.js';
import { readyExpansionSchool } from '../data.js';
import { hitWizard, registerChoice } from '../engine.js';
import { canHexAt, HEXES } from '../hexes.js';
import { both, card, m, type Msg } from '../msg.js';
import { register, type Variant } from '../registry.js';
import { rollDie } from '../rng.js';
import { checkStep, createEffect, dropItem, dropTreasure, moveOne } from '../rules.js';
import { log, player } from '../state.js';
import { frameLabel, squareTargets, wizardTargets } from '../targeting.js';
import type { Dir, Frame, GameState, PlayerId } from '../types.js';
import { attackedBy, lands, threatens, v, wizardVariants } from './common.js';

const cardOf = (s: GameState, cardId: string) => card(s.cards[cardId].defId);
const option = (id: string, label: Msg) => ({ id, label: both(label).text, msg: label });
const frameOf = (s: GameState, f: Frame) => (f.target.kind === 'spell' ? s.stack.find((x) => x.id === (f.target as { frameId: string }).frameId) : undefined);

// --- hexes (MC-R6 to MC-R8) ------------------------------------------------------------

function hexSpell(key: string) {
  if (!HEXES[key]) throw new Error(`no hex ${key}`);
  return {
    variants: (ctx: Parameters<NonNullable<import('../registry.js').CardImpl['variants']>>[0]) =>
      squareTargets(ctx, 'sector', (p) => canHexAt(ctx.s, p)).map((t) => v(ctx.s, t, m('hex.placeAt', { pos: posKey((t as { pos: { x: number; y: number } }).pos) }))),
    resolve: (s: GameState, f: Frame) => {
      if (f.target.kind !== 'square' || !canHexAt(s, f.target.pos)) return;
      createEffect(s, f, { tokens: null, data: { hex: key } });
      log(s, 'create', m('hex.placed', { hex: card(f.defId) }), f.casterId, { pos: { ...f.target.pos } });
    },
  };
}
for (const k of ['hex-of-pain', 'hex-of-amnesia', 'hex-of-lethargy', 'hex-of-teleportation']) register(k, hexSpell(k));

// --- curses (the base game's Curse trait, as Acid Bath) ---------------------------------

register('curse-of-fire', {
  variants: (ctx) => wizardVariants(ctx, 'los', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard' || !lands(s, f, f.target.playerId)) return;
    const pid = f.target.playerId;
    hitWizard(s, f, pid, 1 + rollDie(s), { element: 'fire', unevadable: true });
    // the burning lasts while the spell does: 1 fire damage at his Time Passes (engine.ts startTurn)
    if (player(s, pid).alive) {
      createEffect(s, f);
      log(s, 'curse', m('hex.curseOfFire', { name: player(s, pid).name }), pid);
    }
  },
});

register('curse-of-ice', {
  variants: (ctx) => wizardVariants(ctx, 'los', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard' || !lands(s, f, f.target.playerId)) return;
    const pid = f.target.playerId;
    hitWizard(s, f, pid, 2, { element: 'water', unevadable: true });
    // base speed 2 and no speed boosts while it lasts (rules.ts baseSpeed, engine.ts boost)
    if (player(s, pid).alive) {
      createEffect(s, f);
      log(s, 'curse', m('hex.curseOfIce', { name: player(s, pid).name }), pid);
    }
  },
});

register('counter-curse', {
  counterVariants: (ctx, f) =>
    attackedBy(ctx.s, f, ctx.casterId) && f.isSpell && !f.canceled && !f.defId.endsWith('anti-anti')
      ? [{ target: { kind: 'spell', frameId: f.id }, label: m('hex.counterCurse', { frame: frameLabel(ctx.s, f) }) }]
      : [],
  resolve: (s, f) => {
    const t = frameOf(s, f);
    if (!t || t.canceled) return;
    t.canceled = true;
    // tokens equal to the cancelled spell's energy; while they last its caster can't cast counters (MC-L11)
    createEffect(s, f, { target: { kind: 'wizard', playerId: t.casterId }, tokens: Math.max(1, t.energy), data: { noCounters: t.casterId } });
    log(s, 'curse', m('hex.counterCurseLog', { name: player(s, t.casterId).name }), t.casterId);
  },
});

// --- attacks ------------------------------------------------------------------------

register('scourge', {
  variants: (ctx) => wizardVariants(ctx, 'los', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard') return;
    const t = player(s, f.target.playerId);
    // cards in hand only (items and maintained spells are not in p.hand)
    hitWizard(s, f, t.id, t.hand.length);
  },
});

register('stunning-gaze', {
  variants: (ctx) => wizardVariants(ctx, 'los', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard' || !lands(s, f, f.target.playerId)) return;
    const t = player(s, f.target.playerId);
    hitWizard(s, f, t.id, 2, { unevadable: true });
    if (t.alive) {
      t.stun += 2;
      log(s, 'stun', m('hex.stunned', { name: t.name, n: 2 }), t.id);
    }
  },
});

register('terrify', {
  variants: (ctx) => {
    const out: Variant[] = [];
    for (const t of wizardTargets(ctx, 'los', { attack: true })) {
      if (t.kind !== 'wizard') continue;
      const w = player(ctx.s, t.playerId);
      const label = m('hex.terrify', { name: w.name });
      if (w.treasure) out.push(v(ctx.s, t, m('hex.terrifyDrop', { name: w.name, what: m('hex.treasure') }), { treasure: true }));
      for (const c of w.items) out.push(v(ctx.s, t, m('hex.terrifyDrop', { name: w.name, what: cardOf(ctx.s, c) }), { item: c }));
      if (!w.treasure && !w.items.length) out.push(v(ctx.s, t, label));
    }
    return out;
  },
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard' || !lands(s, f, f.target.playerId)) return;
    const t = player(s, f.target.playerId);
    if (f.params.treasure && t.treasure) dropTreasure(s, t);
    else if (f.params.item && t.items.includes(f.params.item)) dropItem(s, t, f.params.item);
    queueMove(s, f.casterId, t.id, 3);
  },
});

/** The caster moves a wizard up to `left` squares, one step at a time ("moves as normal, per your direction"). */
export function queueMove(s: GameState, casterId: PlayerId, pid: PlayerId, left: number) {
  const t = player(s, pid);
  if (!t.alive || left <= 0) return;
  const dirs = (['N', 'E', 'S', 'W'] as Dir[]).filter((d) => checkStep(s, t, d).ok);
  if (!dirs.length) return;
  const msg = m('hex.moveTarget', { name: t.name, n: left });
  s.pending.push({
    kind: 'choice',
    playerId: casterId,
    prompt: both(msg).text,
    promptMsg: msg,
    options: [...dirs.map((d) => option(d, m('attacks.dir', { d: { N: 'north', E: 'east', S: 'south', W: 'west' }[d] }))), option('stop', m('hex.stop'))],
    handler: 'hex-move-target',
    data: { target: pid, left },
  });
}

registerChoice('hex-move-target', (s, d, [dir]) => {
  if (dir === 'stop') return;
  const t = player(s, d.data.target);
  if (!t.alive || !checkStep(s, t, dir as Dir).ok) return;
  moveOne(s, t, dir as Dir, { forced: true });
  queueMove(s, d.playerId, t.id, (d.data.left as number) - 1);
});

// --- Flux Shield: reduce one source's damage by a die (counter, as Shield) ----------------

register('flux-shield', {
  counterVariants: (ctx, f) =>
    !f.canceled && f.kind !== 'pickup' && f.casterId !== ctx.casterId && threatens(ctx.s, f, ctx.casterId)
      ? [{ target: { kind: 'spell', frameId: f.id }, label: m('hex.fluxShield', { frame: frameLabel(ctx.s, f) }) }]
      : [],
  resolve: (s, f) => {
    const t = frameOf(s, f);
    if (!t) return;
    const n = rollDie(s);
    t.reduce[f.casterId] = (t.reduce[f.casterId] ?? 0) + n;
    log(s, 'shield', m('hex.fluxShieldLog', { name: player(s, f.casterId).name, n }), f.casterId);
  },
});

// --- Beguile: the next neutral or extra attack spell is cast from the target's square -------

register('beguile', {
  variants: (ctx) => wizardVariants(ctx, 'anywhere', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard' || !lands(s, f, f.target.playerId)) return;
    const t = player(s, f.target.playerId);
    s.turn.flags.beguile = { pos: { ...t.pos }, by: f.casterId };
    log(s, 'curse', m('hex.beguile', { name: t.name }), t.id);
  },
});

readyExpansionSchool('Hexcraft', hexcraft);
