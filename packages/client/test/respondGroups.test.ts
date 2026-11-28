import type { LegalAction } from '@wizwar/engine';
import { describe, expect, it } from 'vitest';
import { energyOptions, filterByEnergy, groupCounters } from '../src/interaction';

const counter = (cardId: string, target: any, energyCardIds: string[] = []): LegalAction => ({
  action: { type: 'respond', cardId, target, energyCardIds },
  label: `${cardId}`,
  kind: 'counter',
  cardId,
});

describe('groupCounters', () => {
  const pass: LegalAction = { action: { type: 'respond', cardId: null }, label: 'Pass', kind: 'pass' };
  const t1 = { kind: 'effect', effectId: 'e1' } as any;
  const t2 = { kind: 'effect', effectId: 'e2' } as any;
  const acts = [pass, counter('c1', t1), counter('c1', t1, ['en1']), counter('c1', t2), counter('c1', t2, ['en1']), counter('c2', t1)];

  it('groups by card, then by target, ignoring pass', () => {
    const g = groupCounters(acts);
    expect(g.map((x) => x.cardId)).toEqual(['c1', 'c2']);
    expect(g[0].actions).toHaveLength(4);
    expect(g[0].variants).toHaveLength(2);
    expect(g[0].variants[0].actions).toHaveLength(2);
    expect(g[1].variants).toHaveLength(1);
  });

  it('lets energy be chosen per variant', () => {
    const v = groupCounters(acts)[0].variants[1];
    const keys = energyOptions(v.actions, (c) => c.toUpperCase(), 'none');
    expect([...keys.values()]).toEqual(['none', 'EN1']);
    expect(filterByEnergy(v.actions, 'en1')[0].action).toMatchObject({ target: t2, energyCardIds: ['en1'] });
  });
});
