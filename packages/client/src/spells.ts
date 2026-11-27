import { CARD_DEFS, type Effect, type GameView } from '@wizwar/engine';
import { cardName, cardRulesText, engineText, t } from './i18n';

export function effectName(view: GameView, e: Effect): string {
  return CARD_DEFS[e.defId] ? cardName(e.defId) : t('spell.fallback');
}

/** Short duration label for tags, e.g. "2 turns" or "∞". */
export function durationShort(e: Effect): string {
  if (e.tokens === null) return '∞';
  return t('spell.turns', { n: e.tokens });
}

/** Full sentence explaining when a maintained spell ends. */
export function durationText(view: GameView, e: Effect, me: string | null): string {
  const name = view.players.find((p) => p.id === e.casterId)?.name ?? '?';
  const mine = e.casterId === me;
  if (e.tokens === null) return mine ? t('spell.permanentMine') : t('spell.permanentOther', { name });
  if (e.tokens === 1) return mine ? t('spell.endsNextMine') : t('spell.endsNextOther', { name });
  return mine ? t('spell.endsInMine', { n: e.tokens }) : t('spell.endsInOther', { name, n: e.tokens });
}

/** Who the spell is on, for display. */
export function effectTargetName(view: GameView, e: Effect): string | null {
  if (e.target.kind === 'wizard') {
    const id = e.target.playerId;
    return view.players.find((p) => p.id === id)?.name ?? null;
  }
  if (e.target.kind === 'none') return t('spell.wholeBoard');
  return null;
}

export function effectTooltip(view: GameView, e: Effect, me: string | null): string {
  const card = effectName(view, e);
  const caster = view.players.find((p) => p.id === e.casterId)?.name ?? '?';
  const on = effectTargetName(view, e);
  return [
    on && on !== caster ? t('spell.castByOn', { card, caster, target: on }) : t('spell.castBy', { card, caster }),
    durationText(view, e, me),
    e.maintained ? (e.casterId === me ? t('spell.handMine') : t('spell.handOther', { name: caster })) : '',
    CARD_DEFS[e.defId] ? cardRulesText(e.defId) : '',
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
    .map((l) => ({ seq: l.seq, text: engineText(l) }));
}
