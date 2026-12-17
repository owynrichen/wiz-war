import { describe, expect, it } from 'vitest';
import { newGame, viewFor, type GameEvent, type Target } from '@wizwar/engine';
import { fxFor } from '../src/Board3D';
import { spells2dFor } from '../src/Fx2D';
import { targetSquare } from '../src/Board';
import { EFFECTS } from '../src/libraryData';
import { SPELL_SECS } from '../src/SpellFx';
import { LIBRARY_ID, SCHOOL_FX, SPELL_EFFECTS, spellCues } from '../src/spellFxData';
import en from '../../../data/locales/en.library.json';

const game = () =>
  newGame({
    seed: 1,
    side: 'A',
    players: [
      { id: 'p0', name: 'A' },
      { id: 'p1', name: 'B' },
    ],
  });
const view = () => viewFor(game(), 'p0');
const ev = (type: string, defId: string, target: Target = { kind: 'none' }, extra: Record<string, unknown> = {}): GameEvent => ({
  seq: 1,
  turn: 1,
  type,
  playerId: 'p0',
  text: '',
  data: { defId, target, ...extra },
});
let n = 0;
const next = () => ++n;
const spells = (fx: { kind: string; effect?: string }[]) => fx.filter((f) => f.kind === 'spell').map((f) => f.effect);

describe('casting and countering effects (wiz-war-txh.6)', () => {
  it('puts a rune circle in the school colour under every caster, and marks targets of plain spells', () => {
    const v = view();
    const fx = fxFor(v, ev('cast', 'mutation-adrenaline', { kind: 'wizard', playerId: 'p1' }), next);
    expect(fx).toMatchObject([
      { kind: 'spell', effect: 'cast', color: SCHOOL_FX.Mutation },
      { kind: 'spell', effect: 'mark' },
    ]);
    // the circle stands at the caster, the marker at the target
    const p0 = v.players[0].pos;
    expect((fx[0] as { at: number[] }).at).toEqual([p0.x + 0.5, 0.45, p0.y + 0.5]);
  });
  it('plays each counter at the right wizard', () => {
    const v = view();
    const counter = (defId: string) => fxFor(v, ev('counter', defId, { kind: 'none' }, { against: 'p1' }), next);
    expect(spells(counter('conjuring-shield'))).toEqual(['cast', 'shield']);
    expect(spells(counter('cantrip-full-shield'))).toEqual(['cast', 'full-shield']);
    expect(spells(counter('conjuring-ward'))).toEqual(['cast', 'ward']);
    expect(spells(counter('thaumaturgy-anti-anti'))).toEqual(['cast', 'anti-anti']);
    const p1 = v.players[1].pos;
    expect(counter('cantrip-negate-neutral')[1]).toMatchObject({ effect: 'negate', at: [p1.x + 0.5, 0.45, p1.y + 0.5] });
    // absorbed and reflected spells run between the two wizards
    expect(counter('mentalism-absorb-spell')[1]).toMatchObject({ effect: 'absorb', to: [p1.x + 0.5, 0.45, p1.y + 0.5] });
    expect(counter('thaumaturgy-backlash')[1]).toMatchObject({ effect: 'backlash', to: [p1.x + 0.5, 0.45, p1.y + 0.5] });
  });
  it('boosts, dispels and adds', () => {
    const v = view();
    expect(fxFor(v, { seq: 1, turn: 1, type: 'boost', playerId: 'p0', text: '' }, next)).toMatchObject([{ kind: 'spell', effect: 'boost' }]);
    expect(spells(fxFor(v, ev('cast', 'cantrip-dispel', { kind: 'effect', effectId: 'gone' }), next))).toEqual(['cast', 'dispel']);
    expect(spells(fxFor(v, ev('cast', 'alchemy-add'), next))).toEqual(['cast', 'add']);
  });
  it("plays a counter aimed at a spell at that spell's caster", () => {
    const v = view();
    const p1 = v.players[1].pos;
    expect(fxFor(v, ev('counter', 'cantrip-dispel', { kind: 'spell', frameId: 'f1' } as Target, { against: 'p1' }), next)[1]).toMatchObject({ effect: 'dispel', at: [p1.x + 0.5, 0.45, p1.y + 0.5] });
  });
});

describe('area, cloud, aura and wall effects (wiz-war-txh.3, .4, .5)', () => {
  it('maps the cards to their effects', () => {
    const v = view();
    const cases: [string, Target, string][] = [
      ['thaumaturgy-gravity', { kind: 'none' }, 'gravity'],
      ['elemental-fog', { kind: 'none' }, 'fog'],
      ['conjuring-dust-cloud', { kind: 'square', pos: { x: 2, y: 2 } }, 'dust-cloud'],
      ['mutation-mist-body', { kind: 'self' }, 'mist-body'],
      ['mentalism-astral-projection', { kind: 'self' }, 'astral'],
      ['elemental-fire-cloak', { kind: 'self' }, 'fire-cloak'],
      ['conjuring-rosebush', { kind: 'square', pos: { x: 2, y: 2 } }, 'vines'],
      ['conjuring-thornbush', { kind: 'square', pos: { x: 2, y: 2 } }, 'thorns'],
      ['conjuring-glue', { kind: 'square', pos: { x: 2, y: 2 } }, 'glue'],
      ['elemental-stone-block', { kind: 'square', pos: { x: 2, y: 2 } }, 'stone-block'],
    ];
    for (const [card, target, effect] of cases) expect(spells(fxFor(v, ev('cast', card, target), next))).toEqual(['cast', effect]);
  });
  it('gives attacks, tricks and items their own effects (wiz-war-txh.9)', () => {
    const v = view();
    const foe: Target = { kind: 'wizard', playerId: 'p1' };
    expect(spells(fxFor(v, ev('cast', 'conjuring-ka-bong', foe), next))).toEqual(['cast', 'ka-bong']);
    expect(fxFor(v, ev('cast', 'mentalism-thought-steal', foe), next)[1]).toMatchObject({ effect: 'thought-steal', to: expect.any(Array) });
    expect(spells(fxFor(v, ev('cast', 'alchemy-stone-dead', foe), next))).toEqual(['cast', 'stone-dead']);
    // items: their own effect instead of the plain pulse, and the rock's lob instead of the plain throw
    expect(fxFor(v, { seq: 3, turn: 1, type: 'use', playerId: 'p0', text: '', data: { defId: 'cantrip-large-rock', target: foe } }, next)).toMatchObject([{ kind: 'spell', effect: 'rock-throw' }]);
    expect(fxFor(v, { seq: 3, turn: 1, type: 'use', playerId: 'p0', text: '', data: { defId: 'alchemy-lifestone', target: { kind: 'none' } } }, next)).toMatchObject([
      { kind: 'spell', effect: 'gem-pulse', color: '#3ddc84' },
    ]);
  });
  it('launches Globe of Pain at its target as a projectile', () => {
    const v = view();
    const fx = fxFor(v, ev('cast', 'thaumaturgy-globe-of-pain', { kind: 'wizard', playerId: 'p1' }), next);
    expect(fx[0]).toMatchObject({ kind: 'projectile', effect: 'globe-of-pain' });
    expect(spells(fx)).toEqual(['cast']);
  });
  it('turns edge effects along their wall', () => {
    const v = view();
    expect(fxFor(v, ev('cast', 'elemental-wall-of-fire', { kind: 'edge', key: 'h:3,4' }), next)[1]).toMatchObject({ effect: 'wall-of-fire', at: [3.5, 0.05, 4], yaw: 0 });
    expect(fxFor(v, ev('cast', 'thaumaturgy-seal-door', { kind: 'edge', key: 'v:2,1' }), next)[1]).toMatchObject({ effect: 'seal-door', yaw: Math.PI / 2 });
    // walls rising keep the rocks, with dust along the wall
    expect(fxFor(v, ev('cast', 'conjuring-wall-of-earth', { kind: 'edge', key: 'h:3,4' }), next).map((f) => f.kind)).toEqual(['erupt', 'spell', 'spell']);
  });
  it('outlines the sector being rotated and chains linked wizards', () => {
    const v = view();
    const sec = v.board.sectors[1].origin;
    // the cast only shows its circle; the outline plays when the sector turns (wiz-war-txh.10)
    expect(spells(fxFor(v, ev('cast', 'cantrip-rotate-sector', { kind: 'sector', index: 1 }), next))).toEqual(['cast']);
    const turned: GameEvent = { seq: 2, turn: 1, type: 'rotate', playerId: 'p0', text: '', data: { sector: 1, rot: 2 } };
    expect(fxFor(v, turned, next)[0]).toMatchObject({ effect: 'rotate-sector', at: [sec.x + 2.5, 0.05, sec.y + 2.5], size: 2.5 });
    const link = fxFor(v, ev('counter', 'mentalism-pain-link', { kind: 'wizard', playerId: 'p0' }, { against: 'p1' }), next)[1];
    expect(link).toMatchObject({ effect: 'pain-link' });
    expect((link as { to?: unknown }).to).toBeDefined();
  });
  it('drips Universal Solvent where it is poured', () => {
    const fx = fxFor(view(), { seq: 1, turn: 1, type: 'use', playerId: 'p0', text: '', data: { defId: 'alchemy-universal-solvent', target: { kind: 'edge', key: 'h:3,4' } } }, next);
    expect(spells(fx)).toEqual(['solvent']);
  });
});

describe('spell effects in 2D, the Library and timing', () => {
  it('draws a simple 2D sign for each', () => {
    const v = view();
    const ts = (t: Target) => targetSquare(v, t);
    expect(spells2dFor(v, ev('cast', 'thaumaturgy-gravity'), ts).map((s) => s.shape)).toEqual(['runes', 'wave']);
    expect(spells2dFor(v, ev('counter', 'conjuring-shield', { kind: 'none' }, { against: 'p1' }), ts).map((s) => s.shape)).toEqual(['runes', 'dome']);
    expect(spells2dFor(v, ev('cast', 'mentalism-share-life', { kind: 'wizard', playerId: 'p1' }), ts)[1]).toMatchObject({ shape: 'life' });
    expect(spells2dFor(v, ev('counter', 'thaumaturgy-backlash', { kind: 'spell', frameId: 'f' } as Target, { against: 'p1' }), ts)[1]).toMatchObject({ shape: 'rebound', b: expect.any(Array) });
    expect(spells2dFor(v, { seq: 2, turn: 1, type: 'move', playerId: 'p0', text: '' }, ts)).toEqual([]);
  });
  it('lists every effect in the Library with a localized name and summary, and a duration', () => {
    const lib = en as Record<string, string>;
    for (const e of SPELL_EFFECTS) {
      const id = LIBRARY_ID[e.id] ?? e.id;
      expect(EFFECTS.some((x) => x.id === id)).toBe(true);
      expect(lib[`library.entry.effect.${id}`], id).toBeTruthy();
      expect(lib[`library.summary.effect.${id}`], id).toBeTruthy();
      expect(SPELL_SECS[e.id]).toBeGreaterThan(0);
    }
  });
  it('ignores events it does not handle', () => {
    expect(spellCues(view(), { seq: 1, turn: 1, type: 'draw', playerId: 'p0', text: '' })).toBeNull();
  });
});

describe('Library 2D effect samples', () => {
  it('plays every spell effect on the sample board, and has none for feedback-only effects', async () => {
    const { sampleEvent, sampleView } = await import('../src/libraryFx2d');
    const { fx2dFor } = await import('../src/Fx2D');
    const { breathOf } = await import('../src/DrakeBreath');
    for (const e of EFFECTS) {
      const v = sampleView(e.id === 'drake-breath');
      const ts = (t: Target) => targetSquare(v, t);
      const ev = sampleEvent(e.id, 1);
      if (!ev) continue;
      const signs = spells2dFor(v, ev, ts).length + (fx2dFor(v, ev, ts) ? 1 : 0) + (breathOf(v, ev, ts) ? 1 : 0);
      expect(signs, e.id).toBeGreaterThan(0);
    }
    for (const id of SPELL_EFFECTS.map((x) => LIBRARY_ID[x.id] ?? x.id)) expect(sampleEvent(id, 1), id).not.toBeNull();
    expect(sampleEvent('damage', 1)).toBeNull();
  });
});
