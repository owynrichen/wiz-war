// Mythology (Bestial Forces; specs/014-bestial-forces, card data data/cards/expansions/mythology.json, rulings in
// rulings.md and creatures-design.md). The creature system is creatures.ts; this adds the school's creatures,
// relics and spells.
import mythology from '../../../../data/cards/expansions/mythology.json';
import { DELTA, edgeSquares, isAdjacentSquare, onBoard, posKey, samePos } from '../board.js';
import {
  CREATURES,
  CREATURE_HOOKS,
  ENTERED,
  TREASURE_LEGAL,
  TREASURE_OPS,
  adjacentFoes,
  creatureById,
  creatureName,
  creatures,
  creaturesAt,
  damageCreature,
  firstRound,
  hitCreature,
  killCreature,
  summonImpl,
} from '../creatures.js';
import { readyExpansionSchool } from '../data.js';
import { drawCards, energyValueOf, hitWizard, newFrame, pushFrame, registerChoice, spellEnergy } from '../engine.js';
import { addHook, AFTER_FRAME, BEFORE_HIT, CARRY_BLOCKED, DAMAGE_IMMUNE, DYING, HAND_LIMIT, MAINTAINED_FREE, ROOTED, TURN_START } from '../hooks.js';
import { both, card, m, type Msg } from '../msg.js';
import { register, type CastCtx, type Variant } from '../registry.js';
import { randomInt, ROLL_HOOKS, rollDie, rulesSeq, shuffle } from '../rng.js';
import {
  canSee,
  damageEdge,
  damageObject,
  damageWizard,
  destroyEdge,
  dropItem,
  dropTreasure,
  endEffect,
  createEffect,
  killWizard,
  MOVE_BLOCKING_OBJECTS,
  objectsAt,
  requireHandLimit,
} from '../rules.js';
import { activePlayer, cardDef, log, player } from '../state.js';
import { borderTargets, frameLabel } from '../targeting.js';
import type { Creature, Dir, Frame, GameState, PlayerId, PlayerState, Pos, Target } from '../types.js';
import { creatureVariants, damageTarget, lands, owcTargets, threatens, v, wizardVariants } from './common.js';

const DIRS: Dir[] = ['N', 'E', 'S', 'W'];
const option = (id: string, label: Msg) => ({ id, label: both(label).text, msg: label });
const prompt = (msg: Msg) => ({ prompt: both(msg).text, promptMsg: msg });
const isRelic = (s: GameState, cardId: string) => cardDef(s, cardId).traits.includes('Relic');
const relicCount = (s: GameState, p: PlayerState) => p.items.filter((c) => isRelic(s, c)).length;
const carries = (s: GameState, p: PlayerState, key: string) => p.items.some((c) => cardDef(s, c).name === key);

// ---------------------------------------------------------------------------------------------- creatures

/** Grendel: 1 + a die physical to an adjacent wizard or creature, or as many cracks to an adjacent object or wall. */
CREATURES.grendel = {
  speed: 3,
  life: 6,
  attacks: [
    {
      label: m('creature.attack.claw'),
      targets: adjacentFoes,
      resolve: (s, f) => {
        const n = 1 + rollDie(s, { roller: f.casterId, purpose: 'grendel' });
        log(s, 'roll', m('myth.grendelRoll', { n }), f.casterId, { value: n - 1 });
        damageTarget(s, f, f.target, n, { magical: false });
      },
    },
    {
      label: m('creature.attack.smash'),
      targets: (s, c) => [
        ...s.objects
          .filter((o) => isAdjacentSquare(s.board, c.pos, o.pos) || samePos(o.pos, c.pos))
          .filter((o) => o.kind !== 'item' && o.kind !== 'trap')
          .map((o) => ({ kind: 'object', objectId: o.id }) as Target),
        ...Object.values(s.board.edges)
          .filter((e) => (e.kind === 'wall' || e.kind === 'door') && !e.outer && e.maxCracks !== null && edgeSquares(e.key).some((q) => samePos(q, c.pos)))
          .map((e) => ({ kind: 'edge', key: e.key }) as Target),
      ],
      resolve: (s, f) => {
        const n = 1 + rollDie(s, { roller: f.casterId, purpose: 'grendel' });
        log(s, 'roll', m('myth.grendelRoll', { n }), f.casterId, { value: n - 1 });
        if (f.target.kind === 'edge') damageEdge(s, f.target.key, n, f.casterId, true);
        if (f.target.kind === 'object') damageObject(s, f.target.objectId, n, undefined, f.casterId, true);
      },
    },
  ],
};

/** Genie: +2 hand size; its attack draws a card and lets the wizard cast one spell from its square. */
CREATURES.genie = {
  speed: 3,
  life: 4,
  casts: false,
  attacks: [
    {
      label: m('creature.attack.wish'),
      isAttack: false,
      targets: () => [{ kind: 'none' }],
      resolve: (s, f, c) => {
        const p = player(s, c.controller);
        drawCards(s, p, 1);
        requireHandLimit(s, p);
        if (s.turn.activation?.creatureId === c.id) s.turn.activation.free = true;
      },
    },
  ],
};
addHook(HAND_LIMIT, 'Mythology', (s, p) => 2 * creatures(s).filter((c) => c.kind === 'genie' && c.controller === p.id).length);

/** Boggart: can't attack, carries one treasure, evades attack spells on 1-2. */
CREATURES.boggart = { speed: 4, life: 2, attacks: [] };
TREASURE_LEGAL.boggart = (s, c) => {
  if (c.carrying) return ['drop'];
  return s.treasures.some((t) => !t.carriedBy && t.pos && samePos(t.pos, c.pos)) ? ['pickUp'] : [];
};
TREASURE_OPS.boggart = (s, c, op) => {
  if (op === 'drop') {
    const t = s.treasures.find((x) => x.id === c.carrying);
    if (!t) return;
    t.carriedBy = null;
    t.pos = { ...c.pos };
    delete c.carrying;
    log(s, 'creatureTreasure', m('myth.boggartDrops'), c.controller, { creatureId: c.id, op });
    return;
  }
  const t = s.treasures.find((x) => !x.carriedBy && x.pos && samePos(x.pos, c.pos));
  if (!t || c.carrying) return;
  // carried in its base: off the board until dropped (it falls where the boggart dies)
  t.carriedBy = c.id;
  t.pos = null;
  c.carrying = t.id;
  log(s, 'creatureTreasure', m('myth.boggartTakes'), c.controller, { creatureId: c.id, op });
  // picking up ends its activation
  delete s.turn.activation;
};
addHook(CREATURE_HOOKS.evade, 'Mythology', (s, f, c) => {
  if (c.kind !== 'boggart' || !f.isSpell) return false;
  const r = rollDie(s, { roller: c.controller, purpose: 'boggart-evade' });
  log(s, 'roll', m('myth.boggartRoll', { n: r }), c.controller, { value: r });
  return r <= 2;
});

/** Squares in the Minotaur's sight it can reach by the most direct path (a shortest path as long as the distance). */
function directSquares(s: GameState, from: Pos, passable: (p: Pos) => boolean): Map<string, number> {
  const dist = new Map<string, number>([[posKey(from), 0]]);
  const queue: Pos[] = [from];
  while (queue.length) {
    const q = queue.shift()!;
    const d = dist.get(posKey(q))!;
    if (d >= 12) continue;
    for (const dir of DIRS) {
      const to = { x: q.x + DELTA[dir].x, y: q.y + DELTA[dir].y };
      if (!onBoard(s.board, to) || dist.has(posKey(to)) || !isAdjacentSquare(s.board, q, to) || !canSee(s, q, to) || !passable(to)) continue;
      dist.set(posKey(to), d + 1);
      queue.push(to);
    }
  }
  return dist;
}
const minoPassable = (s: GameState, c: Creature) => (p: Pos) => !objectsAt(s, p).some((o) => MOVE_BLOCKING_OBJECTS.has(o.kind)) && !creaturesAt(s, p).some((x) => x.id !== c.id);

/** The Minotaur: moves anywhere in its sight; attacks a wizard entering its sight, once per wizard's turn. */
CREATURES.minotaur = {
  speed: null,
  life: 4,
  casts: false,
  attacks: [],
  moveTargets: (s, c) => {
    const dist = directSquares(s, c.pos, minoPassable(s, c));
    const out: Pos[] = [];
    for (const [k, d] of dist) {
      const [x, y] = k.split(',').map(Number);
      const q = { x, y };
      if (d > 0 && d === Math.abs(x - c.pos.x) + Math.abs(y - c.pos.y) && canSee(s, c.pos, q)) out.push(q);
    }
    return out;
  },
};

/** The charge: into the wizard's square by the most direct path, then a die: 1 misses, else 4 physical. */
const CHARGE = {
  label: m('creature.attack.charge'),
  targets: () => [] as Target[],
  resolve: (s: GameState, f: Frame, c: Creature) => {
    if (f.target.kind !== 'wizard') return;
    const w = player(s, f.target.playerId);
    if (!w.alive) return;
    const dist = directSquares(s, c.pos, minoPassable(s, c));
    if (!dist.has(posKey(w.pos))) return;
    c.pos = { ...w.pos };
    log(s, 'creatureMove', m('creature.moves', { creature: creatureName(c) }), c.controller, { creatureId: c.id, to: { ...c.pos } });
    const r = rollDie(s, { roller: c.controller, purpose: 'minotaur' });
    log(s, 'roll', m('myth.minotaurRoll', { n: r }), c.controller, { value: r });
    if (r > 1) hitWizard(s, f, w.id, 4, { magical: false });
  },
};
// its only attack is the charge, never in its activation (no targets then)
CREATURES.minotaur.attacks = [CHARGE];

addHook(ENTERED, 'Mythology', (s, p) => {
  for (const c of creatures(s)) {
    if (c.kind !== 'minotaur' || c.controller === p.id || firstRound(s) || c.reactedTurn === s.turn.number) continue;
    if (s.turn.activation?.creatureId === c.id || !canSee(s, c.pos, p.pos)) continue;
    const ctl = player(s, c.controller);
    const rule = s.options?.minotaurCharge ?? 'ask';
    if (rule === 'never') continue;
    if (rule === 'always' && ctl.alive) {
      charge(s, c, p.id);
      continue;
    }
    if (!ctl.alive || s.pending.some((d) => d.kind === 'choice' && d.handler === 'minotaur-charge' && d.data.creatureId === c.id)) continue;
    const msg = m('myth.minotaurAsk', { name: p.name });
    s.pending.push({
      kind: 'choice',
      playerId: ctl.id,
      ...prompt(msg),
      options: [option('charge', m('myth.minotaurCharge', { name: p.name })), option('hold', m('myth.minotaurHold'))],
      handler: 'minotaur-charge',
      data: { creatureId: c.id, target: p.id },
    });
  }
});
registerChoice('minotaur-charge', (s, d, [id]) => {
  const c = creatureById(s, d.data.creatureId);
  if (id !== 'charge' || !c) return;
  charge(s, c, d.data.target);
});

function charge(s: GameState, c: Creature, target: PlayerId) {
  c.reactedTurn = s.turn.number;
  const f = newFrame(s, {
    kind: 'creature',
    casterId: c.controller,
    target: { kind: 'wizard', playerId: target },
    origin: { ...c.pos },
    params: { creatureId: c.id, attack: 0 },
    isAttack: true,
  });
  log(s, 'creatureAttack', m('creature.attacks', { creature: creatureName(c), attack: CHARGE.label }), c.controller, { creatureId: c.id, target: f.target });
  pushFrame(s, f);
}

for (const [key, kind] of [
  ['summon-boggart', 'boggart'],
  ['summon-genie', 'genie'],
  ['summon-grendel', 'grendel'],
  ['summon-minotaur', 'minotaur'],
] as const)
  register(key, summonImpl(kind));

// ---------------------------------------------------------------------------------------------- Planar Call

const isCreatureCard = (s: GameState, id: string) => cardDef(s, id).traits.includes('Creature');

register('planar-call', {
  variants: (ctx) => [v(ctx.s, { kind: 'none' }, m('myth.planarSearch'), { mode: 'search' }), ...creatureVariants(ctx, 'los').map((x) => ({ ...x, params: { mode: 'damage' } }))],
  isAttack: () => false,
  resolve: (s, f) => {
    const p = player(s, f.casterId);
    if (f.params.mode === 'damage') {
      if (f.target.kind !== 'creature') return;
      const c = creatureById(s, f.target.creatureId);
      const n = rollDie(s, { roller: p.id, purpose: 'planar-call' }) + rollDie(s, { roller: p.id, purpose: 'planar-call' });
      log(s, 'roll', m('myth.planarRoll', { n }), p.id, { value: n });
      if (c) damageCreature(s, c, n, { magical: true, sourceId: p.id });
      return;
    }
    const g = p.group ?? 0;
    const deck = s.groupDecks ? s.groupDecks[g] : s.deck;
    // the bottom of the deck is its start (cards are drawn from the end)
    const i = deck.findIndex((c) => isCreatureCard(s, c));
    log(s, 'reveal', m('myth.planarReveal', { name: p.name, n: i < 0 ? deck.length : i + 1 }), p.id);
    if (i < 0) {
      // nothing found: the card goes back to his hand
      f.mods.absorbedBy = p.id;
    } else {
      const [found] = deck.splice(i, 1);
      p.hand.push(found);
      log(s, 'draw', m('myth.planarFinds', { name: p.name, card: card(cardDef(s, found).id) }), p.id);
      requireHandLimit(s, p);
    }
    const mixed = shuffle(s, deck);
    deck.splice(0, deck.length, ...mixed);
  },
});

// ---------------------------------------------------------------------------------------------- relics

// one relic or one treasure (BF-R17)
addHook(CARRY_BLOCKED, 'Mythology', (s, p) => !!p.treasure || relicCount(s, p) > 0);
/** extras from steals and such are dropped at once: relics go, the treasure stays */
addHook(AFTER_FRAME, 'Mythology', (s) => {
  for (const p of s.players) {
    if (!p.alive) continue;
    while (relicCount(s, p) + (p.treasure ? 1 : 0) > 1) {
      const r = p.items.find((c) => isRelic(s, c))!;
      log(s, 'drop', m('myth.relicDropped', { name: p.name, card: card(cardDef(s, r).id) }), p.id);
      dropItem(s, p, r);
    }
  }
});

addHook(DAMAGE_IMMUNE, 'Mythology', (s, p, info) => (info.magical && carries(s, p, 'Eye of Horus')) || (info.element === 'lightning' && carries(s, p, "Thor's Hammer")));
register('eye-of-horus', { resolve: () => {} });

register('hermes-sandals', {
  resolve: () => {},
  itemUses: (ctx) => {
    const s = ctx.s;
    if (s.turn.flags.sandals || activePlayer(s).id !== ctx.casterId || s.turn.phase !== 'moveCast') return [];
    return [v(s, { kind: 'self' }, m('myth.sandals'))];
  },
  resolveUse: (s, f) => {
    const r = rollDie(s, { roller: f.casterId, purpose: 'hermes-sandals' });
    s.turn.flags.sandals = true;
    s.turn.movement += 1 + r;
    s.turn.baseSpeed += 1 + r;
    log(s, 'boost', m('myth.sandalsRoll', { name: player(s, f.casterId).name, n: 1 + r }), f.casterId, { value: r });
  },
});

register('ilmarinen-s-astrolabe', { resolve: () => {} });
addHook(MAINTAINED_FREE, 'Mythology', (s, p) => carries(s, p, "Ilmarinen's Astrolabe"));
// the reroll: the carrier, on his own turn, rolls a 1 again once (creatures-design.md, R-M1: a reroll without a prompt)
addHook(ROLL_HOOKS, 'Mythology', (s, r) => {
  const st = s as GameState;
  if (r !== 1 || !st.players || !st.turn) return r;
  const p = st.players[st.turn.active];
  if (!p?.alive || !carries(st, p, "Ilmarinen's Astrolabe") || st.turn.flags.astrolabe === rulesSeq(st)) return r;
  st.turn.flags.astrolabe = rulesSeq(st);
  return randomInt(st, 4) + 1;
});

register('thor-s-hammer', {
  resolve: () => {},
  itemUses: (ctx) =>
    [...owcTargets(ctx, 'los'), ...borderTargets(ctx, 'los', (k) => (ctx.s.board.edges[k]?.cracks ?? 0) > 0 && !ctx.s.board.edges[k]?.outer).map((t) => v(ctx.s, t))].map((x) => ({
      ...x,
      label: m('myth.hammer', { target: x.label }),
    })),
  useIsAttack: () => true,
  resolveUse: (s, f) => {
    if (f.target.kind === 'edge') {
      const e = s.board.edges[f.target.key];
      if (e && e.cracks > 0) {
        log(s, 'destroy', m('myth.hammerBreaks'), f.casterId);
        destroyEdge(s, f.target.key);
        return;
      }
    }
    damageTarget(s, f, f.target, 3, { magical: false });
  },
});

// ---------------------------------------------------------------------------------------------- spells

const wizOrCreature = (ctx: CastCtx, range: 'los' | 'anywhere') => [...wizardVariants(ctx, range, { attack: true }), ...creatureVariants(ctx, range)];

register('embrace-of-jorogumo', {
  variants: (ctx) => wizOrCreature(ctx, 'los').filter((x) => x.target.kind !== 'creature' || !creaturesAt(ctx.s, ctx.origin).length),
  resolve: (s, f) => {
    const here = player(s, f.casterId).pos;
    if (f.target.kind === 'wizard') {
      const t = player(s, f.target.playerId);
      if (!lands(s, f, t.id)) return;
      t.pos = { ...here };
      log(s, 'pull', m('myth.jorogumo', { name: t.name }), t.id);
      hitWizard(s, f, t.id, 1, { unevadable: true });
      if (t.alive) t.stun += 1;
    } else if (f.target.kind === 'creature') {
      const c = creatureById(s, f.target.creatureId);
      if (!c || creaturesAt(s, here).some((x) => x.id !== c.id)) return;
      c.pos = { ...here };
      hitCreature(s, f, c.id, 1, { unevadable: true });
      if (creatureById(s, c.id)) c.stun += 1;
    }
  },
});

/** Rooted until the end of the target's (or the creature's controller's) next turn. */
function root(s: GameState, f: Frame, target: Target, ownerId: PlayerId) {
  createEffect(s, f, { target, tokens: null, maintained: false, data: { rooted: true, owner: ownerId, until: (s.turnsTaken[ownerId] ?? 0) + 1 } });
}
register('medusa-s-gaze', {
  variants: (ctx) => wizOrCreature(ctx, 'los'),
  resolve: (s, f) => {
    if (f.target.kind === 'wizard') {
      const t = player(s, f.target.playerId);
      hitWizard(s, f, t.id, 1);
      if (t.alive && !(f.mods.evade ?? {})[t.id]) root(s, f, f.target, t.id);
    } else if (f.target.kind === 'creature') {
      const c = creatureById(s, f.target.creatureId);
      if (!c) return;
      hitCreature(s, f, c.id, 1);
      if (creatureById(s, c.id) && !(f.mods.evadeCreature ?? {})[c.id]) root(s, f, f.target, c.controller);
    }
  },
});
addHook(ROOTED, 'Mythology', (s, p) => s.effects.some((e) => e.data?.rooted && e.target.kind === 'wizard' && e.target.playerId === p.id));
// the gaze wears off after the owner's next turn: checked as each turn starts
addHook(TURN_START, 'Mythology', (s) => {
  for (const e of [...s.effects]) if (e.data?.rooted && (s.turnsTaken[e.data.owner] ?? 0) > e.data.until) endEffect(s, e.id, 'expired');
});

register('mercy-of-quetzalcoatl', {
  counterVariants: (ctx, f) =>
    !f.canceled && f.casterId !== ctx.casterId && threatens(ctx.s, f, ctx.casterId) ? [{ target: { kind: 'spell', frameId: f.id }, label: m('myth.mercy', { frame: frameLabel(ctx.s, f) }) }] : [],
  resolve: (s, f) => {
    const t = f.target.kind === 'spell' ? s.stack.find((x) => x.id === (f.target as { frameId: string }).frameId) : undefined;
    if (t) t.mods.mercy = [...(t.mods.mercy ?? []), f.casterId];
  },
});
addHook(BEFORE_HIT, 'Mythology', (s, f, pid, amount) => {
  if (!f.mods.mercy?.includes(pid)) return amount;
  f.mods.mercyAmount = { ...(f.mods.mercyAmount ?? {}), [pid]: ((f.mods.mercyAmount ?? {})[pid] ?? 0) + amount };
  return 0;
});
addHook(AFTER_FRAME, 'Mythology', (s, f) => {
  for (const [pid, n] of Object.entries((f.mods.mercyAmount ?? {}) as Record<string, number>)) {
    const p = player(s, pid);
    const heal = Math.floor(n / 2);
    if (!p.alive || !heal) continue;
    p.life = Math.min(p.life + heal, 20);
    log(s, 'heal', m('myth.mercyHeals', { name: p.name, n: heal }), pid, { amount: heal });
  }
});

// --- Phoenix Flames: at 0 life the holder may save a wizard (back home) or take a dying creature ---------------

/** Holders of Phoenix Flames who could cast it on `pos` (themselves, or a target in sight). */
function phoenixHolders(s: GameState, pos: Pos, selfId: PlayerId | null): { p: PlayerState; card: string }[] {
  const out: { p: PlayerState; card: string }[] = [];
  for (const p of s.players) {
    if (!p.alive && p.id !== selfId) continue;
    const c = p.hand.find((x) => cardDef(s, x).name === 'Phoenix Flames');
    if (c && (p.id === selfId || canSee(s, p.pos, pos))) out.push({ p, card: c });
  }
  return out;
}
function phoenixOptions(s: GameState, p: PlayerState, cardId: string) {
  const opts = [option('pass', m('myth.phoenixPass'))];
  const seen = new Set<number>();
  opts.push(option(`cast:`, m('myth.phoenixCast', { n: 1 })));
  for (const c of p.hand) {
    if (c === cardId) continue;
    const e = energyValueOf(s, p, c);
    if (e === null || seen.has(e)) continue;
    seen.add(e);
    opts.push(option(`cast:${c}`, m('myth.phoenixCast', { n: e })));
  }
  return opts;
}
addHook(DYING, 'Mythology', (s, p, killerId) => {
  if (p.life > 0) return false;
  if (s.pending.some((d) => d.kind === 'choice' && d.handler === 'phoenix' && d.data.wizard === p.id)) return true;
  const holders = phoenixHolders(s, p.pos, p.id);
  if (!holders.length) return false;
  const h = holders[0];
  s.pending.unshift({
    kind: 'choice',
    playerId: h.p.id,
    ...prompt(m('myth.phoenixAsk', { name: p.name })),
    options: phoenixOptions(s, h.p, h.card),
    handler: 'phoenix',
    data: { wizard: p.id, killerId, card: h.card, holder: h.p.id },
  });
  return true;
});
addHook(CREATURE_HOOKS.dying, 'Mythology', (s, c, killerId) => {
  if (s.pending.some((d) => d.kind === 'choice' && d.handler === 'phoenix' && d.data.creature === c.id)) return true;
  const holders = phoenixHolders(s, c.pos, null).filter((h) => h.p.alive);
  if (!holders.length) return false;
  const h = holders[0];
  s.pending.unshift({
    kind: 'choice',
    playerId: h.p.id,
    ...prompt(m('myth.phoenixAskCreature', { creature: creatureName(c) })),
    options: phoenixOptions(s, h.p, h.card),
    handler: 'phoenix',
    data: { creature: c.id, killerId, card: h.card, holder: h.p.id },
  });
  return true;
});
registerChoice('phoenix', (s, d, [id]) => {
  const holder = player(s, d.data.holder);
  const w = d.data.wizard ? player(s, d.data.wizard) : null;
  const c = d.data.creature ? creatureById(s, d.data.creature) : undefined;
  const cast = id.startsWith('cast:') && holder.hand.includes(d.data.card) && (holder.alive || holder.id === w?.id);
  if (!cast) {
    if (w) {
      // dying for real now: the DYING hook sees no holder asked again
      d.data.done = true;
      w.life = Math.min(w.life, 0);
      const hold = DYING.splice(0);
      try {
        killWizard(s, w.id, d.data.killerId);
      } finally {
        DYING.push(...hold);
      }
    } else if (c) killCreature(s, c, d.data.killerId);
    return;
  }
  const energyId = id.slice(5);
  const energy = spellEnergy(s, holder, energyId ? [energyId] : []);
  holder.hand = holder.hand.filter((x) => x !== d.data.card && x !== energyId);
  s.discard.push(d.data.card, ...(energyId ? [energyId] : []));
  log(s, 'cast', m('log.casts', { name: holder.name, card: card(cardDef(s, d.data.card).id), energy: '', target: '' }), holder.id, { cardId: d.data.card, defId: cardDef(s, d.data.card).id });
  if (w) {
    if (w.treasure) dropTreasure(s, w);
    w.pos = { ...s.board.homes[w.id] };
    w.life = energy;
    log(s, 'heal', m('myth.phoenixRises', { name: w.name, n: energy }), w.id);
  } else if (c) {
    const here = holder.pos;
    const free = creaturesAt(s, here).filter((x) => x.id !== c.id).length === 0;
    if (free) c.pos = { ...here };
    c.life = energy;
    c.controller = holder.id;
    const e = s.effects.find((x) => x.id === c.effectId);
    if (e) e.casterId = holder.id;
    log(s, 'creatureTreasure', m('myth.phoenixTakes', { name: holder.name, creature: creatureName(c) }), holder.id, { creatureId: c.id });
    requireHandLimit(s, holder);
  }
});

// --- Siren Song ---------------------------------------------------------------------------------

register('siren-song', {
  uncancelable: true,
  variants: (ctx) => wizardVariants(ctx, 'los', { attack: true }),
  resolve: (s, f) => {
    if (f.target.kind !== 'wizard') return;
    const t = player(s, f.target.playerId);
    if (!t.alive) return;
    const max = Math.min(4, t.hand.length);
    if (!max) return void damageWizard(s, t.id, 4, { magical: true, sourceId: f.casterId, isAttack: true, exact: true });
    s.pending.push({
      kind: 'choice',
      playerId: t.id,
      ...prompt(m('myth.sirenAsk', { name: player(s, f.casterId).name })),
      options: Array.from({ length: max + 1 }, (_, n) => option(String(n), m('myth.sirenGive', { n, dmg: 4 - n }))),
      handler: 'siren-song',
      data: { caster: f.casterId, target: t.id },
    });
  },
});
registerChoice('siren-song', (s, d, [id]) => {
  const t = player(s, d.data.target);
  const c = player(s, d.data.caster);
  const n = Math.min(Number(id) || 0, t.hand.length, 4);
  const given = shuffle(s, t.hand).slice(0, n);
  t.hand = t.hand.filter((x) => !given.includes(x));
  if (c.alive) {
    c.hand.push(...given);
    requireHandLimit(s, c);
  } else s.discard.push(...given);
  if (n) log(s, 'steal', m('myth.sirenGiven', { name: t.name, other: c.name, n }), t.id);
  if (4 - n > 0) damageWizard(s, t.id, 4 - n, { magical: true, sourceId: c.id, isAttack: true, exact: true });
});

// --- Wrath of Quetzalcoatl: an exact copy of the instant attack goes back at its caster ----------------

register('wrath-of-quetzalcoatl', {
  counterVariants: (ctx, f) =>
    !f.canceled &&
    f.isSpell &&
    f.isAttack &&
    f.casterId !== ctx.casterId &&
    f.cardId &&
    cardDef(ctx.s, f.cardId).duration === 'instant' &&
    f.target.kind === 'wizard' &&
    f.target.playerId === ctx.casterId
      ? [{ target: { kind: 'spell', frameId: f.id }, label: m('myth.wrath', { frame: frameLabel(ctx.s, f) }) }]
      : [],
  resolve: (s, f) => {
    const t = f.target.kind === 'spell' ? s.stack.find((x) => x.id === (f.target as { frameId: string }).frameId) : undefined;
    if (!t || !player(s, t.casterId).alive) return;
    const copy = newFrame(s, {
      kind: 'card',
      cardId: t.cardId,
      defId: t.defId,
      casterId: f.casterId,
      target: { kind: 'wizard', playerId: t.casterId },
      params: { ...t.params },
      energy: t.energy,
      origin: { ...player(s, f.casterId).pos },
      isSpell: true,
      isAttack: true,
    });
    // the copy is no card of its own: nothing to discard when it resolves
    copy.kept = true;
    copy.mods.reflected = true;
    log(s, 'reflect', m('myth.wrathCopy', { name: player(s, t.casterId).name }), f.casterId);
    pushFrame(s, copy);
  },
});

// --- Zeus' Fury: up to energy targets, 1 lightning each, +1 if carrying a relic or treasure ---------------

register('zeus-fury', {
  variants: (ctx) => (wizOrCreature(ctx, 'anywhere').length ? [v(ctx.s, { kind: 'none' }, m('myth.zeusPick', { n: ctx.energy }))] : []),
  area: true,
  onCast: (s, f) => {
    const ctx = { s, casterId: f.casterId, cardId: f.cardId, energy: f.energy, origin: f.origin, aroundCorner: false, boosted: true, def: cardDef(s, f.cardId) } as CastCtx;
    const targets = wizOrCreature(ctx, 'anywhere');
    s.pending.push({
      kind: 'choice',
      playerId: f.casterId,
      ...prompt(m('myth.zeusPick', { n: f.energy })),
      options: targets.map((t, i) => option(String(i), m('myth.zeusTarget', { target: t.label }))),
      pick: Math.min(f.energy, targets.length),
      min: 1,
      handler: 'zeus-fury',
      data: { frameId: f.id, targets: targets.map((t) => t.target) },
    });
  },
  resolve: (s, f) => {
    for (const t of (f.mods.zeus ?? []) as Target[]) {
      if (t.kind === 'wizard') {
        const w = player(s, t.playerId);
        const n = 1 + (w.treasure || relicCount(s, w) ? 1 : 0);
        hitWizard(s, f, w.id, n, { element: 'lightning', exact: true });
      } else if (t.kind === 'creature') hitCreature(s, f, t.creatureId, 1 + (creatureById(s, t.creatureId)?.carrying ? 1 : 0), { element: 'lightning' });
    }
  },
});
registerChoice('zeus-fury', (s, d, ids) => {
  const f = s.stack.find((x) => x.id === d.data.frameId);
  if (!f) return;
  const targets = d.data.targets as Target[];
  f.mods.zeus = ids.map((i) => targets[Number(i)]);
  f.mods.targets = f.mods.zeus.filter((t: Target) => t.kind === 'wizard').map((t: { playerId: string }) => t.playerId);
});

readyExpansionSchool('Mythology', mythology);
