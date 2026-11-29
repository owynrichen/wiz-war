// Key battle moments for instant replay (wiz-war-8ew.44.4): which log events are worth a slow-motion re-play,
// and who is on each end of it. Pure (no three.js) so it is unit tested.

import { CARD_DEFS, type GameEvent, type GameView } from '@wizwar/engine';

export interface KeyMoment {
  /** the batch of log events the moment came in (all re-played, so the whole exchange shows) */
  events: GameEvent[];
  /** the board as it was when the moment happened (effects are re-placed from this) */
  view: GameView;
  casterId: string | null;
  /** wizard on the receiving end, if any */
  targetId: string | null;
  /** square the attack went to, when it wasn't a wizard */
  targetPos: { x: number; y: number } | null;
  /** a death or damage: worth an automatic replay */
  big: boolean;
  seq: number;
}

const isAttack = (ev: GameEvent) => {
  const def = ev.data?.defId ? CARD_DEFS[ev.data.defId as string] : undefined;
  return def?.type === 'attack';
};

/** True for the events that make a moment: damage, a death, a counter-spell, a punch, or an attack spell. */
export function isKeyEvent(ev: GameEvent): boolean {
  return ev.type === 'damage' || ev.type === 'death' || ev.type === 'counter' || ev.type === 'punch' || (ev.type === 'cast' && isAttack(ev));
}

/** The key moment in one batch of fresh log events (null when nothing in it is worth a replay). */
export function keyMoment(view: GameView, events: GameEvent[]): KeyMoment | null {
  const keys = events.filter(isKeyEvent);
  if (!keys.length) return null;
  const by = keys.find((e) => e.type === 'cast' || e.type === 'counter' || e.type === 'punch') ?? null;
  const casterId = by?.playerId ?? null;
  const target = by?.data?.target as { kind: string; playerId?: string; pos?: { x: number; y: number } } | undefined;
  const hurt = keys.find((e) => (e.type === 'damage' || e.type === 'death') && e.playerId && e.playerId !== casterId);
  let targetId = target?.kind === 'wizard' ? (target.playerId ?? null) : (hurt?.playerId ?? null);
  // a punch names its victim only in its message
  if (!targetId && by?.type === 'punch') {
    const me = view.players.find((p) => p.id === casterId)?.pos;
    targetId = view.players.find((p) => p.id !== casterId && p.pos && me && Math.abs(p.pos.x - me.x) + Math.abs(p.pos.y - me.y) <= 1)?.id ?? null;
  }
  const targetPos = target?.kind === 'square' && target.pos ? target.pos : null;
  return {
    events,
    view,
    casterId: casterId ?? hurt?.playerId ?? null,
    targetId: targetId === casterId ? null : targetId,
    targetPos,
    big: keys.some((e) => e.type === 'death' || e.type === 'damage'),
    seq: events[events.length - 1].seq,
  };
}
