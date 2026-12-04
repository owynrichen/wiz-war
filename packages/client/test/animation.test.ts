import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { newGame, viewFor, type GameEvent } from '@wizwar/engine';
import { CLIPS, clipForEvent, FALLBACK, OPTIONAL, resolveClip, type Clip } from '../src/animation';

const view = () =>
  viewFor(
    newGame({
      seed: 1,
      side: 'A',
      players: [
        { id: 'p0', name: 'A' },
        { id: 'p1', name: 'B' },
      ],
    }),
    'p0',
  );
const ev = (type: string, data?: Record<string, unknown>, text = '', playerId = 'p0'): GameEvent => ({ seq: 1, turn: 1, type, playerId, text, data });

describe('wizard animation states', () => {
  it('match data/art/clips.json, which the model checker uses', () => {
    const json = JSON.parse(readFileSync(join(__dirname, '../../../data/art/clips.json'), 'utf8'));
    expect([...CLIPS]).toEqual(json.clips);
    expect(OPTIONAL).toEqual(json.optional);
  });

  it('every fallback chain ends at idle without loops', () => {
    for (const c of CLIPS) {
      const seen = new Set<Clip>();
      let cur: Clip | undefined = c;
      while (cur && cur !== 'idle') {
        expect(seen.has(cur), `loop at ${c}`).toBe(false);
        seen.add(cur);
        cur = FALLBACK[cur] ?? 'idle';
      }
    }
    expect(resolveClip(['idle', 'punch'], 'kick')).toBe('punch');
    expect(resolveClip(['idle', 'cast'], 'counterspell')).toBe('cast');
    expect(resolveClip(['idle'], 'death')).toBe('idle');
    expect(resolveClip(['walk', 'walk-carrying'], 'walk-carrying')).toBe('walk-carrying');
  });

  it('maps game events to clips', () => {
    const v = view();
    expect(clipForEvent(v, ev('punch'))).toEqual({ playerId: 'p0', clip: 'punch' });
    expect(clipForEvent(v, ev('cast', { defId: 'elemental-fireball', target: { kind: 'wizard', playerId: 'p1' } }))?.clip).toBe('cast-target');
    expect(clipForEvent(v, ev('cast', { defId: 'elemental-flood', target: { kind: 'none' } }))?.clip).toBe('cast');
    expect(clipForEvent(v, ev('cast', { defId: 'cantrip-dispel', target: { kind: 'none' } }))?.clip).toBe('dispel');
    expect(clipForEvent(v, ev('use', { defId: 'thaumaturgy-wizardblade' }))?.clip).toBe('weapon-attack');
    expect(clipForEvent(v, ev('use', { defId: 'cantrip-large-rock' }))?.clip).toBe('throw');
    expect(clipForEvent(v, ev('door', undefined, 'A holds the door open.'))?.clip).toBe('open-door');
    expect(clipForEvent(v, ev('door', undefined, 'A lets the door swing shut.'))?.clip).toBe('close-door');
    expect(clipForEvent(v, ev('door', { key: 'v1,1', action: 'hold' }))?.clip).toBe('open-door');
    expect(clipForEvent(v, ev('door', { key: 'v1,1', action: 'release' }))?.clip).toBe('close-door');
    expect(clipForEvent(v, ev('door', { key: 'v1,1', action: 'pass', from: { x: 0, y: 0 } }))).toBeNull();
    expect(clipForEvent(v, ev('damage', { amount: 2 }, '', 'p1'))).toEqual({ playerId: 'p1', clip: 'hit' });
    expect(clipForEvent(v, ev('damage', { amount: 5 }, '', 'p1'))?.clip).toBe('hit-heavy');
    expect(clipForEvent(v, ev('evade', undefined, 'A teleports out of sight!'))?.clip).toBe('teleport-out');
    expect(clipForEvent(v, ev('death', undefined, '', 'p1'))?.clip).toBe('death');
    expect(clipForEvent(v, ev('move'))).toBeNull();
    expect(clipForEvent(v, ev('punch', undefined, '', 'nobody'))).toBeNull();
  });

  it('plays counterspell for counter cards', async () => {
    const { ALL_CARDS } = await import('@wizwar/engine');
    const counter = ALL_CARDS.find((c) => c.type === 'counter')!;
    expect(clipForEvent(view(), ev('cast', { defId: counter.id, target: { kind: 'none' } }))?.clip).toBe(counter.id.endsWith('dispel') ? 'dispel' : 'counterspell');
  });
});
