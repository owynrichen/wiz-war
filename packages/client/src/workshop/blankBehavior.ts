// Starting behaviours for cards built from blocks (the editor itself, BlockEditor.tsx, loads lazily).
import type { BlocksBehavior } from '@wizwar/engine';

/** A blank building-block behaviour for a card type. */
export function blankBehavior(type: 'attack' | 'neutral' | 'counter' | 'item'): BlocksBehavior {
  if (type === 'item') return { kind: 'blocks', item: { modifiers: [{ stat: 'speed', add: 1 }] } };
  return type === 'counter'
    ? { kind: 'blocks', counter: { target: { kind: 'frame', of: 'any' }, steps: [{ do: 'cancelFrame' }] } }
    : type === 'attack'
      ? { kind: 'blocks', cast: { target: { kind: 'wizard', range: 'los' }, steps: [{ do: 'damage', amount: 3 }] } }
      : { kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'draw', amount: 2, who: 'caster' }] } };
}
