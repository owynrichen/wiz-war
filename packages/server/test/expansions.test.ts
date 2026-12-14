// Expansion settings in the lobby (specs/013-malefic-curses MC-1.2): validation, school fit and the protocol gate.
import { readyExpansionSchool } from '@wizwar/engine';
import { describe, expect, it } from 'vitest';
import hexcraft from '../../../data/cards/expansions/hexcraft.json';
import { MatchManager, matchConfig } from '../src/match.js';

const mgr = () => new MatchManager({ send: () => {}, aiDelay: 10, schedule: () => 0, cancel: () => {} });

describe('expansion settings', () => {
  it('keeps only known expansions and leaves base matches without the field', () => {
    const m = mgr();
    const a = m.resolveGuest(undefined, 'A');
    a.protocol = 2;
    expect(m.create(a.id, {}).settings.expansions).toBeUndefined();
    expect(matchConfig('x', m.create(a.id, {}).settings, [], 1).expansions).toBeUndefined();
    const match = m.create(a.id, { expansions: ['malefic-curses', 'nope'] as never });
    expect(match.settings.expansions).toEqual(['malefic-curses']);
    expect(matchConfig('x', match.settings, [], 1).expansions).toEqual(['malefic-curses']);
  });

  it('the 9th edition deck brings the Grimoire, drops Custom Spellbook and needs protocol 6 (specs/019 §7)', () => {
    const m = mgr();
    const a = m.resolveGuest(undefined, 'A');
    a.protocol = 5;
    expect(() => m.create(a.id, { deck: 'ninth-edition' })).toThrow();
    a.protocol = 6;
    const match = m.create(a.id, { deck: 'ninth-edition', spellbook: { groups: [0, 1], picks: [] } });
    expect(match.settings.deck).toBe('ninth-edition');
    const cfg = matchConfig('x', match.settings, [], 1);
    expect(cfg.deck).toBe('ninth-edition');
    expect(cfg.expansions).toEqual(['classic-grimoire']);
    expect(cfg.spellbooks).toBeUndefined();
    expect(m.create(a.id, { deck: 'other' as never }).settings.deck).toBeUndefined();
  });

  it('accepts expansion schools only while their expansion is on, and never in Giant Book of Spells', () => {
    readyExpansionSchool('Hexcraft', hexcraft);
    const m = mgr();
    const a = m.resolveGuest(undefined, 'A');
    a.protocol = 2;
    expect(m.create(a.id, { schools: ['Hexcraft', 'Alchemy', 'Elemental'] }).settings.schools).toBeNull();
    const match = m.create(a.id, { expansions: ['malefic-curses'], schools: ['Hexcraft', 'Alchemy', 'Elemental'] });
    expect(match.settings.schools).toEqual(['Hexcraft', 'Alchemy', 'Elemental']);
    m.configure(a.id, match.id, { settings: { expansions: [] } });
    expect(match.settings.schools).toBeNull();
    expect(m.create(a.id, { expansions: ['malefic-curses'], schools: ['Hexcraft', 'Alchemy', 'Conjuring', 'Elemental', 'Mentalism', 'Mutation'] }).settings.schools).toBeNull();
  });

  it('asks clients older than protocol 2 to update before they create or join an expansion match', () => {
    const m = mgr();
    const a = m.resolveGuest(undefined, 'A');
    const b = m.resolveGuest(undefined, 'B');
    expect(() => m.create(a.id, { expansions: ['malefic-curses'] })).toThrow(/reload/);
    a.protocol = 2;
    const match = m.create(a.id, { expansions: ['malefic-curses'] });
    expect(() => m.join(b.id, match.id)).toThrow(/reload/);
    b.protocol = 2;
    m.join(b.id, match.id);
    expect(match.seats[1].kind).toBe('human');
  });
});
