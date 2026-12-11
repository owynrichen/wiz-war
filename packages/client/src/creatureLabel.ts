// A creature's name for screen readers and tooltips (Bestial Forces): "Grendel, Ana's creature, 7 life, square 4,2".
import { m, type Creature, type GameView } from '@wizwar/engine';
import { msgText } from './i18n';

export function creatureLabel(view: GameView, c: Creature): string {
  const owner = view.players.find((p) => p.id === c.controller)?.name ?? '';
  return msgText(m('creature.label', { creature: m('creature.name', { kind: c.kind }), name: owner, life: c.life, stunned: c.stun > 0 ? 'yes' : 'no', pos: `${c.pos.x},${c.pos.y}` }));
}
