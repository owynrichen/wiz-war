// Shared by the golden-fixture tools (docs/architecture/change-safety.md G7): anonymise stored records, label them
// with the release that produced them, and record what today's engine restores and replays them to.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { replayMatch, type ReplayRecord } from '@wizwar/engine';
import { MatchManager } from '../../packages/server/src/match.js';
import { FileStore, type StoredGuest, type StoredMatch } from '../../packages/server/src/store.js';
import { anonymiseReplay } from '../../packages/server/src/reports.js';
import { digestOf } from '../../packages/server/test/fixtures/stored/digest.js';

export const GOLDEN_DIR = fileURLToPath(new URL('../../packages/server/test/fixtures/golden/', import.meta.url));
export const INDEX = join(GOLDEN_DIR, 'index.json');

export interface GoldenEntry {
  /** fixture file, relative to the golden folder */
  file: string;
  /** replay fixture for the same match (finished matches only) */
  replay?: string;
  kind: 'match' | 'guests';
  source: 'production' | 'staging' | 'synthetic';
  /** server build that saved it ('unknown' before builds were recorded) */
  appVersion: string;
  /** the release tag it came from; `inferred` when the record predates appVersion and the tag was picked by date */
  release: string | null;
  inferred?: boolean;
  status?: 'playing' | 'finished';
  /** true when an in-progress sample was cut from a finished match (production had none in flight) */
  truncated?: boolean;
  actions?: number;
  winner?: string | null;
  /** sha256 of the full final state with the engine at capture time; drift fails the golden test */
  digest?: string;
  /** the same for the replay fixture */
  replayDigest?: string;
  /** what the producing release itself reported (synthetic fixtures only) */
  releaseResult?: { actions: number; winner: string | null; digest: string };
  guests?: number;
}

export const readIndex = (): GoldenEntry[] => (existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, 'utf8')) : []);
export function writeIndex(entries: GoldenEntry[]) {
  entries.sort((a, b) => a.file.localeCompare(b.file));
  writeFileSync(INDEX, JSON.stringify(entries, null, 1) + '\n');
}
export function writeJson(rel: string, data: unknown) {
  const p = join(GOLDEN_DIR, rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, JSON.stringify(data, null, 1) + '\n');
}

/** Stable placeholders: guest ids become g-golden-<n>, typed names Wizard <n>, tokens are dropped. */
export class Anonymiser {
  private ids = new Map<string, string>();
  id(g: string) {
    if (!this.ids.has(g)) this.ids.set(g, `g-golden-${this.ids.size + 1}`);
    return this.ids.get(g)!;
  }
  match(r: StoredMatch): StoredMatch {
    let human = 0;
    return {
      ...r,
      hostId: this.id(r.hostId),
      settings: { ...r.settings, name: 'golden match' },
      seats: r.seats.map((s) => (s.kind === 'human' ? { ...s, guestId: this.id(s.guestId), name: `Wizard ${++human}` } : s)),
    };
  }
  guests(gs: StoredGuest[], matchIds: Set<string>): StoredGuest[] {
    return gs.map((g, i) => ({
      ...g,
      id: this.id(g.id),
      token: `golden-token-${i + 1}`,
      name: `Wizard ${i + 1}`,
      matchId: g.matchId && matchIds.has(g.matchId) ? g.matchId : null,
    }));
  }
}

const releaseTags = () =>
  execFileSync('git', ['tag', '-l', 'release/*'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .map((tag) => ({ tag, at: Number(execFileSync('git', ['log', '-1', '--format=%ct', tag], { encoding: 'utf8' }).trim()) * 1000 }))
    .sort((a, b) => a.at - b.at);

/** 0.1.0+589.f4564f7 -> release/0.1.0-589.f4564f7 when that build was released; otherwise the newest release
 * before `createdAt` (inferred). Staging-only builds keep their appVersion and no release. */
export function releaseFor(appVersion: string | undefined, createdAt: number): { release: string | null; inferred?: boolean } {
  const tags = releaseTags();
  if (appVersion && appVersion !== 'unknown') {
    const tag = `release/${appVersion.replace('+', '-')}`;
    return { release: tags.some((t) => t.tag === tag) ? tag : null };
  }
  const before = tags.filter((t) => t.at <= createdAt).pop();
  return before ? { release: before.tag, inferred: true } : { release: null };
}

export const label = (e: { release: string | null; appVersion: string }) => (e.release ?? `build-${e.appVersion}`).replace(/^release\//, '').replace(/[^A-Za-z0-9._-]/g, '-');

/** Restore a stored match the way the server does on start, and replay its report replay; both must agree. */
export function restoreWithCurrentEngine(rec: StoredMatch) {
  const d = mkdtempSync(join(tmpdir(), 'wizwar-golden-'));
  mkdirSync(join(d, 'matches'));
  writeFileSync(join(d, 'matches', `${rec.id}.json`), JSON.stringify({ ...rec, updatedAt: Date.now() }));
  const mgr = new MatchManager({ send: () => {}, store: new FileStore(d), schedule: () => 0, cancel: () => {} });
  const m = mgr.matches.get(rec.id);
  if (!m?.state) throw new Error(`match ${rec.id} did not restore: ${JSON.stringify(mgr.restoreOutcome)}`);
  const host = rec.seats.find((s) => s.kind === 'human' && s.guestId === rec.hostId) as { guestId: string } | undefined;
  const replay = host ? mgr.reportReplayFor(rec.id, host.guestId) : null;
  return { digest: digestOf(m.state), actions: m.actions.length, winner: m.state.winner ?? null, replay };
}

/** Writes a match (and, if finished, its anonymised replay) and returns its index entry. */
export function addMatch(rec: StoredMatch, source: GoldenEntry['source'], extra: Partial<GoldenEntry> = {}): GoldenEntry {
  const appVersion = rec.appVersion ?? 'unknown';
  const rel = releaseFor(rec.appVersion, rec.createdAt);
  const dir = label({ ...rel, appVersion });
  const base = `${dir}/${source}-${rec.id}${extra.truncated ? '-playing' : ''}`;
  const now = restoreWithCurrentEngine(rec);
  writeJson(`${base}.match.json`, rec);
  let replay: string | undefined;
  let replayDigest: string | undefined;
  if (rec.status === 'finished' && now.replay) {
    const r: ReplayRecord = { ...anonymiseReplay(now.replay), name: 'golden match', serverVersion: appVersion };
    const check = replayMatch(r);
    // seat names differ (the anonymised replay calls every seat Wizard <n>), so compare the action count and winner
    if (check.error || check.applied !== now.actions || (check.state.winner ?? null) !== now.winner) throw new Error(`replay of ${rec.id} disagrees with its restore`);
    replayDigest = digestOf(check.state);
    replay = `${base}.replay.json`;
    writeJson(replay, r);
  }
  return {
    file: `${base}.match.json`,
    ...(replay ? { replay, replayDigest } : {}),
    kind: 'match',
    source,
    appVersion,
    ...rel,
    status: rec.status,
    actions: now.actions,
    winner: now.winner,
    digest: now.digest,
    ...extra,
  };
}

export function upsert(entries: GoldenEntry[], e: GoldenEntry) {
  const i = entries.findIndex((x) => x.file === e.file);
  if (i >= 0) entries[i] = e;
  else entries.push(e);
}
