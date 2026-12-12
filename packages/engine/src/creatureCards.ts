// The base and Malefic Curses cards that name creatures (wiz-war-pjh.1.19, specs/014-bestial-forces). Each card's own
// behaviour is kept: this wraps it, adding creature targets only while creatures are on the board and handling a
// creature target or the creatures in an area after the card's usual effect. Base matches never have creatures, so
// they run exactly the cards' own code.
import { edgeSquares, onBoard, posKey, samePos, DELTA } from './board.js';
import { creatureById, creatureDrops, creatureEnter, creatureName, creatureReach, creatures, creaturesAt, damageCreature, forceCreatureStep, hitCreature } from './creatures.js';
import { enterSquare } from './engine.js';
import { globeDistance, lightningPath } from './cards/attacks.js';
import { rollDie } from './rng.js';
import { addHook, CREATURE_RULES, SEES } from './hooks.js';
import { card, m } from './msg.js';
import { extendImpl, type CastCtx, type Variant } from './registry.js';
import { canSee, createEffect, effectKey, endEffect } from './rules.js';
import { cardDef, log, player } from './state.js';
import { inRange, targetLabel } from './targeting.js';
import type { Creature, Dir, Frame, GameState, Range, Target } from './types.js';

const DIRS: Dir[] = ['N', 'E', 'S', 'W'];
const cv = (s: GameState, t: Target, params?: Record<string, unknown>): Variant => ({ target: t, label: targetLabel(s, t), ...(params ? { params } : {}) });
const tgt = (c: Creature): Target => ({ kind: 'creature', creatureId: c.id });

/** Creatures in range of a cast; `own`: only the caster's (true) or only others' (false). */
function inReach(ctx: CastCtx, range: Range, own?: boolean): Creature[] {
  return creatures(ctx.s).filter((c) => (own === undefined || (c.controller === ctx.casterId) === own) && inRange(ctx, c.pos, range));
}

interface Ext {
  /** creature variants to add */
  variants?: (ctx: CastCtx) => Variant[];
  /** the card's effect on a creature target */
  creature?: (s: GameState, f: Frame, c: Creature) => void;
  /** after the card's usual effect: the creatures in its area */
  after?: (s: GameState, f: Frame) => void;
}

function extend(key: string, ext: Ext) {
  // the base cards are registered by the core; Malefic Curses' when its code loads, before or after this
  extendImpl(key, (base) => ({
    ...base,
    variants:
      base.variants && ext.variants
        ? (ctx) => {
            const out = base.variants!(ctx);
            return ctx.s.creatures?.length ? [...out, ...ext.variants!(ctx)] : out;
          }
        : base.variants,
    resolve: (s, f) => {
      if (f.target.kind === 'creature') {
        const c = creatureById(s, f.target.creatureId);
        if (c && ext.creature) ext.creature(s, f, c);
        return;
      }
      base.resolve(s, f);
      if (ext.after && s.creatures?.length) ext.after(s, f);
    },
  }));
}

/** Did the attack land on the creature (its own evasion: the Boggart, Gnome Form)? */
const lands = (s: GameState, f: Frame, c: Creature) => {
  hitCreature(s, f, c.id, 0);
  return !(f.mods.evadeCreature ?? {})[c.id];
};

// --- curses and simple targets ------------------------------------------------------------------

extend('acid-bath', {
  variants: (ctx) => inReach(ctx, 'los').map((c) => cv(ctx.s, tgt(c))),
  creature: (s, f, c) => {
    if (!lands(s, f, c)) return;
    createEffect(s, f, { target: tgt(c) });
    log(s, 'curse', m('creature.acid', { creature: creatureName(c) }), f.casterId, { creatureId: c.id });
  },
});

extend('ka-bong', {
  creature: (s, f, c) => {
    const strong = CREATURE_RULES.strong?.(s, f) ? 2 : 1;
    if (hitCreature(s, f, c.id, 4 * strong, { magical: false }) > 0 && creatureById(s, c.id)) c.stun += 1;
  },
});

extend('prismatic-bolt', {
  variants: (ctx) => inReach(ctx, 'los').map((c) => cv(ctx.s, tgt(c))),
  creature: (s, f, c) => {
    const n = 1 + rollDie(s, { roller: f.casterId, purpose: 'prismatic-bolt' });
    hitCreature(s, f, c.id, n);
  },
});

/** The way straight away from a square (knockback, pushes). */
const away = (from: { x: number; y: number }, to: { x: number; y: number }): Dir => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
};

extend('waterbolt', {
  // damage, knockback, or some of each (as for a wizard), the knockback straight away from the caster
  variants: (ctx) =>
    inReach(ctx, 'los').flatMap((c) =>
      Array.from({ length: ctx.energy + 1 }, (_, k) => ({
        target: tgt(c),
        label: m('creature.water', { creature: creatureName(c), n: k, kb: ctx.energy - k }),
        params: { damage: k, dir: away(ctx.origin, c.pos) },
      })),
    ),
  creature: (s, f, c) => {
    if (f.params.damage > 0) hitCreature(s, f, c.id, f.params.damage, { element: 'water' });
    for (let i = 0; i < f.energy - (f.params.damage ?? 0) && creatureById(s, c.id); i++) if (!forceCreatureStep(s, c, f.params.dir ?? away(f.origin, c.pos), { noDoors: true })) break;
  },
});

extend('heave-ho', {
  variants: (ctx) => (player(ctx.s, ctx.casterId).treasure ? inReach(ctx, 'los').map((c) => cv(ctx.s, tgt(c))) : []),
  creature: (s, f, c) => {
    const me = player(s, f.casterId);
    if (!me.treasure) return;
    const t = s.treasures.find((x) => x.id === me.treasure)!;
    me.treasure = null;
    t.carriedBy = null;
    t.pos = { ...c.pos };
    log(s, 'throw', m('attacks.heave', { name: me.name }), me.id, { target: f.target, land: { ...c.pos } });
    hitCreature(s, f, c.id, Math.abs(me.pos.x - c.pos.x) + Math.abs(me.pos.y - c.pos.y), { magical: false });
  },
});

extend('globe-of-pain', {
  variants: (ctx) =>
    creatures(ctx.s)
      .filter((c) => samePos(c.pos, ctx.origin) || globeDistance(ctx.s, ctx.origin, c.pos, ctx.casterId) !== null)
      .map((c) => cv(ctx.s, tgt(c))),
  creature: (s, f, c) => void hitCreature(s, f, c.id, f.energy),
});

extend('spectral-grasp', {
  variants: (ctx) =>
    DIRS.flatMap((d) => creaturesAt(ctx.s, { x: ctx.origin.x + DELTA[d].x, y: ctx.origin.y + DELTA[d].y }))
      .filter((c) => onBoard(ctx.s.board, c.pos))
      .map((c) => cv(ctx.s, tgt(c))),
  creature: (s, f, c) => void hitCreature(s, f, c.id, f.energy),
});

extend('screaming-skull', {
  variants: (ctx) => inReach(ctx, 'sector').map((c) => cv(ctx.s, tgt(c))),
  // 2 damage, then a die of squares straight away from the caster
  creature: (s, f, c) => {
    hitCreature(s, f, c.id, 2);
    const n = rollDie(s, { roller: f.casterId, purpose: 'screaming-skull' });
    for (let i = 0; i < n && creatureById(s, c.id); i++) if (!forceCreatureStep(s, c, away(f.origin, c.pos))) break;
  },
});

extend('terrify', {
  variants: (ctx) => inReach(ctx, 'los').map((c) => cv(ctx.s, tgt(c))),
  creature: (s, f, c) => {
    if (lands(s, f, c)) creatureDrops(s, c);
  },
});

// --- movement ---------------------------------------------------------------------------------

extend('swap', {
  variants: (ctx) =>
    creatures(ctx.s)
      .filter((c) => !creaturesAt(ctx.s, ctx.origin).some((x) => x.id !== c.id))
      .map((c) => cv(ctx.s, tgt(c))),
  creature: (s, f, c) => {
    if (!lands(s, f, c)) return;
    const me = player(s, f.casterId);
    const a = me.pos;
    me.pos = c.pos;
    c.pos = a;
    log(s, 'swap', m('attacks.swap', { name: me.name, with: creatureName(c) }), me.id);
    s.turn.flags.noMove = true;
    enterSquare(s, me, c.pos);
    if (creatureById(s, c.id)) creatureEnter(s, c);
  },
});

extend('mental-force', {
  variants: (ctx) => {
    const out: Variant[] = [];
    for (const c of creatures(ctx.s))
      for (const [k, path] of creatureReach(ctx.s, c, ctx.energy + (ctx.def?.params?.reach ?? 3)))
        if (path.length) out.push({ target: tgt(c), label: m('creature.push', { creature: creatureName(c), pos: k }), params: { path } });
    return out;
  },
  creature: (s, f, c) => {
    if (!lands(s, f, c)) return;
    for (const d of f.params.path as Dir[]) if (!creatureById(s, c.id) || !forceCreatureStep(s, c, d)) break;
  },
});

// --- areas and lines ----------------------------------------------------------------------------

extend('psychic-storm', {
  after: (s, f) => {
    if (f.target.kind !== 'square') return;
    const c = f.target.pos;
    const squares = [c, ...DIRS.map((d) => ({ x: c.x + DELTA[d].x, y: c.y + DELTA[d].y }))];
    for (const q of squares) for (const x of creaturesAt(s, q)) hitCreature(s, f, x.id, f.energy, { unevadable: true });
  },
});

extend('lightning-bolt', {
  after: (s, f) => {
    const path = lightningPath(s, f.origin, f.params.dir, f.energy);
    const stunned = new Set<string>();
    for (const q of path) for (const x of creaturesAt(s, q)) if (hitCreature(s, f, x.id, 3, { element: 'lightning' }) > 0) stunned.add(x.id);
    for (const id of stunned) {
      const x = creatureById(s, id);
      if (x) x.stun += 1;
    }
  },
});

extend('chaos-shards', {
  after: (s, f) => {
    for (const x of creatures(s).filter((c) => canSee(s, f.origin, c.pos))) hitCreature(s, f, x.id, 3, { unevadable: true });
  },
});

extend('prismatic-storm', {
  after: (s, f) => {
    const roll = [...s.log].reverse().find((e) => e.msg?.key === 'chaos.stormRoll');
    const n = (roll?.data?.value as number) ?? 0;
    const sec = s.board.squares[posKey(player(s, f.casterId).pos)]?.sector;
    for (const x of creatures(s).filter((c) => s.board.squares[posKey(c.pos)]?.sector === sec)) hitCreature(s, f, x.id, n, { unevadable: true });
  },
});

extend('destroy-wall', {
  after: (s, f) => {
    if (f.target.kind !== 'edge') return;
    const sides = edgeSquares(f.target.key).filter((q) => onBoard(s.board, q));
    for (const x of creatures(s).filter((c) => sides.some((q) => samePos(q, c.pos)))) damageCreature(s, x, 2, { magical: false, sourceId: f.casterId });
  },
});

extend('gravity', {
  after: (s) => {
    for (const x of creatures(s)) creatureDrops(s, x);
  },
});

// Second Sight: also every creature in your sector
addHook(SEES, 'creatures', (s, casterId, _from, to) => {
  if (!creaturesAt(s, to).length || !s.effects.some((e) => effectKey(e) === 'second-sight' && e.target.kind === 'wizard' && e.target.playerId === casterId)) return false;
  return s.board.squares[posKey(player(s, casterId).pos)]?.sector === s.board.squares[posKey(to)]?.sector;
});

// --- Mutation on creatures (BF-R15) -------------------------------------------------------------

const buff = (key: string) =>
  extend(key, {
    variants: (ctx) => inReach(ctx, 'los', key === 'adrenaline' ? undefined : true).map((c) => cv(ctx.s, tgt(c))),
    creature: (s, f, c) => {
      createEffect(s, f, { target: tgt(c) });
      log(s, 'buff', m('creature.buff', { creature: creatureName(c), card: card(cardDef(s, f.cardId).id) }), f.casterId, { creatureId: c.id });
    },
  });
buff('adrenaline');
buff('strength');

for (const key of ['big-man-form', 'golem-form', 'werewolf-form', 'slime-form', 'gnome-form'])
  extend(key, {
    variants: (ctx) => inReach(ctx, 'los', true).map((c) => cv(ctx.s, tgt(c))),
    creature: (s, f, c) => {
      // one form at a time: a new one replaces the old
      for (const e of [...s.effects]) if (e.target.kind === 'creature' && e.target.creatureId === c.id && e.data?.creatureForm) endEffect(s, e.id, 'replaced');
      const def = cardDef(s, f.cardId);
      createEffect(s, f, { target: tgt(c), tokens: def.duration === 'permanent' ? null : undefined, data: { creatureForm: key } });
      log(s, 'transform', m('creature.transforms', { creature: creatureName(c), card: card(def.id) }), f.casterId, { creatureId: c.id, defId: def.id });
    },
  });

extend('mad-dash', {
  variants: (ctx) =>
    inReach(ctx, 'los', true)
      .filter((c) => !c.turn?.activated)
      .map((c) => cv(ctx.s, tgt(c))),
  creature: (s, f, c) => {
    c.turn = { ...c.turn, dash: true };
    creatureDrops(s, c);
    log(s, 'move', m('creature.dash', { creature: creatureName(c) }), f.casterId, { creatureId: c.id });
  },
});
