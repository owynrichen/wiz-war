// Cross-version restore (docs/architecture/change-safety.md, G6/G23): matches and replays saved in today's formats
// must restore to the identical game state with the current engine. If this fails, a rules change alters saved
// games: bump RULES_VERSION and decide how to handle in-flight matches before regenerating the fixtures.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isReplayRecord, replayMatch, RULES_VERSION, type ReplayRecord } from '@wizwar/engine';
import { MatchManager } from '../src/match.js';
import { FileStore, MemoryStore, migrateStoredMatch, STORE_VERSION, type StoredMatch } from '../src/store.js';
import { digestOf, midGameFeatures } from './fixtures/stored/digest.js';

const dir = join(__dirname, 'fixtures', 'stored');
const fixture = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const expected = fixture('expected.json');
const expectedMc = fixture('expected-expansions.json');
const expectedBf = fixture('expected-bestial.json');
const expectedBf2 = fixture('expected-bestial-2.json');

const restore = (store: FileStore | MemoryStore) => new MatchManager({ send: () => {}, store, schedule: () => 0, cancel: () => {} });

function fileStoreWith(files: Record<string, unknown>) {
  const d = mkdtempSync(join(tmpdir(), 'wizwar-compat-'));
  mkdirSync(join(d, 'matches'));
  for (const [name, data] of Object.entries(files)) writeFileSync(join(d, 'matches', name), JSON.stringify(data));
  return d;
}

describe('cross-version restore', () => {
  for (const f of ['match-v1.json', 'match-v2.json']) {
    it(`restores ${f} identically through the file store`, () => {
      const rec = fixture(f);
      const d = fileStoreWith({ [`${rec.id}.json`]: { ...rec, updatedAt: Date.now() } });
      const m = restore(new FileStore(d));
      expect(m.restoreOutcome).toEqual({ restored: 1, failed: 0, quarantined: 0 });
      const match = m.matches.get(rec.id)!;
      expect(match.actions).toHaveLength(expected.match.actions);
      expect(digestOf(match.state!)).toBe(expected.match.digest);
    });
  }

  it('restores a match hosted with a custom card pack (scoped card ids in the stored record)', () => {
    const rec = fixture('match-custom.json') as StoredMatch;
    expect(rec.customCards?.pack.cards[0].id).toMatch(/^u-[a-z0-9]{10}$/);
    const d = fileStoreWith({ [`${rec.id}.json`]: { ...rec, updatedAt: Date.now() } });
    const m = restore(new FileStore(d));
    expect(m.restoreOutcome).toEqual({ restored: 1, failed: 0, quarantined: 0 });
    const match = m.matches.get(rec.id)!;
    expect(match.actions).toHaveLength(expected.customMatch.actions);
    expect(digestOf(match.state!)).toBe(expected.customMatch.digest);
    expect(Object.values(match.state!.cards).some((c) => c.defId === rec.customCards!.pack.cards[0].id)).toBe(true);
  });

  it('migrates store format v1 to v2 on read and keeps every field', () => {
    const v1 = fixture('match-v1.json');
    const m = migrateStoredMatch(v1);
    expect(m).toEqual({ ...v1, version: STORE_VERSION, appVersion: 'unknown', rulesVersion: 1 });
  });

  it('saves the app and rules version with every match', () => {
    const store = new MemoryStore();
    const v2 = fixture('match-v2.json') as StoredMatch;
    store.saveMatch(v2);
    const m = new MatchManager({ send: () => {}, store, version: 'test-app', schedule: () => 0, cancel: () => {} });
    const g = m.resolveGuest(undefined, 'V');
    const match = m.create(g.id, { maxPlayers: 2, aiFill: 'casual' });
    m.start(g.id, match.id, 'v-seed');
    expect(store.matches.get(match.id)).toMatchObject({ version: 2, appVersion: 'test-app', rulesVersion: RULES_VERSION });
  });

  for (const [f, key] of [
    ['replay-v1.json', 'replay'],
    ['replay-custom.json', 'custom'],
  ] as const) {
    it(`replays ${f} identically`, () => {
      const rec = fixture(f) as ReplayRecord;
      expect(isReplayRecord(rec)).toBe(true);
      const r = replayMatch(rec);
      expect(r.error).toBeNull();
      expect(r.applied).toBe(expected[key].actions);
      expect(digestOf(r.state)).toBe(expected[key].digest);
    });
  }

  it('the custom-pack replay really carries its pack', () => {
    const rec = fixture('replay-custom.json') as ReplayRecord;
    expect(rec.config.customCards?.pack.cards).toHaveLength(1);
    expect(Object.values(replayMatch(rec).state.cards).some((c) => c.defId === rec.config.customCards!.pack.cards[0].id)).toBe(true);
  });

  // Malefic Curses (MC-5.2): the server loads the expansion code eagerly; packages/client/test/expansionRestore.test.ts
  // replays the same records with the core first and the expansion code loaded on demand
  for (const [f, key] of [
    ['match-mc-midgame.json', 'midgame'],
    ['match-mc-spellbook.json', 'spellbook'],
  ] as const) {
    it(`restores the Malefic Curses ${key} match identically`, () => {
      const rec = fixture(f) as StoredMatch;
      expect(rec.settings.expansions).toEqual(['malefic-curses']);
      const d = fileStoreWith({ [`${rec.id}.json`]: { ...rec, updatedAt: Date.now() } });
      const m = restore(new FileStore(d));
      expect(m.restoreOutcome).toEqual({ restored: 1, failed: 0, quarantined: 0 });
      const match = m.matches.get(rec.id)!;
      expect(match.actions).toHaveLength(expectedMc[key].actions);
      expect(digestOf(match.state!)).toBe(expectedMc[key].digest);
      if (key === 'midgame') expect(midGameFeatures(match.state!)).toEqual({ hex: true, mist: true, boneyard: true, skullServant: true, randomEnergy: true, flashEnergy: true });
      else expect(match.state!.schools).toContain('Black Cantrip');
    });
  }

  for (const [f, key] of [
    ['replay-mc-midgame.json', 'midgame'],
    ['replay-mc-teleport.json', 'teleport'],
  ] as const) {
    it(`replays ${f} identically`, () => {
      const rec = fixture(f) as ReplayRecord;
      const r = replayMatch(rec);
      expect(r.error).toBeNull();
      expect(r.applied).toBe(expectedMc[key].actions);
      expect(digestOf(r.state)).toBe(expectedMc[key].digest);
    });
  }

  // Bestial Forces (BF-2.5): a match stopped while a creature acts
  it('restores the Bestial Forces match mid-activation identically', () => {
    const rec = fixture('match-bf-midgame.json') as StoredMatch;
    const d = fileStoreWith({ [`${rec.id}.json`]: { ...rec, updatedAt: Date.now() } });
    const m = restore(new FileStore(d));
    expect(m.restoreOutcome).toEqual({ restored: 1, failed: 0, quarantined: 0 });
    const match = m.matches.get(rec.id)!;
    expect(match.actions).toHaveLength(expectedBf.midgame.actions);
    expect(digestOf(match.state!)).toBe(expectedBf.midgame.digest);
    expect(match.state!.turn.activation).toBeTruthy();
    expect(match.state!.creatures?.length).toBeGreaterThan(0);
  });

  it('replays the Bestial Forces match identically', () => {
    const r = replayMatch(fixture('replay-bf-midgame.json') as ReplayRecord);
    expect(r.error).toBeNull();
    expect(r.applied).toBe(expectedBf.midgame.actions);
    expect(digestOf(r.state)).toBe(expectedBf.midgame.digest);
  });

  // Bestial Forces (BF-5.2): Totem and Draconic, spirits on the board, a creature acting
  it('restores the Totem and Draconic match identically, spirits on the board and a creature acting', () => {
    const rec = fixture('match-bf-totem.json') as StoredMatch;
    const d = fileStoreWith({ [`${rec.id}.json`]: { ...rec, updatedAt: Date.now() } });
    const m = restore(new FileStore(d));
    expect(m.restoreOutcome).toEqual({ restored: 1, failed: 0, quarantined: 0 });
    const match = m.matches.get(rec.id)!;
    expect(match.actions).toHaveLength(expectedBf2.totem.actions);
    expect(digestOf(match.state!)).toBe(expectedBf2.totem.digest);
    expect(match.state!.turn.activation).toBeTruthy();
    expect(match.state!.objects.some((o) => o.kind.startsWith('spirit-of-the-'))).toBe(true);
  });

  it('replays the Totem and Draconic match identically', () => {
    const r = replayMatch(fixture('replay-bf-totem.json') as ReplayRecord);
    expect(r.error).toBeNull();
    expect(r.applied).toBe(expectedBf2.totem.actions);
    expect(digestOf(r.state)).toBe(expectedBf2.totem.digest);
  });

  it('quarantines (never deletes) records from a newer store or rules version, and counts failures', () => {
    const v2 = fixture('match-v2.json');
    const now = Date.now();
    const d = fileStoreWith({
      'newer-store.json': { ...v2, id: 'newer-store', version: STORE_VERSION + 1, updatedAt: now },
      'newer-rules.json': { ...v2, id: 'newer-rules', rulesVersion: RULES_VERSION + 1, updatedAt: now },
      'broken.json': { ...v2, id: 'broken', seats: null, updatedAt: now },
      'ok.json': { ...v2, id: 'ok', updatedAt: now },
    });
    const m = restore(new FileStore(d));
    // 'ok' was saved under an older RULES_VERSION: older rules restore on the current engine, only newer ones wait
    expect(v2.rulesVersion).toBeLessThan(RULES_VERSION);
    expect(m.restoreOutcome).toEqual({ restored: 1, failed: 1, quarantined: 2 });
    expect(existsSync(join(d, 'matches', 'quarantine', 'newer-store.json'))).toBe(true);
    expect(existsSync(join(d, 'matches', 'quarantine', 'newer-rules.json'))).toBe(true);
    // a record that fails to replay stays where it is, for a rollback or a fix to restore
    expect(existsSync(join(d, 'matches', 'broken.json'))).toBe(true);
    // quarantined files are left alone on the next start
    copyFileSync(join(d, 'matches', 'ok.json'), join(d, 'matches', 'ok2.json'));
    expect(restore(new FileStore(d)).restoreOutcome.quarantined).toBe(0);
  });
});
