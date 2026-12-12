// Totem (Bestial Forces; specs/014-bestial-forces, card data data/cards/expansions/totem.json, rulings BF-L4, BF-L5
// and R-T2..R-T9 in rulings.md). The six spirits are created board objects (1 damage or 1 crack destroys one) with an
// effect while their caster maintains them; several cards count Totems. Anti-Anti, Negate Neutral and Planar Call
// share the code of the cards they reprint.
import totem from '../../../../data/cards/expansions/totem.json';
import { DELTA, isAdjacentSquare, posKey } from '../board.js';
import { CREATURES, adjacentFoes, creatureById, creatures, creaturesAt, hitCreature, summonImpl } from '../creatures.js';
import { readyExpansionSchool } from '../data.js';
import { hitWizard } from '../engine.js';
import { addHook, AFTER_HIT, AFTER_MOVE, DAMAGE_TAKEN, ENERGY_OF, KEEP_TOKENS, SECTOR_ENTER, SEES, TURN_START } from '../hooks.js';
import { card, m } from '../msg.js';
import { register, type CastCtx, type Variant } from '../registry.js';
import { rollDie } from '../rng.js';
import { canCreateAt, canSee, createEffect, damageWizard, FRAGILE_OBJECTS, OBJECT_CRACKS } from '../rules.js';
import { activePlayer, cardDef, log, newId, player } from '../state.js';
import { DAMAGEABLE_OBJECTS, frameLabel } from '../targeting.js';
import type { Dir, GameState, PlayerId, PlayerState, Pos, Target } from '../types.js';
import { damageTarget, owcTargets, v } from './common.js';

const DIRS: Dir[] = ['N', 'E', 'S', 'W'];
const SPIRITS = ['bear', 'cat', 'owl', 'raven', 'serpent', 'wolf'] as const;
type Spirit = (typeof SPIRITS)[number];
const kindOf = (sp: Spirit) => `spirit-of-the-${sp}`;
const sectorOf = (s: GameState, p: Pos) => s.board.squares[posKey(p)]?.sector;
// 1 damage or 1 crack destroys a spirit
for (const sp of SPIRITS) {
  OBJECT_CRACKS[kindOf(sp)] = 1;
  DAMAGEABLE_OBJECTS.add(kindOf(sp));
  FRAGILE_OBJECTS.add(kindOf(sp));
}

/** Every Totem on the board, any owner: the spirits and the Totem Spirit (BF-L4). */
export function totemsInPlay(s: GameState, sector?: number): number {
  const spirits = s.objects.filter((o) => o.kind.startsWith('spirit-of-the-') && (sector === undefined || sectorOf(s, o.pos) === sector)).length;
  const beasts = creatures(s).filter((c) => c.kind === 'totem-spirit' && (sector === undefined || sectorOf(s, c.pos) === sector)).length;
  return spirits + beasts;
}

/** Totem spells a wizard maintains (R-T9: Feral Strike, Wrath of the Ancestors). */
export function maintainedTotems(s: GameState, pid: PlayerId): number {
  return s.effects.filter((e) => e.casterId === pid && e.maintained && cardDef(s, e.cardId).traits.includes('Totem')).length;
}

/** Sectors where `pid` maintains this spirit (several of one kind don't stack: R-T3). */
function spiritSectors(s: GameState, pid: PlayerId, sp: Spirit): Set<number> {
  const out = new Set<number>();
  for (const o of s.objects) if (o.kind === kindOf(sp) && o.ownerId === pid && s.effects.some((e) => e.id === o.effectId)) out.add(sectorOf(s, o.pos));
  return out;
}
const withSpirit = (s: GameState, pid: PlayerId, sp: Spirit, at: Pos) => spiritSectors(s, pid, sp).has(sectorOf(s, at));

// ---------------------------------------------------------------------------------------------- spirits

for (const sp of SPIRITS)
  register(`spirit-of-the-${sp}`, {
    variants: (ctx: CastCtx) =>
      DIRS.map((d) => ({ x: ctx.origin.x + DELTA[d].x, y: ctx.origin.y + DELTA[d].y }))
        .filter((q) => isAdjacentSquare(ctx.s.board, ctx.origin, q) && canSee(ctx.s, ctx.origin, q) && canCreateAt(ctx.s, q) && !creaturesAt(ctx.s, q).length)
        .map((q) => v(ctx.s, { kind: 'square', pos: q }, m('totem.spiritAt', { pos: posKey(q) }))),
    resolve: (s, f) => {
      if (f.target.kind !== 'square' || !canCreateAt(s, f.target.pos)) return;
      const e = createEffect(s, f, { tokens: null });
      s.objects.push({ id: newId(s, 'o'), kind: kindOf(sp), pos: { ...f.target.pos }, effectId: e.id, ownerId: f.casterId, cracks: 0 });
      log(s, 'create', m('totem.spirit', { name: player(s, f.casterId).name, card: card(cardDef(s, f.cardId).id) }), f.casterId, { kind: kindOf(sp), pos: { ...f.target.pos } });
    },
  });

// Bear: while you are in its sector, 2 less damage
addHook(DAMAGE_TAKEN, 'Totem', (s, p) => (withSpirit(s, p.id, 'bear', p.pos) ? -2 : 0));

// Cat: a paid step into its sector earns one free step (R-T4)
addHook(AFTER_MOVE, 'Totem', (s, p) => {
  if (s.turn.flags.catFree) {
    delete s.turn.flags.catFree;
    return;
  }
  if (!withSpirit(s, p.id, 'cat', p.pos)) return;
  s.turn.movement += 1;
  s.turn.flags.catFree = true;
  log(s, 'move', m('totem.cat', { name: p.name }), p.id);
});

// Owl: casting in its sector, sight of everything in the sector
addHook(SEES, 'Totem', (s, casterId, from, to) => withSpirit(s, casterId, 'owl', from) && sectorOf(s, from) === sectorOf(s, to));

// Raven: in its sector, temporary spells keep their energy (R-T5: always)
addHook(KEEP_TOKENS, 'Totem', (s, p) => withSpirit(s, p.id, 'raven', p.pos));

// Serpent: another wizard entering (R-T6) or starting his turn in its sector: -1 base speed, 1 unreducible damage
function serpentBite(s: GameState, p: PlayerState) {
  for (const o of s.objects) {
    if (o.kind !== kindOf('serpent') || !o.ownerId || o.ownerId === p.id || sectorOf(s, o.pos) !== sectorOf(s, p.pos)) continue;
    if (!s.effects.some((e) => e.id === o.effectId)) continue;
    log(s, 'damage', m('totem.serpent', { name: p.name }), p.id);
    if (activePlayer(s).id === p.id && s.turn.phase === 'moveCast') {
      s.turn.baseSpeed = Math.max(0, s.turn.baseSpeed - 1);
      s.turn.movement = Math.max(0, s.turn.movement - 1);
    }
    damageWizard(s, p.id, 1, { magical: true, sourceId: o.ownerId, isAttack: false, exact: true });
    return;
  }
}
addHook(SECTOR_ENTER, 'Totem', serpentBite);
addHook(TURN_START, 'Totem', serpentBite);

// Wolf: in its sector, your attacks that damage a wizard do 2 more (R-T7: once per attack and wizard)
addHook(AFTER_HIT, 'Totem', (s, f, pid) => {
  const me = s.players.find((x) => x.id === f.casterId);
  if (!f.isAttack || !me || pid === me.id || !withSpirit(s, me.id, 'wolf', me.pos)) return;
  const done: PlayerId[] = f.mods.wolf ?? [];
  if (done.includes(pid)) return;
  f.mods.wolf = [...done, pid];
  log(s, 'damage', m('totem.wolf', { name: player(s, pid).name }), pid);
  damageWizard(s, pid, 2, { magical: false, sourceId: me.id, isAttack: true });
});

// ---------------------------------------------------------------------------------------------- counting cards

ENERGY_OF.totem = (s) => 1 + totemsInPlay(s);
register('spiritual-infusion', { resolve: () => {} });

/** The Totem Spirit: moves (not attacks) through walls and doors; its attack is Totems in play, magical. */
CREATURES['totem-spirit'] = {
  speed: 3,
  life: 4,
  throughWalls: true,
  attacks: [
    {
      label: m('creature.attack.strike'),
      targets: adjacentFoes,
      resolve: (s, f) => void damageTarget(s, f, f.target, totemsInPlay(s)),
    },
  ],
};
register('summon-totem-spirit', summonImpl('totem-spirit'));

/** Whose Totems the target counts (the wizard, or the wizard maintaining a creature or object). */
function targetOwner(s: GameState, t: Target): PlayerId | null {
  if (t.kind === 'wizard') return t.playerId;
  if (t.kind === 'creature') return creatureById(s, t.creatureId)?.controller ?? null;
  if (t.kind === 'object') return s.objects.find((o) => o.id === t.objectId)?.ownerId ?? null;
  return null;
}

register('feral-strike', {
  variants: (ctx) => owcTargets(ctx, 'adjacent'),
  onCast: (s, f) => {
    const owner = targetOwner(s, f.target);
    // more maintained Totems than the target: can't be reduced, cancelled or evaded
    if (maintainedTotems(s, f.casterId) > (owner ? maintainedTotems(s, owner) : 0)) f.mods.uncancelable = f.mods.feral = true;
  },
  resolve: (s, f) => {
    const n = rollDie(s, { roller: f.casterId, purpose: 'feral-strike' });
    log(s, 'roll', m('totem.feralRoll', { n }), f.casterId, { value: n });
    const strong = !!f.mods.feral;
    if (f.target.kind === 'wizard') hitWizard(s, f, f.target.playerId, n, { magical: false, unevadable: strong, exact: strong });
    else if (f.target.kind === 'creature') hitCreature(s, f, f.target.creatureId, n, { magical: false, unevadable: strong });
    else damageTarget(s, f, f.target, n, { magical: false });
  },
});

register('primal-scream', {
  area: true,
  variants: (ctx) => [v(ctx.s, { kind: 'none' }, m('totem.scream'))],
  resolve: (s, f) => {
    // every wizard, the caster too (R-T8): damage = Totems in his sector, any owner
    const hits = s.players.filter((w) => w.alive).map((w) => [w, totemsInPlay(s, sectorOf(s, w.pos))] as const);
    f.mods.targets = hits.filter(([, n]) => n > 0).map(([w]) => w.id);
    for (const [w, n] of hits) if (n > 0) hitWizard(s, f, w.id, n);
  },
});

register('wrath-of-the-ancestors', {
  counterVariants: (ctx, f) => {
    if (f.kind !== 'pickup' || f.casterId === ctx.casterId || f.target.kind !== 'treasure') return [];
    const picker = player(ctx.s, f.casterId);
    const home = ctx.s.board.homes[ctx.casterId];
    if (sectorOf(ctx.s, picker.pos) !== sectorOf(ctx.s, home)) return [];
    return [{ target: { kind: 'spell', frameId: f.id }, label: m('totem.wrath', { frame: frameLabel(ctx.s, f), n: 2 + maintainedTotems(ctx.s, ctx.casterId) }) }] as Variant[];
  },
  resolve: (s, f) => {
    const t = f.target.kind === 'spell' ? s.stack.find((x) => x.id === (f.target as { frameId: string }).frameId) : undefined;
    if (!t) return;
    const n = 2 + maintainedTotems(s, f.casterId);
    log(s, 'damage', m('totem.wrathHits', { name: player(s, t.casterId).name, n }), t.casterId);
    damageWizard(s, t.casterId, n, { magical: true, sourceId: f.casterId, isAttack: false });
  },
});

readyExpansionSchool('Totem', totem);
