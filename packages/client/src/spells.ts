import { CARD_DEFS, type Effect, type GameView } from '@wizwar/engine';

export function effectName(view: GameView, e: Effect): string {
  return CARD_DEFS[e.defId]?.name ?? 'Spell';
}

/** Short duration label for tags, e.g. "2 turns" or "∞". */
export function durationShort(e: Effect): string {
  if (e.tokens === null) return '∞';
  return `${e.tokens} turn${e.tokens === 1 ? '' : 's'}`;
}

/** Full sentence explaining when a maintained spell ends. */
export function durationText(view: GameView, e: Effect, me: string | null): string {
  const caster = view.players.find((p) => p.id === e.casterId);
  const whose = e.casterId === me ? 'your' : `${caster?.name ?? '?'}'s`;
  if (e.tokens === null)
    return `Permanent: stays in play until ${e.casterId === me ? 'you end it' : `${caster?.name} ends it`}, it is dispelled, or the caster dies.`;
  if (e.tokens === 1) return `Ends at the start of ${whose} next turn.`;
  return `Ends at the start of ${whose} turn in ${e.tokens} turns (one token is removed each time ${whose} turn begins).`;
}

/** Who the spell is on, for display. */
export function effectTargetName(view: GameView, e: Effect): string | null {
  if (e.target.kind === 'wizard') {
    const id = e.target.playerId;
    return view.players.find((p) => p.id === id)?.name ?? null;
  }
  if (e.target.kind === 'none') return 'the whole board';
  return null;
}

export function effectTooltip(view: GameView, e: Effect, me: string | null): string {
  const def = CARD_DEFS[e.defId];
  const caster = view.players.find((p) => p.id === e.casterId)?.name ?? '?';
  const on = effectTargetName(view, e);
  return [
    `${def?.name ?? 'Spell'}: cast by ${caster}${on && on !== caster ? ` on ${on}` : ''}.`,
    durationText(view, e, me),
    e.maintained ? `Counts toward ${e.casterId === me ? 'your' : `${caster}'s`} hand size while it lasts.` : '',
    def?.text ?? '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Spells you cast that end when your next turn starts. */
export function expiringSoon(view: GameView, me: string): Effect[] {
  return view.effects.filter((e) => e.casterId === me && e.tokens === 1);
}

export interface EndedSpell {
  seq: number;
  text: string;
}

/** Recent 'end' log events involving `me` (as caster or target), since the start of my previous turn. */
export function recentlyEnded(view: GameView, me: string, maxTurnsBack = view.players.length): EndedSpell[] {
  const since = view.turn.number - maxTurnsBack;
  return view.log
    .filter((l) => l.type === 'end' && l.turn >= since && (l.playerId === me || l.data?.targetId === me))
    .slice(-4)
    .map((l) => ({ seq: l.seq, text: l.text }));
}
