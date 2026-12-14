// Rules text generated from building blocks ("Write it for me", specs/012-card-creator decision 9): messages, so every
// reader sees the card's text in their own language.
import { m, type Msg } from '../msg.js';
import type { Ability, BlocksBehavior, Cond, Expr, Step, TargetSpec } from './blocks.js';

const join = (msgs: Msg[]): Msg => msgs.reduce((a, b) => m('custom.text.join', { a, b }));
const signed = (add: number | undefined) => (add ? { has: 'yes', sign: add < 0 ? 'minus' : 'plus', abs: Math.abs(add) } : { has: 'no' });

export function exprText(e: Expr): Msg {
  if (typeof e === 'number') return m('custom.text.expr.n', { n: e });
  if ('energy' in e) return m('custom.text.expr.energy', { mul: String(e.mul ?? 1), ...signed(e.add) });
  if ('roll' in e) return m('custom.text.expr.roll', { dice: e.roll, half: e.half ? 'yes' : 'no', ...signed(e.add) });
  return m('custom.text.expr.count', { count: e.count, trait: e.trait ?? '', ...signed(e.add), capped: e.max !== undefined ? 'yes' : 'no', max: e.max ?? 0 });
}
/** The plural category's number: the amount when fixed, otherwise "many". */
const n = (e: Expr) => (typeof e === 'number' ? e : 2);

function targetText(t: TargetSpec): Msg | null {
  const range = 'range' in t ? m('custom.text.range', { range: t.range }) : undefined;
  switch (t.kind) {
    case 'self':
      return null;
    case 'wizard':
      return m('custom.text.target.wizard', { who: t.self && t.others === false ? 'self' : t.self ? 'any' : 'others', range });
    case 'wizardOrObject':
      return m('custom.text.target.wizardOrObject', { range });
    case 'square':
      return m('custom.text.target.square', { range });
    case 'edge':
      return m('custom.text.target.edge', { is: t.is, range });
    case 'frame':
      return m('custom.text.target.frame', { of: t.of });
    case 'board':
      return m('custom.text.target.board');
    case 'sector':
      return m('custom.text.target.sector');
    case 'seam':
      return m('custom.text.target.seam');
    case 'area':
      return m('custom.text.target.area', { shape: t.shape, you: t.others === false ? 'yes' : 'no' });
  }
}

function condText(c: Cond): Msg {
  const [k, v] = Object.entries(c)[0] as [string, string | number | true];
  return m(`custom.text.cond.${k}`, k === 'targetHasTrait' ? { trait: v as string } : { n: v as number });
}

function stepText(st: Step): Msg {
  switch (st.do) {
    case 'damage':
      return m('custom.text.damage', { amount: exprText(st.amount), physical: st.physical ? 'yes' : 'no', element: st.element ?? 'none' });
    case 'stun':
      return m('custom.text.stun', { amount: exprText(st.amount), n: n(st.amount), only: st.onlyIfDamaged ? 'yes' : 'no' });
    case 'heal':
      return m('custom.text.heal', { amount: exprText(st.amount), who: st.who });
    case 'draw':
      return m('custom.text.draw', { amount: exprText(st.amount), n: n(st.amount), who: st.who });
    case 'teleport':
      return m('custom.text.teleport');
    case 'push':
      return m('custom.text.push', { amount: exprText(st.distance), n: n(st.distance) });
    case 'createEdge':
      return m('custom.text.createEdge', { edge: st.edge, cracks: st.cracks });
    case 'destroyEdge':
      return m('custom.text.destroyEdge', { splash: st.splash });
    case 'createObject':
      return m('custom.text.createObject', { kind: st.object });
    case 'cancelFrame':
      return m('custom.text.cancelFrame');
    case 'status':
      return st.tokens ? m('custom.text.statusFor', { status: m('custom.text.status', { status: st.status }), n: st.tokens }) : m('custom.text.status', { status: st.status });
    case 'global':
      return join([
        ...st.rules.map((g) =>
          g.rule === 'losMax'
            ? m('custom.text.global.losMax', { n: g.squares })
            : g.rule === 'noPickUp'
              ? m('custom.text.global.noPickUp')
              : g.rule === 'blockTrait'
                ? m('custom.text.global.blockTrait', { trait: g.trait })
                : m('custom.text.global.stat', { stat: g.stat, sign: g.add < 0 ? 'minus' : 'plus', n: Math.abs(g.add) }),
        ),
        ...(st.onCast ?? []).map((o) => (o.do === 'dropAll' ? m('custom.text.global.dropAll') : m('custom.text.global.endTrait', { trait: o.trait }))),
      ]);
    case 'dot':
      return m('custom.text.dot', { amount: exprText(st.amount), n: st.tokens });
    case 'discard':
      return m('custom.text.discard', { amount: exprText(st.amount), n: n(st.amount) });
    case 'moveTarget':
      return m('custom.text.moveTarget', { amount: exprText(st.distance), n: n(st.distance) });
    case 'drop':
      return m('custom.text.drop');
    case 'endPhase':
      return m('custom.text.endPhase');
    case 'createHex':
      return m('custom.text.createHex', { hex: m('card', { id: `hexcraft-${st.hex}` }) });
    case 'teleportTarget':
      return m('custom.text.teleportTarget', { amount: exprText(st.distance), n: n(st.distance) });
    case 'drag':
      return m('custom.text.drag', { amount: exprText(st.distance), n: n(st.distance) });
    case 'lifeForMove':
      return m('custom.text.lifeForMove', { amount: exprText(st.amount) });
    case 'rotateSector':
      return m('custom.text.rotateSector', { n: st.turns });
    case 'swapSectors':
      return m('custom.text.swapSectors');
    case 'closeSeam':
      return m('custom.text.closeSeam');
    case 'openSeams':
      return m('custom.text.openSeams');
    case 'summon':
      return m('custom.text.summon', { creature: m('creature.name', { kind: st.creature }) });
    case 'reflect':
      return m('custom.text.reflect');
    case 'healInstead':
      return m('custom.text.healInstead');
    case 'shadowWall':
    case 'waterWave':
    case 'unlockDoor':
    case 'lockDoor':
    case 'tradeLairs':
    case 'ugly':
    case 'createMist':
    case 'throwSelf':
      return m(`custom.text.${st.do}`);
    case 'toughen':
      return m('custom.text.toughen', { n: st.amount, turns: st.tokens });
    case 'rollTable':
      return join([m('custom.text.rollTable'), ...st.rows.map((row, i) => m('custom.text.rollRow', { n: i + 1, then: stepsText(row) }))]);
    case 'if':
      return st.else?.length
        ? m('custom.text.ifElse', { cond: condText(st.cond), then: stepsText(st.then), otherwise: stepsText(st.else) })
        : m('custom.text.if', { cond: condText(st.cond), then: stepsText(st.then) });
  }
}

const stepsText = (steps: Step[]): Msg => join(steps.map(stepText));

function abilityText(a: Ability): Msg[] {
  const t = targetText(a.target);
  return [...(t ? [t] : []), ...a.steps.map(stepText)];
}

/** The card's rules as sentences (messages), in order. */
export function blocksText(b: BlocksBehavior): Msg[] {
  const item = b.item
    ? [
        ...(b.item.modifiers ?? []).map((x) =>
          x.stat === 'lifesteal'
            ? m('custom.text.lifesteal')
            : x.stat === 'punchDamage'
              ? m('custom.text.punchDamage', { n: x.add })
              : m('custom.text.carry', { stat: x.stat, sign: x.add < 0 ? 'minus' : 'plus', n: Math.abs(x.add) }),
        ),
        ...(b.item.uses ?? []).flatMap((a, i) => [m('custom.text.use', { n: i + 1 }), ...abilityText(a)]),
      ]
    : [];
  return [...(b.cast ? abilityText(b.cast) : []), ...(b.counter ? abilityText(b.counter) : []), ...item];
}
