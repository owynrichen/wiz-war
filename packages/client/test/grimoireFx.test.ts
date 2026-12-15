import { describe, expect, it } from 'vitest';
import { newGame, viewFor, type GameEvent, type Target } from '@wizwar/engine';
import { fxFor } from '../src/Board3D';
import { spells2dFor } from '../src/Fx2D';
import { targetSquare } from '../src/Board';
import { effectCues, soundsFor } from '../src/sfx';
import { sampleEvent, sampleView } from '../src/libraryFx2d';
import { cardSlug, GRIMOIRE_GOLD, GRIMOIRE_OLIVE, SPELL_EFFECTS, spellCues } from '../src/spellFxData';
import { GRIMOIRE_2D } from '../src/Fx2DGrimoire';

const view = () => ({
  ...viewFor(
    newGame({
      seed: 1,
      side: 'A',
      players: [
        { id: 'p0', name: 'A' },
        { id: 'p1', name: 'B' },
      ],
    }),
    'p0',
  ),
  schools: ['Grimoire'],
});
const cast = (defId: string, target: Target = { kind: 'none' }, type = 'cast', extra: Record<string, unknown> = {}): GameEvent => ({
  seq: 1,
  turn: 1,
  type,
  playerId: 'p0',
  text: '',
  data: { defId, target, ...extra },
});
const foe: Target = { kind: 'wizard', playerId: 'p1' };
const effects = (v: ReturnType<typeof view>, ev: GameEvent) => (spellCues(v, ev) ?? []).map((c) => c.effect);

describe('Classic Grimoire bespoke effects (wiz-war-420k.18)', () => {
  it('plays each card its own effect, no longer a borrowed one', () => {
    const v = view();
    expect(effects(v, cast('grimoire-wall-of-water'))).toEqual(['cast', 'wave-ring']);
    expect(effects(v, cast('grimoire-wall-of-shadow', { kind: 'edge', key: 'v:3,2' }))).toEqual(['cast', 'shadow-veil']);
    expect(effects(v, cast('grimoire-remove-lock', { kind: 'edge', key: 'v:3,2' }))).toEqual(['cast', 'hasp-decal']);
    expect(effects(v, cast('grimoire-drag', foe))).toEqual(['cast', 'spectral-chain']);
    expect(effects(v, cast('grimoire-reflection', { kind: 'none' }, 'counter', { against: 'p1' }))).toEqual(['cast', 'mirror-flash']);
    expect(effects(v, cast('grimoire-ugly'))).toEqual(['cast', 'face-flash']);
    expect(effects(v, cast('grimoire-power-run'))).toEqual(['cast', 'speed-trail']);
    expect(effects(v, cast('grimoire-teleport-foe', foe))).toEqual(['cast', 'foe-tint']);
    // the resolving ones only cast at the cast and play when they resolve
    for (const c of ['grimoire-swap-sectors', 'grimoire-trade-lairs', 'grimoire-abolish-portals', 'grimoire-renew-portals']) expect(effects(v, cast(c, { kind: 'none' })), c).toEqual(['cast']);
  });
  it('plays each card its approved sfx-grimoire sound once, where and when its effect lands', () => {
    const v = view();
    const base = { seq: 2, turn: 1, playerId: 'p0', text: '' };
    expect(effectCues(v, { ...base, type: 'tradeLairs', data: { with: 'p1' } }).map((c) => c.id)).toEqual(['lair-whoosh']);
    expect(effectCues(v, { ...base, type: 'global', msg: { key: 'grimoire.renew.log' } }).map((c) => c.id)).toEqual(['portal-chime']);
    const own = { 'grimoire-wall-of-water': 'wave-crash', 'grimoire-ugly': 'ugly-shriek', 'grimoire-power-run': 'power-run', 'grimoire-drag': 'chain-rattle' };
    for (const [c, id] of Object.entries(own)) {
      expect(
        effectCues(v, cast(c, foe)).map((x) => x.id),
        c,
      ).toContain(id);
      expect(
        soundsFor(v, cast(c, foe), 'p0').map((x) => x.id),
        c,
      ).not.toContain(id);
    }
  });
  it('slides sectors, swirls lairs and runs a band along each portal marker of a seam', () => {
    const v = view();
    const base = { seq: 2, turn: 1, playerId: 'p0', text: '' };
    expect(spellCues(v, { ...base, type: 'swapSectors', data: { a: 0, b: 1 } })).toMatchObject([{ effect: 'sector-slide', at: { sector: 0 }, to: { sector: 1 } }]);
    expect(spellCues(v, { ...base, type: 'tradeLairs', data: { with: 'p1' } })).toMatchObject([{ effect: 'lair-swirl', at: { player: 'p0' }, to: { player: 'p1' } }]);
    const close = spellCues(v, { ...base, type: 'global', data: { seam: 'we' } })!;
    expect(close.length).toBeGreaterThan(0);
    expect(close.every((c) => c.effect === 'seam-close' && c.dir)).toBe(true);
    const open = spellCues(v, { ...base, type: 'global', msg: { key: 'grimoire.renew.log' } })!;
    expect(open.length).toBeGreaterThanOrEqual(close.length);
    expect(open.every((c) => c.effect === 'seam-open')).toBe(true);
    // other global events stay silent
    expect(spellCues(v, { ...base, type: 'global', msg: { key: 'other' } })).toBeNull();
  });
  it('puts the band on the board edge in 3D and 2D, and sounds once per seam', () => {
    const v = view();
    const ev: GameEvent = { seq: 2, turn: 1, playerId: 'p0', text: '', type: 'global', data: { seam: 'we' } };
    const fx3 = fxFor(v, ev, () => 1).filter((f) => f.kind === 'spell');
    expect(fx3.length).toBeGreaterThan(0);
    expect(fx3[0]).toMatchObject({ effect: 'seam-close', yaw: Math.PI / 2 });
    const signs = spells2dFor(v, ev, (t) => targetSquare(v, t));
    expect(signs.length).toBe(fx3.length);
    expect(signs[0]).toMatchObject({ shape: 'band', dir: expect.any(String) });
    expect(effectCues(v, ev).map((c) => c.id)).toEqual(['seam-slam']);
  });
  it('draws a 2D shape for each, two-point ones between the wizards', () => {
    const v = view();
    const ts = (t: Target) => targetSquare(v, t);
    expect(spells2dFor(v, cast('grimoire-drag', foe), ts).map((s) => s.shape)).toEqual(['runes', 'chain']);
    expect(spells2dFor(v, cast('grimoire-wall-of-shadow', { kind: 'edge', key: 'h:3,2' }), ts)[1]).toMatchObject({ shape: 'veil', horiz: true });
    expect(spells2dFor(v, cast('grimoire-wall-of-shadow', { kind: 'edge', key: 'v:3,2' }), ts)[1]).toMatchObject({ shape: 'veil', horiz: false });
    for (const e of [
      'sector-slide',
      'lair-swirl',
      'seam-close',
      'seam-open',
      'wave-ring',
      'shadow-veil',
      'hasp-decal',
      'spectral-chain',
      'mirror-flash',
      'face-flash',
      'speed-trail',
      'foe-tint',
    ] as const)
      expect(GRIMOIRE_2D[e]).toBeDefined();
  });
  it('plays each on the Library sample board', () => {
    const v = sampleView();
    const ts = (t: Target) => targetSquare(v, t);
    for (const id of ['sector-slide', 'lair-swirl', 'seam-close', 'seam-open', 'wave-ring', 'shadow-veil', 'hasp-decal', 'spectral-chain', 'mirror-flash', 'face-flash', 'speed-trail', 'foe-tint']) {
      const ev = sampleEvent(id, 1);
      expect(ev, id).not.toBeNull();
      const shapes = spells2dFor(v, ev!, ts).map((s) => s.effect);
      expect(shapes, id).toContain(id);
    }
  });
  it('lists the Grimoire cards under their own effects only', () => {
    const own = ['swap-sectors', 'trade-lairs', 'abolish-portals', 'renew-portals', 'wall-of-water', 'wall-of-shadow', 'remove-lock', 'drag', 'reflection', 'ugly', 'power-run', 'teleport-foe'];
    for (const c of own)
      expect(
        SPELL_EFFECTS.filter((e) => e.cards.includes(cardSlug(`grimoire-${c}`))),
        c,
      ).toHaveLength(1);
    expect(SPELL_EFFECTS.find((e) => e.id === 'flood')!.cards).not.toContain('wall-of-water');
    expect([GRIMOIRE_OLIVE, GRIMOIRE_GOLD]).toEqual(['#6b6a2e', '#e8d48a']);
  });
});
