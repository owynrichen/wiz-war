import { describe, expect, it } from 'vitest';
import { newGame, rollDie, withoutDieEvents } from '../src/index.js';

const game = () =>
  newGame({
    seed: 'dice',
    side: 'A',
    players: [
      { id: 'a', name: 'Ana' },
      { id: 'b', name: 'Bo' },
    ],
  });

describe('die events (rng.ts rollDie)', () => {
  it('logs every roll with its roller, purpose and result', () => {
    const s = game();
    const n = rollDie(s, { roller: 'b', purpose: 'random-energy' });
    const ev = s.log[s.log.length - 1];
    expect(ev).toMatchObject({ type: 'die', playerId: 'b', data: { value: n, purpose: 'random-energy' }, msg: { key: 'log.dieRoll', params: { n } } });
    expect(ev.seq).toBe(s.seq);
  });

  it('names the active player when no one in particular rolls', () => {
    const s = game();
    rollDie(s);
    expect(s.log[s.log.length - 1]).toMatchObject({ playerId: s.players[s.turn.active].id, data: { purpose: 'roll' } });
  });

  it('logs fixed (scenario) dice too', () => {
    const s = game();
    s.dice = [3];
    expect(rollDie(s, { roller: null, purpose: 'random-direction' })).toBe(3);
    expect(s.log[s.log.length - 1].data).toEqual({ value: 3, purpose: 'random-direction' });
  });

  it('withoutDieEvents gives back the state as older versions logged it', () => {
    const s = game();
    const before = JSON.stringify(s);
    rollDie(s);
    const t = withoutDieEvents(s);
    expect(t.log.some((e) => e.type === 'die')).toBe(false);
    expect(t.seq).toBe(JSON.parse(before).seq);
  });
});
