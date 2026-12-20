import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyActionMut, newGame, replayMatch, RuleError } from '../src/index.js';
import { describe, expect, it } from 'vitest';
import { digest, playGame } from '../../../tools/adversarial/engine-harness.js';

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
