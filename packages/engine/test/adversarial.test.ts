import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyActionMut, CARD_DEFS, newGame, replayMatch, RuleError } from '../src/index.js';
import { checkStep } from '../src/rules.js';
import { describe, expect, it } from 'vitest';
import { configFor, digest, playGame } from '../../../tools/adversarial/engine-harness.js';

// Smoke for the WS1 harness (specs/021-adversarial-hardening, tools/adversarial-engine.ts): a few seeds per game
// family with the legality oracle on every state must come out with no P0/P1 finding.
describe('adversarial engine harness', () => {
  for (const seed of [2, 3, 5, 6, 9]) {
    it(`seed ${seed}: oracle, invariants and replay are clean`, () => {
      const r = playGame({ seed, policy: 'random', oracleEvery: 25, maxSteps: 250 });
      expect(r.findings.filter((f) => f.severity === 'P0' || f.severity === 'P1')).toEqual([]);
    });
  }
});

describe('saved replays', () => {
  const dir = join(__dirname, 'replays');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    it(`${f} replays to its recorded final state`, () => {
      const rec = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      const r = replayMatch(rec);
      expect(r.error).toBeNull();
      expect(digest(r.state)).toBe(rec.finalDigest);
    });
  }
});

describe('hostile actions that pass the shape check', () => {
  it('casting a card id that does not exist is a RuleError, not a plain Error (wiz-war-nhll.1)', () => {
    const s = newGame({
      seed: 3,
      side: 'A',
      players: [
        { id: 'p0', name: 'A' },
        { id: 'p1', name: 'B' },
      ],
    });
    const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    expect(() => applyActionMut(s, { playerId: pid, action: { type: 'cast', cardId: 'zz-gone', target: { kind: 'none' } } })).toThrow(RuleError);
  });
});

describe('Wrath of Quetzalcoatl copy of an attack that leaves an effect (wiz-war-nhll.1)', () => {
  it('seed 1307: the card is not discarded twice when the copy’s effect ends after the original was canceled', () => {
    const s = newGame(configFor(1307).config);
    const rec = JSON.parse(readFileSync(join(__dirname, 'regress', 'wrath-bite-1307.json'), 'utf8'));
    for (const a of rec.actions) applyActionMut(s, a);
    const all = [...s.deck, ...s.discard, ...s.players.flatMap((p) => p.hand)];
    expect(new Set(all).size, 'a card is in two piles').toBe(all.length);
  });
});

describe('a rejected action leaves Beguile alone (wiz-war-nhll.1, seed 3758)', () => {
  const beguiled = () => {
    const s = newGame({
      seed: 5,
      side: 'A',
      expansions: ['malefic-curses'],
      schools: ['Hexcraft', 'Alchemy', 'Elemental'],
      players: [
        { id: 'p0', name: 'A' },
        { id: 'p1', name: 'B' },
      ],
    });
    s.turn.active = 0;
    s.turn.phase = 'moveCast';
    s.turn.movement = 3;
    s.pending = [];
    s.turn.flags.beguile = { pos: { x: 4, y: 4 }, by: 'p1' };
    return s;
  };
  it('a cast aimed at nothing is rejected and the Beguile stays', () => {
    const s = beguiled();
    const cardId = s.players[0].hand.find((c) => ['attack', 'neutral'].includes(CARD_DEFS[s.cards[c].defId].type))!;
    expect(() => applyActionMut(s, { playerId: 'p0', action: { type: 'cast', cardId, target: { kind: 'object', objectId: 'zz-gone' }, energyCardIds: [] } })).toThrow(RuleError);
    expect(s.turn.flags.beguile).toBeTruthy();
  });
  it('a move into a wall is rejected and the Beguile stays', () => {
    const s = beguiled();
    const p = s.players[0];
    const dir = (['N', 'E', 'S', 'W'] as const).find((d) => !checkStep(s, p, d).ok)!;
    expect(() => applyActionMut(s, { playerId: 'p0', action: { type: 'move', dir } })).toThrow(RuleError);
    expect(s.turn.flags.beguile).toBeTruthy();
  });
});

describe('Mind Meld reflected onto its own caster (wiz-war-nhll.1, seed 21269)', () => {
  it('leaves every card in one pile only', () => {
    const s = newGame(configFor(21269).config);
    const rec = JSON.parse(readFileSync(join(__dirname, 'regress', 'mindmeld-reflect-21269.json'), 'utf8'));
    for (const a of rec.actions) applyActionMut(s, a);
    const all = [...s.deck, ...s.discard, ...s.players.flatMap((p) => p.hand)];
    expect(new Set(all).size, 'a card is in two piles').toBe(all.length);
  });
});

describe('Phoenix Flames prompt dropped with its dead holder (wiz-war-nhll.1, seed 73607)', () => {
  it('the wizard it was asked about dies instead of staying alive at 0 life', () => {
    const s = newGame(configFor(73607).config);
    const rec = JSON.parse(readFileSync(join(__dirname, 'regress', 'phoenix-dead-holder-73607.json'), 'utf8'));
    for (const a of rec.actions) applyActionMut(s, a);
    for (const p of s.players) if (p.alive) expect(p.life, `${p.id} alive at ${p.life}`).toBeGreaterThan(0);
  });
});
