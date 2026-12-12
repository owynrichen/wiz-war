// Necromancy (Malefic Curses; specs/013-malefic-curses, card data data/cards/expansions/necromancy.json, rulings in
// rulings.md). The hooks are hooks.ts; Yank! is chaos.ts (shared by name).
import necromancy from '../../../../data/cards/expansions/necromancy.json';
import { DELTA, isAdjacentSquare, onBoard, posKey, samePos } from '../board.js';
import { readyExpansionSchool } from '../data.js';
import { hitWizard } from '../engine.js';
import { addHook, AFTER_FRAME, AFTER_HIT, BEFORE_HIT, CAST_ORIGINS, DAMAGE_TAKEN, ENTER, OBJECT_GONE, STEP_THROUGH } from '../hooks.js';
import { m } from '../msg.js';
import { register, type CastCtx, type Variant } from '../registry.js';
import { rollDie } from '../rng.js';
import { canCreateAt, canSee, createEffect, damageWizard, effectsOn, healWizard, objectsAt, wizardsAt } from '../rules.js';
import { cardDef, log, newId, player } from '../state.js';
import { frameLabel, squareTargets } from '../targeting.js';
import type { Dir, Frame, GameState, PlayerId, Pos } from '../types.js';
import { attackedBy, creatureVariants, damageTarget, threatens, v, wizardVariants } from './common.js';
import { queueMove } from '../moves.js';

const DIRS: Dir[] = ['N', 'E', 'S', 'W'];
const frameOf = (s: GameState, f: Frame) => (f.target.kind === 'spell' ? s.stack.find((x) => x.id === (f.target as { frameId: string }).frameId) : undefined);
const selfVariant = (ctx: CastCtx) => [v(ctx.s, { kind: 'wizard', playerId: ctx.casterId }, m('target.self'))];
const physical = (s: GameState, pid: PlayerId, n: number) => damageWizard(s, pid, n, { magical: false, sourceId: null, isAttack: false });

// --- Bone Armor -------------------------------------------------------------------------

register('bone-armor', {
  // "cannot be countered": no counter window
  mundane: true,
  variants: selfVariant,
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
    log(s, 'curse', m('necro.boneArmor', { name: player(s, f.casterId).name }), f.casterId);
  },
  onEnd: (s, _effectId, e) => {
    const owner = e && e.target.kind === 'wizard' ? s.players.find((p) => p.id === (e.target as { playerId: string }).playerId) : undefined;
    if (!owner?.alive) return;
    log(s, 'damage', m('necro.boneArmorBurst', { name: owner.name }), owner.id);
    for (const w of s.players) if (w.alive && w.id !== owner.id && (samePos(w.pos, owner.pos) || isAdjacentSquare(s.board, owner.pos, w.pos))) physical(s, w.id, 1);
  },
});

addHook(DAMAGE_TAKEN, 'Necromancy', (s, p) => (effectsOn(s, p.id, 'bone-armor').length ? -1 : 0));

addHook(ENTER, 'Necromancy', (s, p) => {
  for (const o of s.players) {
    if (o.id === p.id || !o.alive || !samePos(o.pos, p.pos) || !effectsOn(s, o.id, 'bone-armor').length) continue;
    log(s, 'damage', m('necro.boneSpikes', { name: p.name, other: o.name }), p.id);
    physical(s, p.id, 1);
  }
});

// --- Boneyard -------------------------------------------------------------------------

register('boneyard', {
  variants: (ctx) => squareTargets(ctx, 'los', (p) => canCreateAt(ctx.s, p)).map((t) => v(ctx.s, t, m('neutral.creationAt', { kind: 'boneyard', pos: posKey((t as { pos: Pos }).pos) }))),
  resolve: (s, f) => {
    if (f.target.kind !== 'square' || !canCreateAt(s, f.target.pos)) return;
    const eff = createEffect(s, f, { tokens: null });
    s.objects.push({ id: newId(s, 'o'), kind: 'boneyard', pos: { ...f.target.pos }, effectId: eff.id, ownerId: f.casterId, cracks: 0 });
    log(s, 'create', m('necro.boneyard'), f.casterId);
  },
});

addHook(ENTER, 'Necromancy', (s, p) => {
  if (!objectsAt(s, p.pos).some((o) => o.kind === 'boneyard')) return;
  const n = rollDie(s, { roller: p.id, purpose: 'boneyard' });
  log(s, 'damage', m('necro.boneyardEnter', { name: p.name, n }), p.id, { value: n });
  physical(s, p.id, n);
});

addHook(OBJECT_GONE, 'Necromancy', (s, o) => {
  if (o.kind !== 'boneyard') return;
  const n = rollDie(s, { roller: o.ownerId ?? null, purpose: 'boneyard-shatter' });
  log(s, 'damage', m('necro.boneyardShatters', { n }), undefined, { value: n, pos: { ...o.pos } });
  for (const w of s.players) if (w.alive && canSee(s, o.pos, w.pos)) physical(s, w.id, n);
});

// --- Cloak of Shadows (item) ------------------------------------------------------------

register('cloak-of-shadows', { resolve: () => {} });

addHook(STEP_THROUGH, 'Necromancy', (s, p, e) => {
  if (!p.items.some((c) => s.cards[c] && cardDef(s, c).name === 'Cloak of Shadows')) return false;
  return e.kind === 'door' || (e.kind === 'wall' && e.cracks > 0);
});

// --- Delay Death ------------------------------------------------------------------------

register('delay-death', {
  counterVariants: (ctx, f) =>
    !f.canceled && f.casterId !== ctx.casterId && threatens(ctx.s, f, ctx.casterId)
      ? [{ target: { kind: 'spell', frameId: f.id }, label: m('necro.delayDeath', { frame: frameLabel(ctx.s, f) }) }]
      : [],
  resolve: (s, f) => {
    const t = frameOf(s, f);
    if (t) t.mods.delayDeath = [...(t.mods.delayDeath ?? []), f.casterId];
  },
});

// life can't go below 1 from that source (MC-L23): the damage is capped before it is dealt
addHook(BEFORE_HIT, 'Necromancy', (s, f, pid, amount) => {
  if (!f.mods.delayDeath?.includes(pid)) return amount;
  const p = player(s, pid);
  return Math.min(amount, Math.max(0, p.life - 1) + (f.reduce[pid] ?? 0));
});

addHook(AFTER_FRAME, 'Necromancy', (s, f) => {
  for (const pid of (f.mods.delayDeath ?? []) as PlayerId[]) {
    const p = player(s, pid);
    if (!p.alive) continue;
    const n = rollDie(s, { roller: pid, purpose: 'delay-death' });
    log(s, 'heal', m('necro.delayDeathHeal', { name: p.name, n }), pid, { value: n });
    healWizard(s, pid, n);
  }
});

// --- Drain Life, Spectral Grasp, Wraith Strike ----------------------------------------------

register('drain-life', {
  variants: (ctx) => [...wizardVariants(ctx, 'adjacent', { attack: true }), ...creatureVariants(ctx, 'adjacent')],
  resolve: (s, f) => {
    if (f.target.kind === 'creature') return void damageTarget(s, f, f.target, f.energy);
    if (f.target.kind !== 'wizard') return;
    const dealt = hitWizard(s, f, f.target.playerId, f.energy);
    if (dealt > 0) healWizard(s, f.casterId, Math.ceil(f.energy / 2));
  },
});

/** Wizards in the squares next to the caster, seen even through walls and doors (Spectral Grasp). */
function graspTargets(ctx: CastCtx): Variant[] {
  const out: Variant[] = [];
  for (const d of DIRS) {
    const q = { x: ctx.origin.x + DELTA[d].x, y: ctx.origin.y + DELTA[d].y };
    if (!onBoard(ctx.s.board, q)) continue;
    for (const w of wizardsAt(ctx.s, q)) if (w.id !== ctx.casterId) out.push(v(ctx.s, { kind: 'wizard', playerId: w.id }));
  }
  return out;
}

register('spectral-grasp', {
  variants: graspTargets,
  resolve: (s, f) => {
    if (f.target.kind === 'wizard') hitWizard(s, f, f.target.playerId, f.energy);
  },
});

register('wraith-strike', {
  variants: (ctx) => [...wizardVariants(ctx, 'sector', { attack: true }), ...creatureVariants(ctx, 'sector')],
  resolve: (s, f) => {
    if (f.target.kind === 'creature') damageTarget(s, f, f.target, 3);
    if (f.target.kind === 'wizard') hitWizard(s, f, f.target.playerId, 3);
  },
});

// --- Enervate ------------------------------------------------------------------------

register('enervate', {
  variants: selfVariant,
  resolve: (s, f) => {
    createEffect(s, f, { target: { kind: 'wizard', playerId: f.casterId } });
    log(s, 'curse', m('necro.enervate', { name: player(s, f.casterId).name }), f.casterId);
  },
});

addHook(AFTER_HIT, 'Necromancy', (s, f, pid) => {
  if (!f.isAttack || pid === f.casterId || !effectsOn(s, f.casterId, 'enervate').length) return;
  const done: PlayerId[] = f.mods.enervate ?? [];
  if (done.includes(pid)) return;
  f.mods.enervate = [...done, pid];
  const lost = damageWizard(s, pid, 1, { magical: true, sourceId: f.casterId, isAttack: true });
  log(s, 'damage', m('necro.enervateHit', { name: player(s, pid).name }), pid);
  if (lost > 0) healWizard(s, f.casterId, 1);
});

// --- Ghost Shield ------------------------------------------------------------------------

register('ghost-shield', {
  counterVariants: (ctx, f) =>
    f.isSpell && f.isAttack && !f.canceled && attackedBy(ctx.s, f, ctx.casterId) && !f.defId.endsWith('anti-anti')
      ? [{ target: { kind: 'spell', frameId: f.id }, label: m('necro.ghostShield', { frame: frameLabel(ctx.s, f) }) }]
      : [],
  resolve: (s, f) => {
    const t = frameOf(s, f);
    if (!t || t.canceled) return;
    const n = rollDie(s, { roller: f.casterId, purpose: 'ghost-shield' });
    log(s, 'roll', m('necro.ghostRoll', { n }), f.casterId, { value: n });
    if (n === 2 || n === 4) t.canceled = true;
    if (n === 3 && t.target.kind === 'wizard' && t.target.playerId === f.casterId) {
      // the caster becomes the target and you the caster; modifiers on the spell still apply
      const attacker = t.casterId;
      t.target = { kind: 'wizard', playerId: attacker };
      t.casterId = f.casterId;
      t.origin = { ...player(s, f.casterId).pos };
      t.mods.reflected = true;
      log(s, 'reflect', m('necro.ghostReflect'), f.casterId);
    }
    if (n === 4) {
      const me = player(s, f.casterId);
      const them = player(s, t.casterId);
      log(s, 'damage', m('necro.ghostBerserk'), f.casterId);
      damageWizard(s, them.id, 3, { magical: true, sourceId: me.id, isAttack: false });
      damageWizard(s, me.id, 3, { magical: true, sourceId: null, isAttack: false });
    }
  },
});

// --- Screaming Skull -------------------------------------------------------------------------

register('screaming-skull', {
  variants: (ctx) => wizardVariants(ctx, 'sector', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard') return;
    const pid = f.target.playerId;
    hitWizard(s, f, pid, 2);
    if (player(s, pid).alive) queueMove(s, f.casterId, pid, rollDie(s, { roller: f.casterId, purpose: 'screaming-skull' }));
  },
});

// --- Skull Servant -----------------------------------------------------------------------

register('skull-servant', {
  variants: (ctx) => squareTargets(ctx, 'los', (p) => canCreateAt(ctx.s, p)).map((t) => v(ctx.s, t, m('neutral.creationAt', { kind: 'skull-servant', pos: posKey((t as { pos: Pos }).pos) }))),
  resolve: (s, f) => {
    if (f.target.kind !== 'square' || !canCreateAt(s, f.target.pos)) return;
    const eff = createEffect(s, f, { tokens: null });
    s.objects.push({ id: newId(s, 'o'), kind: 'skull-servant', pos: { ...f.target.pos }, effectId: eff.id, ownerId: f.casterId, cracks: 0 });
    log(s, 'create', m('necro.skullServant'), f.casterId);
  },
});

addHook(CAST_ORIGINS, 'Necromancy', (s, pid) => s.objects.filter((o) => o.kind === 'skull-servant' && o.ownerId === pid).map((o) => o.pos));

readyExpansionSchool('Necromancy', necromancy);
