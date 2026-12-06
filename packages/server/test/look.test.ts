import { describe, expect, it } from 'vitest';
import { defaultChest, defaultLook, TREASURE_STYLES, type WizardLook } from '@wizwar/engine';
import { MatchManager, type ServerMessage } from '../src/match.js';
import { MemoryStore } from '../src/store.js';

const LOOK: WizardLook = { body: 'female', hat: 'mushroom', robe: 'cloak', prop: 'lantern', chest: 'runic' };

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
    for (const bad of [{ ...LOOK, hat: 'crown' }, { ...LOOK, extra: 1 }, 'female', null, { body: 'male' }]) expect(() => m.setLook(g.id, bad)).toThrow(/appearance/i);
    expect(m.guests.get(g.id)!.look).toEqual(LOOK);
  });
});

describe('wizard looks in matches (spec 002, US2)', () => {
  const OTHER: WizardLook = { body: 'male', hat: 'floppy', robe: 'belted', prop: 'book', chest: 'hoard' };
  function started() {
    const env = mgr();
    const a = env.m.resolveGuest(undefined, 'Ann');
    const b = env.m.resolveGuest(undefined, 'Bo');
    env.m.setLook(a.id, LOOK);
    const match = env.m.create(a.id, { maxPlayers: 3, aiFill: 'tactical' });
    env.m.join(b.id, match.id);
    return { ...env, a, b, match };
  }

  it('copies each player look onto their seat, and gives AI seats a stable look', () => {
    const { m, a, b, match } = started();
    const seats = m.summary(match, a.id).seats as any[];
    expect(seats[0].look).toEqual(LOOK);
    expect(seats[1].look).toEqual(defaultLook(b.id));
    expect(seats[0].guestId).toBe(a.id);
  });

  it('fixes the looks into the match at start, for every viewer', () => {
    const { m, a, b, match, last } = started();
    m.start(a.id, match.id, 'seed-1');
    for (const g of [a, b]) {
      const players = last(g.id, 'state').view.players;
      expect(players[0].look).toEqual(LOOK);
      expect(players[1].look).toEqual(defaultLook(b.id));
      expect(players[2].look).toBeDefined(); // the AI filled seat
    }
    const ai = last(a.id, 'state').view.players[2].look;
    expect(last(b.id, 'state').view.players[2].look).toEqual(ai);
  });

  it('keeps the start-of-match look when a player changes theirs mid-match', () => {
    const { m, a, match, last } = started();
    m.start(a.id, match.id, 'seed-1');
    m.setLook(a.id, OTHER);
    expect(m.matches.get(match.id)!.state!.players[0].look).toEqual(LOOK);
    expect((m.summary(match).seats as any[])[0].look).toEqual(LOOK);
    expect(last(a.id, 'welcome').look).toEqual(OTHER);
  });

  it('records the looks in the match config, so replays show them', () => {
    const { m, a, match } = started();
    m.start(a.id, match.id, 'seed-1');
    const cfg = m.matches.get(match.id)!.state!.config;
    expect(cfg.players.map((p) => p.look?.hat)).toEqual([LOOK.hat, expect.any(String), expect.any(String)]);
  });
});

describe('treasure chest styles (wiz-war-8ew.5.2)', () => {
  const BASE = { body: 'female', hat: 'mushroom', robe: 'cloak', prop: 'lantern' };

  it('saves a chosen chest style on the profile and rejects unknown ones', () => {
    const { m, last, store } = mgr();
    const g = m.resolveGuest(undefined, 'Ann');
    m.setLook(g.id, { ...BASE, chest: 'strongbox' });
    expect(last(g.id, 'welcome').look.chest).toBe('strongbox');
    expect(() => m.setLook(g.id, { ...BASE, chest: 'barrel' })).toThrow(/appearance/i);
    expect(mgr(store).m.resolveGuest(g.token, 'Ann').look?.chest).toBe('strongbox');
  });

  it('fills in the default style for profiles saved before styles existed', () => {
    const { m, last } = mgr();
    const g = m.resolveGuest(undefined, 'Ann');
    m.setLook(g.id, BASE);
    expect(last(g.id, 'welcome').look.chest).toBe(defaultChest(g.id));
  });

  it('fixes each style into the match config, with a stable style per AI seat', () => {
    const run = () => {
      const { m, last } = mgr();
      const a = m.resolveGuest(undefined, 'Ann');
      m.setLook(a.id, { ...BASE, chest: 'gilded' });
      const match = m.create(a.id, { maxPlayers: 3, aiFill: 'tactical' });
      m.start(a.id, match.id, 'seed-1');
      m.setLook(a.id, { ...BASE, chest: 'hoard' });
      return { cfg: m.matches.get(match.id)!.state!.config, view: last(a.id, 'state').view, matchId: match.id };
    };
    const one = run();
    expect(one.cfg.players[0].look?.chest).toBe('gilded');
    expect(one.view.players[0].look.chest).toBe('gilded');
    expect(one.cfg.players[1].look?.chest).toBe(defaultChest(`${one.matchId}:1`));
    for (const p of one.cfg.players) expect(TREASURE_STYLES).toContain(p.look?.chest);
  });
});

describe('changing looks in the waiting room (spec 002, US4)', () => {
  it('updates the seat and tells everyone in the room', () => {
    const env = mgr();
    const a = env.m.resolveGuest(undefined, 'Ann');
    const b = env.m.resolveGuest(undefined, 'Bo');
    const match = env.m.create(a.id, { maxPlayers: 2, aiFill: null });
    env.m.join(b.id, match.id);
    const NEW: WizardLook = { body: 'male', hat: 'pointed', robe: 'long', prop: 'flame', chest: 'gilded' };
    env.m.setLook(b.id, NEW);
    expect((env.last(a.id, 'match').match.seats as any[])[1].look).toEqual(NEW);
    expect((env.last(b.id, 'match').match.seats as any[])[1].look).toEqual(NEW);
  });
});

describe('interface language on the profile (specs/005 FR-005)', () => {
  it('saves a language, welcomes with it, and keeps it across a restart', () => {
    const { m, last, store } = mgr();
    const g = m.resolveGuest(undefined, 'Ann');
    m.greet(g);
    expect(last(g.id, 'welcome').lang).toBeNull();
    m.setLang(g.id, 'pseudo-rtl');
    const again = mgr(store);
    const back = again.m.resolveGuest(g.token, 'Ann');
    again.m.greet(back);
    expect(again.last(back.id, 'welcome').lang).toBe('pseudo-rtl');
  });

  it('rejects tags that are not languages', () => {
    const { m } = mgr();
    const g = m.resolveGuest(undefined, 'Ann');
    for (const bad of ['<script>', 'english please', '', 42, null, 'x'.repeat(40)]) expect(() => m.setLang(g.id, bad)).toThrow();
    m.setLang(g.id, 'pt-BR');
  });
});
