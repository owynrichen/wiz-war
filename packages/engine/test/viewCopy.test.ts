// Views and backups copy the log's entries once (wiz-war-pjh.1.26): the result must equal a full deep copy, and never
// share an object with the live state.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyActionMut, copyState, replayMatch, viewFor, type GameState, type ReplayRecord } from '../src/index.js';

const dir = join(__dirname, '../../server/test/fixtures/stored');
const states = ['replay-bf-totem.json', 'replay-bf-midgame.json', 'replay-mc-midgame.json', 'replay-v1.json'].map(
  (f) => replayMatch(JSON.parse(readFileSync(join(dir, f), 'utf8')) as ReplayRecord).state,
);

describe('views and state copies (wiz-war-pjh.1.26)', () => {
  it('a view equals the view of a full deep copy, for every seat, and its log entries are copies', () => {
    for (const s of states)
      for (const seat of [null, ...s.players.map((p) => p.id)]) {
        const v = viewFor(s, seat);
        expect(JSON.stringify(v)).toBe(JSON.stringify(viewFor(structuredClone(s), seat)));
        expect(v.log.every((e, i) => e !== s.log[i])).toBe(true);
        // a second view reuses the copies, and they still equal the live entries
        expect(viewFor(s, seat).log).toEqual(s.log);
      }
  });

  it('copyState equals structuredClone and shares nothing mutable but the log entries', () => {
    for (const s of states) {
      const c = copyState(s);
      expect(JSON.stringify(c)).toBe(JSON.stringify(structuredClone(s)));
      expect(c.log).not.toBe(s.log);
      expect(c.board).not.toBe(s.board);
      expect(c.players[0]).not.toBe(s.players[0]);
    }
  });

  it('a backup taken before an action is unchanged by it (the server rolls back to it)', () => {
    const s: GameState = structuredClone(states[0]);
    const before = JSON.stringify(s);
    const backup = copyState(s);
    const pid = s.pending[0]?.playerId ?? s.players[s.turn.active].id;
    try {
      applyActionMut(s, { playerId: pid, action: { type: 'endMoveCast' } });
    } catch {
      /* refused is fine */
    }
    expect(JSON.stringify(backup)).toBe(before);
  });
});
