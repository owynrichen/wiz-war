// What the card did in the Workshop's sandbox (specs/016-workshop-improvements WS-1.1): the difference between the
// match just before the player's cast and now, as lines of localizable text, plus the log events since the cast.
import type { GameEvent, GameState } from '@wizwar/engine';
import type { Snapshot } from './snapshot';

export type { Snapshot };

export interface ResultLine {
  key: string;
  params: Record<string, string | number>;
}

const edgeKinds = (s: GameState) => {
  const out: Record<string, number> = {};
  for (const e of Object.values(s.board.edges)) if (e.kind !== 'open') out[e.kind] = (out[e.kind] ?? 0) + 1;
  return out;
};

/** Each change, by who it happened to: life, stun, hand, statuses and spells, objects, walls and doors. */
export function resultLines(before: GameState, now: GameState, name: (pid: string) => string): ResultLine[] {
  const out: ResultLine[] = [];
  for (const p of now.players) {
    const was = before.players.find((x) => x.id === p.id);
    if (!was) continue;
    const who = name(p.id);
    if (p.life < was.life) out.push({ key: 'workshop.result.damage', params: { who, n: was.life - p.life } });
    if (p.life > was.life) out.push({ key: 'workshop.result.heal', params: { who, n: p.life - was.life } });
    if (p.stun > was.stun) out.push({ key: 'workshop.result.stun', params: { who, n: p.stun - was.stun } });
    if (p.alive === false && was.alive !== false) out.push({ key: 'workshop.result.dies', params: { who } });
    if (p.pos.x !== was.pos.x || p.pos.y !== was.pos.y) out.push({ key: 'workshop.result.moved', params: { who } });
    const dh = p.hand.length - was.hand.length;
    if (dh > 0) out.push({ key: 'workshop.result.cardsGained', params: { who, n: dh } });
    if (p.items.length > was.items.length) out.push({ key: 'workshop.result.itemsGained', params: { who, n: p.items.length - was.items.length } });
    if (p.items.length < was.items.length) out.push({ key: 'workshop.result.itemsLost', params: { who, n: was.items.length - p.items.length } });
  }
  const wasEffects = new Set(before.effects.map((e) => e.id));
  const nowEffects = new Set(now.effects.map((e) => e.id));
  for (const e of now.effects)
    if (!wasEffects.has(e.id))
      out.push({ key: 'workshop.result.effectOn', params: { card: e.defId, ...(e.target.kind === 'wizard' ? { on: name(e.target.playerId) } : { onKind: e.target.kind }), turns: e.tokens ?? 0 } });
  for (const e of before.effects) if (!nowEffects.has(e.id)) out.push({ key: 'workshop.result.effectOff', params: { card: e.defId } });
  const wasObjects = new Set(before.objects.map((o) => o.id));
  const nowObjects = new Set(now.objects.map((o) => o.id));
  for (const o of now.objects) if (!wasObjects.has(o.id)) out.push({ key: 'workshop.result.objectNew', params: { kind: o.kind } });
  for (const o of before.objects) if (!nowObjects.has(o.id)) out.push({ key: 'workshop.result.objectGone', params: { kind: o.kind } });
  const be = edgeKinds(before);
  const ne = edgeKinds(now);
  for (const k of new Set([...Object.keys(be), ...Object.keys(ne)])) {
    const d = (ne[k] ?? 0) - (be[k] ?? 0);
    if (d > 0) out.push({ key: 'workshop.result.edgeNew', params: { kind: k, n: d } });
    if (d < 0) out.push({ key: 'workshop.result.edgeGone', params: { kind: k, n: -d } });
  }
  const cracks = (st: GameState) => Object.values(st.board.edges).reduce((n, e) => n + (e.kind === 'open' ? 0 : e.cracks), 0);
  if (cracks(now) > cracks(before)) out.push({ key: 'workshop.result.cracks', params: { n: cracks(now) - cracks(before) } });
  return out;
}

/** The log since the cast (die rolls are shown as dice, not lines). */
export const eventsSince = (now: GameState, seq: number): GameEvent[] => now.log.filter((e) => e.seq > seq && e.type !== 'die');
