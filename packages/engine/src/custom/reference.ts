// Base cards re-expressed as building blocks (specs/012-card-creator SC-002): the parity tests prove each plays exactly
// like its hand-written code, and the power score's band is calibrated on them.
import type { BlocksBehavior } from './blocks.js';

/** Base card id → the same card as blocks. */
export const REFERENCE_BLOCKS: Record<string, BlocksBehavior> = {
  'elemental-fireball': { kind: 'blocks', cast: { target: { kind: 'wizardOrObject', range: 'los' }, steps: [{ do: 'damage', amount: 5, element: 'fire' }] } },
  'thaumaturgy-powerthrust': { kind: 'blocks', cast: { target: { kind: 'wizardOrObject', range: 'los' }, steps: [{ do: 'damage', amount: { energy: true, add: 2 } }] } },
  'conjuring-ka-bong': {
    kind: 'blocks',
    cast: {
      target: { kind: 'wizardOrObject', range: 'adjacent' },
      steps: [
        { do: 'damage', amount: 4, physical: true },
        { do: 'stun', amount: 1, onlyIfDamaged: true },
      ],
    },
  },
  'mentalism-meditate': { kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'draw', amount: 3, who: 'caster' }] } },
  'elemental-create-wall': { kind: 'blocks', cast: { target: { kind: 'edge', range: 'los', is: 'open' }, steps: [{ do: 'createEdge', edge: 'wall', cracks: 5 }] } },
  'elemental-destroy-wall': { kind: 'blocks', cast: { target: { kind: 'edge', range: 'los', is: 'wallOrDoor' }, steps: [{ do: 'destroyEdge', splash: 2 }] } },
  'conjuring-rosebush': { kind: 'blocks', cast: { target: { kind: 'square', range: 'los' }, steps: [{ do: 'createObject', object: 'rosebush' }] } },
  'conjuring-thornbush': { kind: 'blocks', cast: { target: { kind: 'square', range: 'los' }, steps: [{ do: 'createObject', object: 'thornbush' }] } },
  'elemental-stone-block': { kind: 'blocks', cast: { target: { kind: 'square', range: 'los' }, steps: [{ do: 'createObject', object: 'stone-block' }] } },
  'conjuring-dust-cloud': { kind: 'blocks', cast: { target: { kind: 'square', range: 'los' }, steps: [{ do: 'createObject', object: 'dust-cloud' }] } },
  'thaumaturgy-negate-neutral': { kind: 'blocks', counter: { target: { kind: 'frame', of: 'neutral' }, steps: [{ do: 'cancelFrame' }] } },
  'thaumaturgy-full-shield': { kind: 'blocks', counter: { target: { kind: 'frame', of: 'targetsMe' }, steps: [{ do: 'cancelFrame' }] } },
  'mutation-strength': { kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'status', status: 'strength' }] } },
  'mentalism-shatter': { kind: 'blocks', cast: { target: { kind: 'self' }, steps: [{ do: 'status', status: 'shatter' }] } },
  // format v2 (phase 4.8): carried stones as item modifiers, global spells as global effect blocks. Not here: Brainstone
  // (draws 2 when gained, discards when lost), Flood (its counter use and water side), Adrenaline (targets others),
  // Featherweight and Invisible (counter uses), Homunculus (its life), Globe of Pain (distance), Psychic Storm (square)
  'alchemy-speedstone': { kind: 'blocks', item: { modifiers: [{ stat: 'speed', add: 1 }] } },
  'alchemy-bloodshard': { kind: 'blocks', item: { modifiers: [{ stat: 'damageTaken', add: -1 }] } },
  'alchemy-powerstone': { kind: 'blocks', item: { modifiers: [{ stat: 'spellEnergy', add: 1 }] } },
  'alchemy-spellstone': { kind: 'blocks', item: { modifiers: [{ stat: 'draw', add: 1 }] } },
  'elemental-fog': { kind: 'blocks', cast: { target: { kind: 'board' }, steps: [{ do: 'global', rules: [{ rule: 'losMax', squares: 1 }] }] } },
  'thaumaturgy-gravity': { kind: 'blocks', cast: { target: { kind: 'board' }, steps: [{ do: 'global', rules: [{ rule: 'noPickUp' }], onCast: [{ do: 'dropAll' }] }] } },
};
