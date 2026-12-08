// Golden fixtures from released versions (docs/architecture/change-safety.md, G7): anonymised matches, replays and
// guests sampled from production and staging (tools/golden-sample.ts) and seeded matches played by each release's own
// image (tools/golden-synth.ts). Every match must restore, and every replay replay, to the state recorded in
// index.json. If one drifts, a rules change alters games saved by that release: bump RULES_VERSION and re-baseline
// on purpose (re-run the tool, and say why in the PR).
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isReplayRecord, replayMatch, type ReplayRecord } from '@wizwar/engine';
import { MatchManager } from '../src/match.js';
import { FileStore, type StoredGuest, type StoredMatch } from '../src/store.js';
import { digestOf } from './fixtures/stored/digest.js';

const dir = join(__dirname, 'fixtures', 'golden');
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const index = read('index.json') as {
  file: string;
  replay?: string;
  replayDigest?: string;
  kind: 'match' | 'guests';
  release: string | null;
  appVersion: string;
  actions?: number;
  winner?: string | null;
  digest?: string;
  releaseResult?: { actions: number; winner: string | null };
}[];

function storeWith(matches: StoredMatch[], guests: StoredGuest[] = []) {
  const d = mkdtempSync(join(tmpdir(), 'wizwar-golden-'));
  mkdirSync(join(d, 'matches'));
  for (const m of matches) writeFileSync(join(d, 'matches', `${m.id}.json`), JSON.stringify({ ...m, updatedAt: Date.now() }));
  writeFileSync(join(d, 'guests.json'), JSON.stringify(guests));
  return new MatchManager({ send: () => {}, store: new FileStore(d), schedule: () => 0, cancel: () => {} });
}

describe('golden fixtures from released versions', () => {
  it('has samples from production and from a release', () => {
    expect(index.some((e) => e.file.includes('/production-') && e.kind === 'match')).toBe(true);
    expect(index.every((e) => e.release || e.appVersion)).toBe(true);
  });

  for (const e of index.filter((x) => x.kind === 'match')) {
    const tag = e.release ?? e.appVersion;
    it(`restores ${e.file} (${tag}) to the recorded state`, () => {
      const rec = read(e.file) as StoredMatch;
      const m = storeWith([rec]);
      expect(m.restoreOutcome).toEqual({ restored: 1, failed: 0, quarantined: 0 });
      const match = m.matches.get(rec.id)!;
      expect(match.actions).toHaveLength(e.actions!);
      expect(match.state!.winner ?? null).toBe(e.winner);
      expect(digestOf(match.state!)).toBe(e.digest);
      // a match the release itself played: today's engine reaches the same outcome it did
      if (e.releaseResult) expect({ actions: match.actions.length, winner: match.state!.winner ?? null }).toEqual({ actions: e.releaseResult.actions, winner: e.releaseResult.winner });
    });
    if (e.replay) {
      it(`replays ${e.replay} (${tag}) to the recorded state`, () => {
        const r = read(e.replay!) as ReplayRecord;
        expect(isReplayRecord(r)).toBe(true);
        const out = replayMatch(r);
        expect(out.error).toBeNull();
        expect(out.applied).toBe(e.actions);
        expect(out.state.winner ?? null).toBe(e.winner);
        expect(digestOf(out.state)).toBe(e.replayDigest);
      });
    }
  }

  for (const e of index.filter((x) => x.kind === 'guests')) {
    it(`loads the guests file ${e.file} (${e.release ?? e.appVersion})`, () => {
      const guests = (read(e.file) as StoredGuest[]).map((g) => ({ ...g, lastSeen: Date.now() }));
      const m = storeWith([], guests);
      for (const g of guests) expect(m.resolveGuest(g.token, 'x').id).toBe(g.id);
    });
  }
});
