import { describe, expect, it } from 'vitest';
import { CARD_DEFS, newGame, viewFor, type GameEvent } from '@wizwar/engine';
import { fxFor } from '../src/Board3D';

const view = () => {
  const s = newGame({
    seed: 1,
    side: 'A',
    players: [
      { id: 'p0', name: 'A' },
      { id: 'p1', name: 'B' },
    ],
  });
  return viewFor(s, 'p0');
};
const cast = (defId: string, target: unknown): GameEvent => ({ seq: 1, turn: 1, type: 'cast', playerId: 'p0', text: '', data: { defId, target } });

describe('3D spell effects', () => {
  let n = 0;
  const next = () => ++n;
  it('matches school-prefixed card ids to their effects', () => {
    const v = view();
    expect(fxFor(v, cast('elemental-fireball', { kind: 'wizard', playerId: 'p1' }), next)[0]).toMatchObject({ kind: 'fireball' }); // the painted fireball (wiz-war-txh.1); the old bolt plays only without its assets
    // the painted projectiles (wiz-war-txh.2)
    for (const [card, effect] of [
      ['elemental-waterbolt', 'waterbolt'],
      ['elemental-lightning-bolt', 'lightning-bolt'],
      ['elemental-fire-darts', 'fire-darts'],
      ['cantrip-zot', 'zot'],
      ['mentalism-mental-force', 'mental-force'],
      ['alchemy-acid-bath', 'acid-bath'],
    ])
      expect(fxFor(v, cast(card, { kind: 'wizard', playerId: 'p1' }), next)).toMatchObject([
        { kind: 'projectile', effect },
        { kind: 'spell', effect: 'cast' },
      ]);
    expect(fxFor(v, cast('mentalism-psychic-storm', { kind: 'none' }), next)[1]).toMatchObject({ kind: 'spell', effect: 'psychic-storm' });
  });
  it('erupts walls of earth and smashed walls at their edge; floods and fogs sweep the board', () => {
    const v = view();
    expect(fxFor(v, cast('conjuring-wall-of-earth', { kind: 'edge', key: 'h:3,4' }), next)[0]).toMatchObject({ kind: 'erupt', at: [3.5, 0.05, 4] });
    expect(fxFor(v, cast('cantrip-destroy-wall', { kind: 'edge', key: 'v:2,1' }), next)[0]).toMatchObject({ kind: 'erupt' });
    expect(fxFor(v, cast('elemental-flood', { kind: 'none' }), next)[1]).toMatchObject({ kind: 'spell', effect: 'flood' });
  });
  it('shows damage numbers and ignores events without effects', () => {
    const v = view();
    expect(fxFor(v, { seq: 2, turn: 1, type: 'damage', playerId: 'p1', text: '', data: { amount: 3 } }, next)[1]).toMatchObject({ kind: 'number', text: '−3' });
    expect(fxFor(v, { seq: 3, turn: 1, type: 'move', playerId: 'p1', text: '' }, next)).toEqual([]);
  });
});

describe('feedback effects (wiz-war-txh.7)', () => {
  let n = 0;
  const next = () => ++n;
  const ev = (type: string, data?: Record<string, unknown>, playerId = 'p1'): GameEvent => ({ seq: 5, turn: 1, type, playerId, text: '', data });
  const kinds = (fx: { kind: string; style?: string }[]) => fx.map((f) => (f.kind === 'burst' ? `burst:${f.style}` : f.kind));
  it('maps game events to their feedback', () => {
    const v = view();
    expect(kinds(fxFor(v, ev('damage', { amount: 2 }), next))).toEqual(['burst:sparks', 'number']);
    const heal = fxFor(v, ev('heal', { amount: 2 }), next);
    expect(kinds(heal)).toEqual(['burst:sparkles', 'number']);
    expect(heal[1]).toMatchObject({ text: '+2', color: '#69f0ae' });
    expect(kinds(fxFor(v, ev('death'), next))).toEqual(['burst:wisp']);
    expect(kinds(fxFor(v, ev('stun'), next))).toEqual(['burst:stars']);
    expect(kinds(fxFor(v, ev('evade'), next))).toEqual(['burst:deflect']);
    expect(kinds(fxFor(v, ev('block'), next))).toEqual(['burst:deflect']);
    expect(kinds(fxFor(v, ev('use', { defId: 'thaumaturgy-master-key' }), next))).toEqual(['burst:pulse']);
    // the Large Rock has its own lob (played on use), so its throw adds nothing
    expect(kinds(fxFor(v, ev('throw', { defId: 'cantrip-large-rock', target: { kind: 'wizard', playerId: 'p0' } }), next))).toEqual([]);
    expect(kinds(fxFor(v, ev('trap', { real: true }), next))).toEqual(['burst:burst', 'burst:smoke']);
    expect(fxFor(v, ev('trap', { real: false }), next)).toEqual([]);
  });
  it('teleports implode at the start and burst at the destination', () => {
    const fx = fxFor(view(), ev('move', { teleport: true, from: { x: 1, y: 1 }, to: { x: 5, y: 6 } }), next);
    expect(fx).toMatchObject([
      { style: 'implode', at: [1.5, 0.45, 1.5] },
      { style: 'burst', at: [5.5, 0.45, 6.5] },
    ]);
  });
  it('colours transforms, item use and other spells by school, including Alchemy and Cantrip', () => {
    const v = view();
    expect(fxFor(v, ev('transform', { defId: 'mutation-golem-form' }), next)[0]).toMatchObject({ color: '#7cd67c' });
    expect(fxFor(v, ev('use', { defId: 'alchemy-lifestone' }), next)[0]).toMatchObject({ color: '#3ddc84' });
    const ring = (defId: string) => fxFor(v, { ...cast(defId, { kind: 'none' }) }, next)[0];
    const alch = Object.keys(CARD_DEFS).find((id) => CARD_DEFS[id].school === 'Alchemy' && CARD_DEFS[id].type !== 'item' && !id.includes('wall'))!;
    expect((ring(alch) as { color: string }).color).toBe('#4dd0b0');
  });
});

describe('camera smoothing', () => {
  it('eases in, never overshoots, respects the speed cap and settles', async () => {
    const THREE = await import('three');
    const { smoothDamp } = await import('../src/Board3D');
    const cur = new THREE.Vector3(0, 0, 0);
    const to = new THREE.Vector3(10, 0, 0);
    const v = new THREE.Vector3();
    const steps: number[] = [];
    for (let i = 0; i < 200; i++) {
      const x = cur.x;
      smoothDamp(cur, to, v, 0.35, 7, 1 / 60);
      steps.push(cur.x - x);
      expect(cur.x).toBeLessThanOrEqual(10);
    }
    expect(steps[0]).toBeLessThan(steps[5]); // no instant full-speed start
    expect(Math.max(...steps)).toBeLessThanOrEqual(7 / 60 + 1e-6);
    // consecutive steps change gradually (no jerks)
    for (let i = 1; i < steps.length; i++) expect(Math.abs(steps[i] - steps[i - 1])).toBeLessThan(0.02);
    expect(10 - cur.x).toBeLessThan(0.05);
  });
});
