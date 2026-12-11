// The big die (wiz-war-v0yq): which log events it shows, what it says they are for, and its tumble.
import { describe, expect, it } from 'vitest';
import type { GameEvent } from '@wizwar/engine';
import { diceIn, purposeText, tumbleFace } from '../src/DiceRoll';

const die = (seq: number, value: number, data: Record<string, unknown> = {}, playerId = 'p0'): GameEvent => ({
  seq,
  turn: 1,
  type: 'die',
  text: '',
  playerId,
  data: { value, purpose: 'roll', ...data },
});

describe('the big die', () => {
  it('shows only the die events in a batch, at most three', () => {
    const evs: GameEvent[] = [{ seq: 1, turn: 1, type: 'roll', text: '', data: { value: 7 } }, die(2, 3, { purpose: 'summon' }), die(3, 4, { purpose: 'planar-call' })];
    expect(diceIn(evs)).toEqual([
      { seq: 2, value: 3, by: 'p0', for: 'summon', reroll: false },
      { seq: 3, value: 4, by: 'p0', for: 'planar-call', reroll: false },
    ]);
    expect(diceIn([1, 2, 3, 4, 5].map((n) => die(n, 1))).map((d) => d.seq)).toEqual([3, 4, 5]);
  });

  it('names a card by its name and a rule by its key, with a fallback', () => {
    expect(purposeText('summon')).toBe('summoning');
    expect(purposeText('random-energy')).toBe('random energy');
    expect(purposeText('prismatic-bolt')).toBe('Prismatic Bolt');
    expect(purposeText('planar-call')).toBe('Planar Call');
    expect(purposeText('something-new')).toBe('a roll');
  });

  it('tumbles through every face, without randomness', () => {
    const faces = [0, 1, 2, 3].map((k) => tumbleFace(2, k));
    expect(new Set(faces)).toEqual(new Set([1, 2, 3, 4]));
    expect(tumbleFace(2, 5)).toBe(tumbleFace(2, 5));
  });
});

describe('every roll the engine makes has a name', () => {
  it('each rollDie purpose is a rule (dice.for.*) or names one card', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = join(__dirname, '../../engine/src');
    const keys = new Set<string>();
    for (const f of readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.ts')))
      for (const m of readFileSync(join(src, f), 'utf8').matchAll(/purpose: '([a-z-]+)'/g)) keys.add(m[1]);
    expect(keys.size).toBeGreaterThan(10);
    expect([...keys].filter((k) => k !== 'roll' && purposeText(k) === 'a roll')).toEqual([]);
  });
});
