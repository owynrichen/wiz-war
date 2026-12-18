// Edits shared by the Workshop's screen and its editor (specs/020-workshop-redesign).
import { newCustomId, rangeOf, type BlocksBehavior, type CustomCard } from '@wizwar/engine';
import { blankBehavior } from './blankBehavior';
import { label } from '../i18n';

/** The card with its look in play, or without one when nothing is chosen. */
export function withFx(c: CustomCard, fx: CustomCard['fx']): CustomCard {
  const { fx: _old, ...rest } = c;
  return fx ? { ...rest, fx } : rest;
}

/** A card with a new building-block behaviour: its range icon follows the target. */
export function withBehavior(c: CustomCard, b: BlocksBehavior): CustomCard {
  const a = b.cast ?? b.counter ?? b.item?.uses?.[0];
  const range = a ? rangeOf(a.target) : b.item ? 'caster' : c.range;
  // a global effect is a temporary Global spell (the rules ask for both)
  const global = b.cast?.target.kind === 'board';
  const traits = global && !c.traits.includes('Global') ? [...c.traits, 'Global'] : c.traits;
  return { ...c, behavior: b, range, ranges: range ? [range] : [], traits, ...(global ? { duration: 'temporary' as const } : {}) };
}

/** A new card from blank: an attack built from blocks. */
export function blankCard(name: string): CustomCard {
  return withBehavior(
    {
      schema: 'wizwar-card@1',
      id: newCustomId(),
      name,
      look: { school: 'Elemental', illustration: 'Fireball' },
      type: 'attack',
      types: ['attack'],
      range: 'los',
      ranges: ['los'],
      duration: 'instant',
      traits: [],
      energyValue: null,
      copies: 2,
      text: '',
      behavior: blankBehavior('attack'),
    },
    blankBehavior('attack'),
  );
}

/** Rules text as plain words: inline icons by their names. */
export const plain = (text: string) => text.replace(/\{icon:([a-z]+)\}/g, (_, r: string) => label('range', r));
