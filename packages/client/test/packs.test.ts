import { describe, expect, it } from 'vitest';
import { CARD_DEFS, cloneCard, scopePack, type CustomPack } from '@wizwar/engine';
import { normalizeCode } from '../src/packs/packApi';
import { installPackCards } from '../src/packs/matchCards';
import { cardName } from '../src/i18n';

describe('card packs on the client', () => {
  it('reads share codes as players type them', () => {
    expect(normalizeCode('ww-7kq3-m9td')).toBe('WW-7KQ3-M9TD');
    expect(normalizeCode(' 7KQ3 M9TD ')).toBe('WW-7KQ3-M9TD');
    expect(normalizeCode('WW-7KQ3-M9TU')).toBeNull(); // no U in the alphabet
    expect(normalizeCode('hello')).toBeNull();
  });

  it("installs a match's scoped pack with its names", () => {
    const c = cloneCard('elemental-fireball', 'u-clientpk01', 'Client Bolt');
    const pack: CustomPack = { schema: 'wizwar-pack@1', interpreter: 1, name: 'P', description: '', look: 'Elemental', cards: [c] };
    const scoped = scopePack(pack, 'match1');
    installPackCards({ pack: scoped, mode: 'addToDeck' });
    const id = scoped.cards[0].id;
    expect(CARD_DEFS[id]?.variantOf).toBe('elemental-fireball');
    expect(cardName(id)).toBe('Client Bolt');
  });
});
