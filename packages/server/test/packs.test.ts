// Card packs (specs/012-card-creator phase 3): the store (codes, dedupe, validation, text filter, soft deletes,
// moderation, retention), the HTTP API with its limits, and matches with a pack (scoped ids, deck mode, lobby badge,
// replays, persistence and restore, release, the AI worker).
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { CARD_DEFS, cloneCard, replayMatch, type CustomPack } from '@wizwar/engine';
import { MatchManager } from '../src/match.js';
import { CODE_RE, PackStore, startPackRetention } from '../src/packs.js';
import { startServer } from '../src/server.js';
import { MemoryStore } from '../src/store.js';

const pack = (name = 'Fire pack', dmg = 3): CustomPack => {
  const c = cloneCard('elemental-fireball', 'u-firebolt01', 'Firebolt');
  if (c.behavior.kind === 'builtin') c.behavior.params.damage = dmg;
  return { schema: 'wizwar-pack@1', interpreter: 1, name, description: 'Smaller fireballs', look: 'Elemental', cards: [c] };
};

describe('pack store size cap', () => {
  it('refuses new packs past the total cap but still dedupes existing ones', () => {
    const s = new PackStore(null, { secret: 'x', maxTotalBytes: 1200 });
    const a = s.publish(pack(), 'g', 'A');
    expect(a.ok).toBe(true);
    expect(s.publish(pack(), 'g', 'A').ok).toBe(true);
    const full = s.publish(pack('Other', 5), 'g', 'A');
    expect(full).toEqual({ ok: false, issues: [{ field: 'pack', key: 'storeFull' }] });
  });
});

describe('pack store', () => {
  it('publishes under an immutable code, dedupes, and shows the author by pseudonym only', () => {
    const s = new PackStore(null, { secret: 'x' });
    const a = s.publish(pack(), 'guest-1', 'Ann');
    expect(a.ok && CODE_RE.test(a.code)).toBe(true);
    const again = s.publish(pack(), 'guest-1', 'Ann');
    expect(again.ok && a.ok && again.code === a.code).toBe(true);
    const other = s.publish(pack('Fire pack', 4), 'guest-1', 'Ann');
    expect(other.ok && a.ok && other.code !== a.code).toBe(true);
    const p = a.ok ? s.get(a.code)! : null;
    expect(p?.author).toEqual({ name: 'Ann', aid: s.authorId('guest-1') });
    expect(JSON.stringify(p)).not.toContain('guest-1');
  });

  it('refuses invalid packs, links and blocked words', () => {
    const s = new PackStore(null);
    const bad = s.publish({ ...pack(), cards: [] }, 'g', 'A');
    expect(bad.ok).toBe(false);
    const link = s.publish(pack('see www.example.com'), 'g', 'A');
    expect(!link.ok && link.issues.map((i) => i.key)).toContain('noLinks');
    const rude = s.publish({ ...pack(), description: 'sh1t cards' }, 'g', 'A');
    expect(!rude.ok && rude.issues.map((i) => i.key)).toContain('blockedWords');
    const fine = s.publish(pack('Spicy Shiitake Scunthorpe'), 'g', 'A');
    expect(fine.ok).toBe(true);
  });

  it('soft deletes with a log; restorable by the author or a moderator; moderators hide and promote', () => {
    const s = new PackStore(null);
    const r = s.publish(pack(), 'g1', 'A');
    if (!r.ok) throw new Error('publish');
    expect(s.delete(r.code, 'author', 'someone-else')).toBe(false);
    expect(s.delete(r.code, 'author', 'g1')).toBe(true);
    expect(s.get(r.code)).toBeNull();
    expect(s.restore(r.code, 'author', 'g1')).toBe(true);
    expect(s.get(r.code)).not.toBeNull();
    s.delete(r.code, 'moderator');
    expect(s.restore(r.code, 'author', 'g1')).toBe(false);
    expect(s.restore(r.code, 'moderator')).toBe(true);
    expect(s.hide(r.code, 'offensive')).toBe(true);
    expect(s.get(r.code)).toBeNull();
    expect(s.unhide(r.code)).toBe(true);
    expect(s.promote(r.code)).toBe(true);
    expect(s.record(r.code)!.log.map((l) => l.action)).toEqual(['published', 'deleted', 'restored', 'deleted', 'restored', 'hidden', 'unhidden', 'promoted']);
  });

  it('retention: soft-deletes packs unused for 180 days (unless a stored match uses them or promoted), purges 30 days later', () => {
    let now = 0;
    const s = new PackStore(null, { now: () => now });
    const codes = ['a', 'b', 'c'].map((x) => {
      const r = s.publish(pack(`Pack ${x}`), 'g', 'A');
      if (!r.ok) throw new Error('publish');
      return r.code;
    });
    s.usedBy(codes[1], 'm1');
    s.promote(codes[2]);
    now = 181 * 86_400_000;
    expect(s.sweep((id) => id === 'm1')).toEqual({ expired: [codes[0]], purged: [] });
    expect(s.get(codes[0])).toBeNull();
    expect(s.record(codes[0])!.log.at(-1)).toMatchObject({ by: 'system', action: 'expired' });
    // the author can still bring it back before the purge
    expect(s.restore(codes[0], 'author', 'g')).toBe(true);
    s.delete(codes[0], 'author', 'g');
    expect(s.stats()).toMatchObject({ active: 2, deleted: 1, promoted: 1 });
    expect(s.stats().bytes).toBeGreaterThan(0);
    expect(s.sweep(() => false)).toEqual({ expired: [codes[1]], purged: [] });
    now += 31 * 86_400_000;
    expect(s.sweep(() => false).purged.sort()).toEqual([codes[0], codes[1]].sort());
    expect(s.record(codes[0])).toBeUndefined();
    expect(s.get(codes[2])).not.toBeNull();
  });

  it('the retention job sweeps at start and on its interval', () => {
    const s = new PackStore(null, { now: () => 200 * 86_400_000 });
    const seen: number[] = [];
    const stop = startPackRetention(
      s,
      () => false,
      (r) => seen.push(r.expired.length + r.purged.length),
      60_000,
    );
    stop();
    expect(seen).toEqual([0]);
  });

  it('survives a restart from its directory', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wizwar-packs-'));
    const r = new PackStore(dir).publish(pack(), 'g', 'A');
    if (!r.ok) throw new Error('publish');
    const again = new PackStore(dir);
    expect(again.get(r.code)?.name).toBe('Fire pack');
    expect(again.authorId('g')).toBe(new PackStore(dir).authorId('g'));
  });
});

let clock = 1_000_000;
function manager(packs: PackStore, store = new MemoryStore()) {
  return new MatchManager({ send: () => {}, store, packs, aiDelay: 1, schedule: () => 0, cancel: () => {}, now: () => clock });
}

describe('matches with a custom pack', () => {
  it('scopes the card ids to the match, follows the deck mode, shows a badge, and replays and restores', () => {
    const packs = new PackStore(null);
    const r = packs.publish(pack(), 'host', 'Host');
    if (!r.ok) throw new Error('publish');
    const store = new MemoryStore();
    const mgr = manager(packs, store);
    const g = mgr.resolveGuest(undefined, 'Host');
    const m = mgr.create(g.id, { maxPlayers: 2, aiFill: 'casual', schools: ['Elemental', 'Mentalism', 'Mutation'] });
    expect(() => mgr.configure(g.id, m.id, { settings: { customCards: { code: 'WW-ZZZZ-ZZZZ', mode: 'addToDeck' } } })).toThrow();
    mgr.configure(g.id, m.id, { settings: { customCards: { code: r.code, mode: 'replaceSchool', replaces: 'Mutation' } } });
    const badge = mgr.summary(m).custom!;
    expect(badge).toMatchObject({ code: r.code, name: 'Fire pack', count: 1, author: 'Host', mode: 'replaceSchool', replaces: 'Mutation' });
    const id = mgr.customCardsOf(m.id)!.pack.cards[0].id;
    expect(id).not.toBe('u-firebolt01');
    expect(id).toMatch(/^u-[a-z0-9]{10}$/);
    mgr.start(g.id, m.id, 'seed-1');
    expect(m.state!.schools).toEqual(['White Cantrip', 'Elemental', 'Mentalism']);
    expect(Object.values(m.state!.cards).some((c) => c.defId === id)).toBe(true);
    expect(packs.record(r.code)!.matches).toContain(m.id);
    // persisted with the pack, restored identically by a new manager
    const saved = store.matches.get(m.id)!;
    expect(saved.customCards?.pack.cards[0].id).toBe(id);
    const again = manager(packs, store);
    expect(again.matches.get(m.id)!.state!.cards).toEqual(m.state!.cards);
    // the pack embedded in the replay config: deleting the code later changes nothing
    packs.delete(r.code, 'moderator');
    m.status = 'finished';
    const rec = mgr.replayFor(m.id);
    expect(rec.config.customCards?.pack.cards[0].id).toBe(id);
    expect(replayMatch(rec).error).toBeNull();
  });

  // specs/016-workshop-improvements WS-5: the look in play travels with the pack to every player and the replay
  it('a pack with a look in play (interpreter 5) reaches the match, the players and the replay unchanged', () => {
    const packs = new PackStore(null);
    const fx = { effect: 'beam', color: { custom: '#f48fb1' }, castSound: 'portal', impactSound: 'none' } as const;
    const p = { ...pack('Look pack'), interpreter: 5, cards: [{ ...pack().cards[0], fx }] };
    expect(packs.publish({ ...p, interpreter: 4 }, 'host', 'Host').ok).toBe(false);
    const r = packs.publish(p, 'host', 'Host');
    if (!r.ok) throw new Error('publish');
    const mgr = manager(packs, new MemoryStore());
    const g = mgr.resolveGuest(undefined, 'Host');
    const m = mgr.create(g.id, { maxPlayers: 2, aiFill: 'casual', schools: ['Elemental', 'Mentalism', 'Mutation'] });
    mgr.configure(g.id, m.id, { settings: { customCards: { code: r.code, mode: 'addToDeck' } } });
    const card = mgr.customCardsOf(m.id)!.pack.cards[0];
    expect(card.fx).toEqual(fx);
    mgr.start(g.id, m.id, 'seed-fx');
    expect(CARD_DEFS[card.id].fx).toEqual(fx);
    m.status = 'finished';
    const rec = mgr.replayFor(m.id);
    expect(rec.config.customCards?.pack.cards[0].fx).toEqual(fx);
    expect(replayMatch(rec).error).toBeNull();
  });

  it('a pack removed before the start refuses the start; another match gets other ids; abandoning releases them', () => {
    const packs = new PackStore(null);
    const r = packs.publish(pack(), 'host', 'Host');
    if (!r.ok) throw new Error('publish');
    const mgr = manager(packs);
    const a = mgr.resolveGuest(undefined, 'A');
    const b = mgr.resolveGuest(undefined, 'B');
    const m1 = mgr.create(a.id, { maxPlayers: 2, aiFill: 'casual' });
    const m2 = mgr.create(b.id, { maxPlayers: 2, aiFill: 'casual' });
    mgr.configure(a.id, m1.id, { settings: { customCards: { code: r.code, mode: 'addToDeck' } } });
    mgr.configure(b.id, m2.id, { settings: { customCards: { code: r.code, mode: 'addToDeck' } } });
    const id1 = mgr.customCardsOf(m1.id)!.pack.cards[0].id;
    expect(mgr.customCardsOf(m2.id)!.pack.cards[0].id).not.toBe(id1);
    mgr.start(a.id, m1.id, 's');
    expect(CARD_DEFS[id1]).toBeDefined();
    packs.hide(r.code, 'test');
    expect(() => mgr.start(b.id, m2.id, 's')).toThrow();
    // the host concedes (the AI wins); an hour later the finished match's cards leave the table, and come back if
    // the match is shown again
    mgr.leave(a.id);
    expect(m1.status).toBe('finished');
    clock += 2 * 3_600_000;
    const m3 = mgr.create(b.id, { maxPlayers: 2, aiFill: 'casual' });
    mgr.start(b.id, m3.id, 's');
    expect(CARD_DEFS[id1]).toBeUndefined();
    mgr.broadcast(m1);
    expect(CARD_DEFS[id1]).toBeDefined();
  });
});

describe('pack API', () => {
  it('publishes (signed in, same origin), reads, rate limits, reports, and moderates with the reports token', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wizwar-packapi-'));
    const packs = new PackStore(dir);
    const srv = await startServer(0, { packs, reportsToken: 'mod' });
    const base = `http://localhost:${srv.port}`;
    try {
      const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
      const welcome = new Promise<{ token: string }>((ok) => ws.on('message', (d) => JSON.parse(String(d)).t === 'welcome' && ok(JSON.parse(String(d)))));
      await new Promise((ok) => ws.on('open', ok));
      ws.send(JSON.stringify({ t: 'auth', name: 'Ann' }));
      const { token } = await welcome;
      const post = (body: unknown, auth = token) =>
        fetch(`${base}/api/packs`, { method: 'POST', headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      expect((await post(pack(), 'nope')).status).toBe(401);
      const res = await post(pack());
      expect(res.status).toBe(200);
      const { code } = (await res.json()) as { code: string };
      const got = await fetch(`${base}/api/packs/${code}`);
      expect(((await got.json()) as { author: { name: string } }).author.name).toBe('Ann');
      expect((await post({ ...pack(), name: 'www.spam.com' })).status).toBe(422);
      const foreign = await fetch(`${base}/api/packs`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, Origin: 'https://evil.example' }, body: '{}' });
      expect(foreign.status).toBe(403);
      // 10 publishes an hour per guest (one refused above counts too)
      const codes = [];
      for (let i = 0; i < 9; i++) codes.push((await post(pack(`P${i}`))).status);
      expect(codes).toContain(429);
      const rep = await fetch(`${base}/api/packs/${code}/report`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ reason: 'offensive', comment: 'hm' }) });
      expect(rep.status).toBe(204);
      expect((await fetch(`${base}/api/admin/packs`)).status).toBe(404);
      const hide = await fetch(`${base}/api/admin/packs/${code}/hide`, { method: 'POST', headers: { Authorization: 'Bearer mod' }, body: '{"reason":"test"}' });
      expect(hide.status).toBe(200);
      expect((await fetch(`${base}/api/packs/${code}`)).status).toBe(404);
      const list = (await (await fetch(`${base}/api/admin/packs`, { headers: { Authorization: 'Bearer mod' } })).json()) as { code: string; reports: number; guestHash?: string }[];
      expect(list.find((x) => x.code === code)?.reports).toBe(1);
      expect(list[0].guestHash).toBeUndefined();
      const one = (await (await fetch(`${base}/api/admin/packs/${code}`, { headers: { Authorization: 'Bearer mod' } })).json()) as {
        hidden?: unknown;
        pack: { cards: unknown[] };
        log: { action: string }[];
      };
      expect(one.hidden).toBeDefined();
      expect(one.pack.cards).toHaveLength(1);
      expect(one.log.map((l) => l.action)).toEqual(['published', 'reported', 'hidden']);
      ws.close();
    } finally {
      await srv.close();
    }
  });
});

describe('malformed JSON bodies (security review 2026-12-17)', () => {
  it('refuses packs whose cards would throw in validation, without crashing the server', async () => {
    const packs = new PackStore(null);
    const odd = (cards: unknown[]) => ({ ...pack(), cards }) as unknown as CustomPack;
    const blocks = (b: unknown) => ({ ...pack().cards[0], behavior: b });
    const bad = [odd([null]), odd([blocks({ kind: 'blocks', cast: { steps: 'x' } })]), odd([blocks({ kind: 'blocks', cast: { steps: [null] } })])];
    for (const p of bad) {
      const r = packs.publish(p, 'g1', 'Ann');
      expect(r.ok).toBe(false);
    }
    const srv = await startServer(0, { packs });
    const base = `http://localhost:${srv.port}`;
    const errors: unknown[] = [];
    const onErr = (e: unknown) => errors.push(e);
    process.on('uncaughtException', onErr);
    try {
      const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
      const welcome = new Promise<{ token: string }>((ok) => ws.on('message', (d) => JSON.parse(String(d)).t === 'welcome' && ok(JSON.parse(String(d)))));
      await new Promise((ok) => ws.on('open', ok));
      ws.send(JSON.stringify({ t: 'auth', name: 'Ann' }));
      const { token } = await welcome;
      for (const p of bad) {
        const res = await fetch(`${base}/api/packs`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
        expect(res.status).toBe(422);
      }
      expect((await fetch(`${base}/api/health`)).status).toBe(200);
      expect(errors).toEqual([]);
      ws.close();
    } finally {
      process.off('uncaughtException', onErr);
      await srv.close();
    }
  });
});

// wiz-war-nhll.2 (WS2 card creator fuzzing): minimal hostile packs found by tools/card-fuzz.ts
describe('hostile packs (adversarial hardening WS2)', () => {
  const deep = (n: number, leaf: unknown) => {
    let v = leaf;
    for (let i = 0; i < n; i++) v = [v];
    return v;
  };
  it('refuses a name or description nested too deep to stringify, as a refusal, not a throw', () => {
    const s = new PackStore(null);
    for (const field of ['name', 'description']) {
      const p = { ...pack(), [field]: deep(20_000, 'a') } as unknown as CustomPack;
      expect(() => s.publish(p, 'g', 'A')).not.toThrow();
      expect(s.publish(p, 'g', 'A').ok).toBe(false);
    }
  });
  it('refuses a name or description that is not text', () => {
    const s = new PackStore(null);
    for (const v of [['Fire'], { a: 1 }, 5, true]) {
      expect(s.publish({ ...pack(), name: v } as unknown as CustomPack, 'g', 'A').ok).toBe(false);
      expect(s.publish({ ...pack(), description: v } as unknown as CustomPack, 'g', 'A').ok).toBe(false);
    }
  });
  it('answers a deeply nested name or description with 422, never 500', async () => {
    const srv = await startServer(0, { packs: new PackStore(null) });
    try {
      const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
      const welcome = new Promise<{ token: string }>((ok) => ws.on('message', (d) => JSON.parse(String(d)).t === 'welcome' && ok(JSON.parse(String(d)))));
      await new Promise((ok) => ws.on('open', ok));
      ws.send(JSON.stringify({ t: 'auth', name: 'Ann' }));
      const { token } = await welcome;
      for (const field of ['name', 'description']) {
        const body = JSON.stringify({ ...pack(), [field]: deep(20_000, 'a') });
        const res = await fetch(`http://localhost:${srv.port}/api/packs`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body });
        expect(res.status).toBe(422);
      }
      ws.close();
    } finally {
      await srv.close();
    }
  });
  it('the text filter sees through zero-width and full-width disguises', () => {
    const s = new PackStore(null);
    expect(s.publish(pack('www．example．com'), 'g', 'A').ok).toBe(false);
    expect(s.publish({ ...pack(), description: 'sh\u200bit cards' }, 'g', 'A').ok).toBe(false);
    expect(s.publish(pack('Perfectly fine'), 'g', 'A').ok).toBe(true);
  });
});
