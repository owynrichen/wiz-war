// Tests added for surviving mutants of the first Stryker run (docs/architecture/change-safety.md#mutation-testing).
import { describe, expect, it } from 'vitest';
import { applyActionMut } from '../src/engine.js';
import { edgeKeyOf, newGame, rollDie, rulesSeq, withoutDieEvents } from '../src/index.js';
import { queueMove } from '../src/moves.js';
import { shuffle } from '../src/rng.js';
import { checkStep } from '../src/rules.js';
import { setup } from './helpers.js';

describe('die events', () => {
  it('rollDie logs a die event with the value, the purpose and the roller', () => {
    const s = setup();
    const seq = s.seq;
    const r = rollDie(s, { roller: 'p1', purpose: 'test-roll' });
    const e = s.log[s.log.length - 1];
    expect(e.type).toBe('die');
    expect(e.seq).toBe(seq + 1);
    expect(s.seq).toBe(seq + 1);
    expect(e.playerId).toBe('p1');
    expect(e.data).toEqual({ value: r, purpose: 'test-roll' });
    expect(e.msg).toEqual(expect.objectContaining({ key: 'log.dieRoll' }));
  });

  it("a roll with no roller is the active player's", () => {
    const s = setup();
    s.turn.active = 1;
    rollDie(s);
    expect(s.log[s.log.length - 1].playerId).toBe('p1');
  });

  it('a scripted die is used first and still logged', () => {
    const s = setup();
    s.dice = [3];
    expect(rollDie(s, { roller: 'p0', purpose: 'x' })).toBe(3);
    expect(s.log[s.log.length - 1].data).toEqual({ value: 3, purpose: 'x' });
  });

  it('rulesSeq and withoutDieEvents count and renumber only the rules events', () => {
    const s = setup();
    const before = s.log.length;
    const seq0 = s.seq;
    rollDie(s);
    rollDie(s);
    expect(s.seq).toBe(seq0 + 2);
    expect(rulesSeq(s)).toBe(rulesSeq(withoutDieEvents(s)));
    // a rules event after two dice
    s.seq += 1;
    s.log.push({ seq: s.seq, turn: 1, type: 'note', text: 'x' } as never);
    const w = withoutDieEvents(s);
    expect(w.log.some((e) => e.type === 'die')).toBe(false);
    expect(w.log.length).toBe(before + 1);
    expect(w.log[w.log.length - 1].seq).toBe(seq0 + 1);
    expect(w.seq).toBe(seq0 + 1);
    expect(rulesSeq(s)).toBe(seq0 + 1);
    // the input is untouched
    expect(s.log.filter((e) => e.type === 'die').length).toBe(2);
    expect(s.seq).toBe(seq0 + 3);
    expect(rulesSeq(w)).toBe(w.seq);
  });
});

describe('shuffle', () => {
  it('returns a new permutation and leaves its input alone', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8];
    const copy = [...items];
    const out = shuffle({ rng: 99 }, items);
    expect(items).toEqual(copy);
    expect(out).not.toBe(items);
    expect([...out].sort()).toEqual(copy);
    expect(out).toEqual(shuffle({ rng: 99 }, items));
  });
});

describe('queueMove (the caster moves another wizard)', () => {
  const choice = (s: ReturnType<typeof setup>) => s.pending[0] as Extract<(typeof s.pending)[number], { kind: 'choice' }>;

  it('offers exactly the legal directions plus stop, to the caster', () => {
    const s = setup();
    s.players[1].pos = { x: 4, y: 2 };
    queueMove(s, 'p0', 'p1', 3);
    const d = choice(s);
    expect(d.playerId).toBe('p0');
    expect(d.handler).toBe('hex-move-target');
    expect(d.data).toEqual({ target: 'p1', left: 3 });
    const legal = (['N', 'E', 'S', 'W'] as const).filter((x) => checkStep(s, s.players[1], x).ok);
    expect(d.options.map((o) => o.id)).toEqual([...legal, 'stop']);
    const labels = d.options.filter((o) => o.id !== 'stop').map((o) => o.msg);
    for (const l of labels) expect(l).toEqual(expect.objectContaining({ key: 'attacks.dir' }));
    expect(new Set(d.options.map((o) => o.label)).size).toBe(d.options.length);
    expect(d.promptMsg).toEqual(expect.objectContaining({ key: 'hex.moveTarget' }));
  });

  it('queues nothing for a dead target, no steps left, or no legal step', () => {
    const s = setup();
    s.players[1].alive = false;
    queueMove(s, 'p0', 'p1', 3);
    expect(s.pending).toEqual([]);
    s.players[1].alive = true;
    queueMove(s, 'p0', 'p1', 0);
    expect(s.pending).toEqual([]);
    queueMove(s, 'p0', 'p1', 1);
    expect(s.pending.length).toBe(1);
    s.pending = [];
    const t = s.players[1];
    for (const dir of ['N', 'E', 'S', 'W'] as const) {
      const e = s.board.edges[edgeKeyOf(t.pos, dir)];
      if (e) e.kind = 'wall';
    }
    expect((['N', 'E', 'S', 'W'] as const).some((x) => checkStep(s, t, x).ok)).toBe(false);
    queueMove(s, 'p0', 'p1', 2);
    expect(s.pending).toEqual([]);
  });

  it('a chosen direction moves the target one step and asks again with one fewer; stop ends it', () => {
    const s = setup();
    s.players[1].pos = { x: 4, y: 2 };
    queueMove(s, 'p0', 'p1', 2);
    const d = choice(s);
    const dir = d.options.find((o) => o.id !== 'stop')!.id as 'N' | 'E' | 'S' | 'W';
    const from = { ...s.players[1].pos };
    applyActionMut(s, { playerId: 'p0', action: { type: 'choose', optionIds: [dir] } });
    expect(s.players[1].pos).not.toEqual(from);
    expect(Math.abs(s.players[1].pos.x - from.x) + Math.abs(s.players[1].pos.y - from.y)).toBe(1);
    const next = choice(s);
    expect(next.data).toEqual({ target: 'p1', left: 1 });
    const at = { ...s.players[1].pos };
    applyActionMut(s, { playerId: 'p0', action: { type: 'choose', optionIds: ['stop'] } });
    expect(s.players[1].pos).toEqual(at);
    expect(s.pending.filter((p) => p.handler === 'hex-move-target')).toEqual([]);
  });

  it('the last step does not ask again, and a target who died meanwhile is not moved', () => {
    const s = setup();
    s.players[1].pos = { x: 4, y: 2 };
    queueMove(s, 'p0', 'p1', 1);
    const dir = choice(s).options[0].id;
    applyActionMut(s, { playerId: 'p0', action: { type: 'choose', optionIds: [dir] } });
    expect(s.pending.filter((p) => p.handler === 'hex-move-target')).toEqual([]);
    queueMove(s, 'p0', 'p1', 3);
    const at = { ...s.players[1].pos };
    s.players[1].alive = false;
    applyActionMut(s, { playerId: 'p0', action: { type: 'choose', optionIds: [choice(s).options[0].id] } });
    expect(s.players[1].pos).toEqual(at);
    expect(s.pending.filter((p) => p.handler === 'hex-move-target')).toEqual([]);
  });
});

void newGame;

describe('addHook', () => {
  it('rejects an unknown school and keeps the fixed school order', async () => {
    const { addHook } = await import('../src/hooks.js');
    expect(() => addHook([], 'Nope', () => {})).toThrow('unknown hook owner Nope');
    const list: (() => void)[] = [];
    const a = () => {};
    const b = () => {};
    addHook(list, 'Totem', a);
    addHook(list, 'Hexcraft', b);
    expect(list).toEqual([b, a]);
  });
});
