import { describe, expect, it } from 'vitest';
import type { GameEvent, GameView, Target } from '@wizwar/engine';
import { breathOf, JAW_OPEN, JAW_SHUT } from '../src/DrakeBreath';

const view = {
  creatures: [
    { id: 'c1', kind: 'drake', pos: { x: 2, y: 3 } },
    { id: 'c2', kind: 'genie', pos: { x: 5, y: 5 } },
  ],
} as unknown as GameView;
const ts = (t: Target) => (t.kind === 'square' ? t.pos : null);
const target: Target = { kind: 'square', pos: { x: 6, y: 3 } };
const ev = (type: string, data: Record<string, unknown>) => ({ seq: 1, turn: 1, type, playerId: 'p0', text: '', data }) as unknown as GameEvent;

describe('Drake fire breath (wiz-war-pjh.8)', () => {
  it('follows the jaw-open frames 10-20 at 30 fps', () => {
    expect(JAW_OPEN).toBeCloseTo(10 / 30);
    expect(JAW_SHUT).toBeCloseTo(20 / 30);
  });
  it('breathes on a Drake attack', () => {
    expect(breathOf(view, ev('creatureAttack', { creatureId: 'c1', target }), ts)).toEqual({ from: { x: 2, y: 3 }, to: { x: 6, y: 3 } });
  });
  it('breathes for Flame Breath cast through the Drake only', () => {
    expect(breathOf(view, ev('cast', { defId: 'draconic-flame-breath', via: 'c1', target }), ts)?.from).toEqual({ x: 2, y: 3 });
    expect(breathOf(view, ev('cast', { defId: 'draconic-flame-breath', target }), ts)).toBeNull();
    expect(breathOf(view, ev('cast', { defId: 'elemental-fireball', via: 'c1', target }), ts)).toBeNull();
  });
  it('ignores other creatures', () => {
    expect(breathOf(view, ev('creatureAttack', { creatureId: 'c2', target }), ts)).toBeNull();
  });
});
