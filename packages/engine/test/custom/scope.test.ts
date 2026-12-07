import { describe, expect, it } from 'vitest';
import { CARD_DEFS, cloneCard, IMPLS, installCustomCards, releaseCustomCards, scopePack, textIssue, type CustomPack } from '../../src/index.js';

const pack = (): CustomPack => ({
  schema: 'wizwar-pack@1',
  interpreter: 1,
  name: 'P',
  description: '',
  look: 'Elemental',
  cards: [cloneCard('elemental-fireball', 'u-scopetest1', 'A'), cloneCard('mentalism-meditate', 'u-scopetest2', 'B')],
});

describe('per-match card ids', () => {
  it('are valid, stable per match and different between matches', () => {
    const a = scopePack(pack(), 'm1');
    expect(a.cards.map((c) => c.id)).toEqual(scopePack(pack(), 'm1').cards.map((c) => c.id));
    expect(a.cards[0].id).not.toBe(scopePack(pack(), 'm2').cards[0].id);
    for (const c of a.cards) expect(c.id).toMatch(/^u-[a-z0-9]{10}$/);
  });
  it('release forgets custom cards only', () => {
    const a = scopePack(pack(), 'm3');
    installCustomCards(a.cards);
    releaseCustomCards([...a.cards.map((c) => c.id), 'elemental-fireball']);
    expect(CARD_DEFS[a.cards[0].id]).toBeUndefined();
    expect(IMPLS[a.cards[0].id]).toBeUndefined();
    expect(CARD_DEFS['elemental-fireball']).toBeDefined();
  });
});

describe('text filter', () => {
  it('refuses links, handles and addresses, and blocked words; not innocent words', () => {
    expect(textIssue('visit www.example.com')).toBe('link');
    expect(textIssue('https://x.y')).toBe('link');
    expect(textIssue('ask @someone')).toBe('link');
    expect(textIssue('mail me a@b.co')).toBe('link');
    expect(textIssue('what the fuck')).toBe('blocked');
    expect(textIssue('sh1t')).toBe('blocked');
    for (const ok of ['Spicy Shiitake', 'Scunthorpe Bolt', 'Assassin', 'Deal 3 damage. Then stun 1.', 'Grapeshot']) expect(textIssue(ok), ok).toBeNull();
  });
});
