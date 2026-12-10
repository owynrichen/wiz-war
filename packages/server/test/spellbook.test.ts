// Custom Spellbook in the lobby (specs/015): groups, the alternating draft, AI picks, and the match's two decks.
import { describe, expect, it } from 'vitest';
import { MatchManager } from '../src/match.js';

const mgr = () => new MatchManager({ send: () => {}, aiDelay: 10, schedule: () => 0, cancel: () => {} });

describe('Custom Spellbook draft', () => {
  it('groups alternate, AI-only groups pick at once, and a player picks only on their turn', () => {
    const m = mgr();
    const a = m.resolveGuest(undefined, 'A');
    const b = m.resolveGuest(undefined, 'B');
    a.protocol = 3;
    b.protocol = 3;
    const match = m.create(a.id, { maxPlayers: 2, aiFill: null });
    m.join(b.id, match.id);
    m.configure(a.id, match.id, { settings: { spellbook: { groups: [0, 1], picks: [] } } });
    expect(match.settings.spellbook).toEqual({ groups: [0, 1], picks: [] });
    expect(() => m.draft(b.id, match.id, 'Alchemy')).toThrow(/turn/);
    m.draft(a.id, match.id, 'Alchemy');
    expect(() => m.draft(b.id, match.id, 'Alchemy')).toThrow();
    m.draft(b.id, match.id, 'Elemental');
    expect(match.settings.spellbook!.picks).toEqual([
      { group: 0, school: 'Alchemy' },
      { group: 1, school: 'Elemental' },
    ]);
  });

  it('starts with the draft finished by the AI and builds two group decks', () => {
    const m = mgr();
    const a = m.resolveGuest(undefined, 'A');
    a.protocol = 3;
    const match = m.create(a.id, { maxPlayers: 2, aiFill: 'casual' });
    m.configure(a.id, match.id, { settings: { spellbook: { groups: [], picks: [] } } });
    m.draft(a.id, match.id, 'Mentalism');
    // the AI's group picked straight after
    expect(match.settings.spellbook!.picks.length).toBe(2);
    m.start(a.id, match.id, 'seed-1');
    expect(match.settings.spellbook!.picks.length).toBe(6);
    const s = match.state!;
    expect(s.groupDecks).toHaveLength(2);
    expect(s.schools).toContain('Black Cantrip');
    expect(s.players.map((p) => p.group)).toEqual([0, 1]);
  });

  it('asks older clients to reload', () => {
    const m = mgr();
    const a = m.resolveGuest(undefined, 'A');
    a.protocol = 2;
    expect(() => m.create(a.id, { spellbook: { groups: [], picks: [] } })).toThrow(/reload/);
  });
});
