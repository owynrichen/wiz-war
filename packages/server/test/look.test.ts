import { describe, expect, it } from 'vitest';
import { defaultLook, type WizardLook } from '@wizwar/engine';
import { MatchManager, type ServerMessage } from '../src/match.js';
import { MemoryStore } from '../src/store.js';

const LOOK: WizardLook = { body: 'female', hat: 'mushroom', robe: 'cloak', prop: 'lantern' };

function mgr(store = new MemoryStore()) {
  const inbox = new Map<string, ServerMessage[]>();
  const m = new MatchManager({ send: (g, msg) => inbox.set(g, [...(inbox.get(g) ?? []), msg]), aiDelay: 10, schedule: () => 0, cancel: () => {}, store });
  const last = (g: string, t: string) => [...(inbox.get(g) ?? [])].reverse().find((x) => x.t === t) as any;
  return { m, last, store };
}

describe('wizard looks on the server (spec 002, US1)', () => {
  it('welcomes a guest with their default look until they choose', () => {
    const { m, last } = mgr();
    const g = m.resolveGuest(undefined, 'Ann');
    m.greet(g);
    expect(last(g.id, 'welcome').look).toEqual(defaultLook(g.id));
    expect(last(g.id, 'welcome').lookChosen).toBe(false);
  });

  it('saves a valid look, re-sends welcome, and keeps it across a restart', () => {
    const { m, last, store } = mgr();
    const g = m.resolveGuest(undefined, 'Ann');
    m.setLook(g.id, LOOK);
    expect(last(g.id, 'welcome').look).toEqual(LOOK);
    expect(last(g.id, 'welcome').lookChosen).toBe(true);
    const again = mgr(store);
    const back = again.m.resolveGuest(g.token, 'Ann');
    expect(back.id).toBe(g.id);
    expect(back.look).toEqual(LOOK);
  });

  it('rejects unknown options and keeps the previous look', () => {
    const { m } = mgr();
    const g = m.resolveGuest(undefined, 'Ann');
    m.setLook(g.id, LOOK);
    for (const bad of [{ ...LOOK, hat: 'crown' }, { ...LOOK, extra: 1 }, 'female', null, { body: 'male' }])
      expect(() => m.setLook(g.id, bad)).toThrow(/appearance/i);
    expect(m.guests.get(g.id)!.look).toEqual(LOOK);
  });
});
