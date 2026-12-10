// The teleport rule house rule (wiz-war-pjh.4): off by default; on, Teleport goes 1 to 4 squares in a straight line,
// wrapping, and a Stone Block landing costs 1 damage and carries him on.
import { describe, expect, it } from 'vitest';
import { listActions } from '../src/legal.js';
import { act, clearWalls, give, P, pass, setup } from './helpers.js';

const teleports = (s: ReturnType<typeof setup>, c: string) => listActions(s, 'p0').filter((a) => a.action.type === 'cast' && a.action.cardId === c);

describe('teleport rule option', () => {
  it('is off by default: any square within 4 steps', () => {
    const s = setup();
    clearWalls(s);
    const c = give(s, 'p0', 'mentalism-teleport');
    expect(teleports(s, c).length).toBeGreaterThan(16);
    expect(teleports(s, c).every((a) => !(a.action as { params?: { dir?: string } }).params?.dir)).toBe(true);
  });

  it('on: straight lines only, and a Stone Block landing bumps him one square on for 1 damage', () => {
    const s = setup();
    s.options.teleportRule = true;
    clearWalls(s);
    const c = give(s, 'p0', 'mentalism-teleport');
    expect(teleports(s, c)).toHaveLength(16);
    s.objects.push({ id: 'sb', kind: 'stone-block', pos: { x: 4, y: 2 }, cracks: 0 });
    const life = P(s, 'p0').life;
    const east2 = teleports(s, c).find((a) => (a.action as { params?: { dir?: string; n?: number } }).params?.dir === 'E' && (a.action as { params?: { n?: number } }).params?.n === 2)!;
    act(s, 'p0', east2.action);
    pass(s);
    expect(P(s, 'p0').pos).toEqual({ x: 5, y: 2 });
    expect(P(s, 'p0').life).toBe(life - 1);
  });
});
