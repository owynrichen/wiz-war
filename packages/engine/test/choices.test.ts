import { describe, expect, it } from 'vitest';
import { counterOptions } from '../src/engine.js';
import { enterSquare } from '../src/rules.js';
import { act, clearWalls, give, P, pass, place, setup } from './helpers.js';

describe('Fire Darts split between targets', () => {
  it('the caster aims each dart before anyone responds; darts land as aimed', () => {
    const s = setup(3);
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 2 });
    place(s, 'p1', { x: 3, y: 2 });
    place(s, 'p2', { x: 2, y: 1 });
    const fd = give(s, 'p0', 'conjuring-fire-darts');
    const e = give(s, 'p0', 'elemental-energy-4');
    give(s, 'p2', 'cantrip-full-shield');
    act(s, 'p0', { type: 'cast', cardId: fd, target: { kind: 'none' }, params: { split: true }, energyCardIds: [e] });
    const d = s.pending[0] as any;
    expect(d).toMatchObject({ kind: 'choice', playerId: 'p0', pick: 4, handler: 'fire-darts' });
    const at = (name: string) => d.options.filter((o: any) => o.label.startsWith(name)).map((o: any) => o.id);
    act(s, 'p0', { type: 'choose', optionIds: [...at('P1').slice(0, 3), at('P2')[0]] });
    // p2 is now targeted, so Full Shield is offered
    expect(s.pending[0]).toMatchObject({ kind: 'respond', playerId: 'p2' });
    const frame = s.stack[s.stack.length - 1];
    expect(counterOptions(s, 'p2', frame).length).toBeGreaterThan(0);
    pass(s);
    expect(P(s, 'p1').life).toBe(12);
    expect(P(s, 'p2').life).toBe(14);
    expect(s.log.some((l) => /Fire Darts fly: 3 at P1, 1 at P2/.test(l.text))).toBe(true);
  });

  it('still allows all darts at one target', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p1', { x: 4, y: 2 });
    const fd = give(s, 'p0', 'conjuring-fire-darts');
    const e = give(s, 'p0', 'elemental-energy-5');
    act(s, 'p0', { type: 'cast', cardId: fd, target: { kind: 'wizard', playerId: 'p1' }, energyCardIds: [e] });
    pass(s);
    expect(P(s, 'p1').life).toBe(10);
  });
});

describe('Booby Trap placement', () => {
  it('places tokens where the caster chooses, with the chosen one real', () => {
    const s = setup();
    clearWalls(s);
    place(s, 'p0', { x: 1, y: 1 });
    place(s, 'p1', { x: 8, y: 2 });
    const bt = give(s, 'p0', 'conjuring-booby-trap');
    act(s, 'p0', { type: 'cast', cardId: bt, target: { kind: 'none' } });
    pass(s);
    expect(s.pending[0]).toMatchObject({ kind: 'choice', pick: 4, handler: 'booby-trap-squares' });
    const squares: string[] = (s.pending[0] as any).options.slice(0, 4).map((o: any) => o.id);
    act(s, 'p0', { type: 'choose', optionIds: squares });
    expect(s.pending[0]).toMatchObject({ kind: 'choice', handler: 'booby-trap-real' });
    act(s, 'p0', { type: 'choose', optionIds: [squares[2]] });
    const traps = s.objects.filter((o) => o.kind === 'trap');
    expect(traps.map((t) => `${t.pos.x},${t.pos.y}`).sort()).toEqual([...squares].sort());
    expect(traps.filter((t) => t.data?.real).map((t) => `${t.pos.x},${t.pos.y}`)).toEqual([squares[2]]);
    expect(s.effects).toHaveLength(1);
    // stepping on a token logs which token it was and whether it was real, so clients can spring it (wiz-war-8ew.5.3)
    const at = (k: string) => {
      const [x, y] = k.split(',').map(Number);
      return { x, y };
    };
    const blank = traps.find((t) => !t.data?.real)!;
    const p1 = P(s, 'p1');
    p1.pos = { ...blank.pos };
    enterSquare(s, p1, p1.pos);
    expect(s.log.at(-1)).toMatchObject({ type: 'trap', playerId: 'p1', data: { objectId: blank.id, real: false } });
    const real = traps.find((t) => t.data?.real)!;
    p1.pos = at(squares[2]);
    enterSquare(s, p1, p1.pos);
    expect(s.log.filter((e) => e.type === 'trap').at(-1)).toMatchObject({ playerId: 'p1', data: { objectId: real.id, real: true } });
  });

  it('cannot be placed on home bases or occupied squares', () => {
    const s = setup();
    clearWalls(s);
    const bt = give(s, 'p0', 'conjuring-booby-trap');
    act(s, 'p0', { type: 'cast', cardId: bt, target: { kind: 'none' } });
    pass(s);
    const ids = (s.pending[0] as any).options.map((o: any) => o.id);
    expect(ids).not.toContain(`${s.board.homes.p0.x},${s.board.homes.p0.y}`);
    expect(ids).not.toContain(`${P(s, 'p1').pos.x},${P(s, 'p1').pos.y}`);
  });
});
