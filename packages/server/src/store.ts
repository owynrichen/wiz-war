import { log } from './telemetry.js';
import { RULES_VERSION } from '@wizwar/engine';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Action, CustomCardsConfig } from '@wizwar/engine';
import type { MatchSettings, Seat } from './match.js';

/** Everything needed to rebuild a match: the engine is deterministic, so config + seed + actions suffice. */
/** Current store format. v2 added appVersion and rulesVersion; v1 records are migrated on read. */
export const STORE_VERSION = 2;

export interface StoredMatch {
  version: 2;
  /** server build that last saved the match ('unknown' for records migrated from v1) */
  appVersion: string;
  /** engine RULES_VERSION that last saved it (1 for records migrated from v1: the version before it was recorded) */
  rulesVersion: number;
  id: string;
  hostId: string;
  status: 'playing' | 'finished';
  settings: MatchSettings;
  seats: Seat[];
  createdAt: number;
  updatedAt: number;
  seed: string | number;
  actions: { playerId: string; action: Action }[];
  /** the match's custom card pack, ids scoped to it (specs/012-card-creator); optional, so older records still load */
  customCards?: CustomCardsConfig;
}

export interface StoredGuest {
  id: string;
  token: string;
  name: string;
  matchId: string | null;
  lastSeen: number;
  /** when the token was issued (rotation, wiz-war-aiv) */
  tokenIssuedAt?: number;
  /** chosen wizard appearance (spec 002) */
  look?: { body: string; hat: string; robe: string; prop: string; chest?: string };
  /** chosen interface language (specs/005) */
  lang?: string;
}

export interface MatchStore {
  saveMatch(m: StoredMatch): void;
  saveGuests(guests: StoredGuest[]): void;
  /** `quarantined`: ids of records set aside because a newer server wrote them (a rollback) */
  load(): { matches: StoredMatch[]; guests: StoredGuest[]; quarantined?: string[] };
}

/** Bring a record of any older store format up to the current one (v1 -> v2). Unknown fields are kept. */
export function migrateStoredMatch(raw: any): StoredMatch {
  if (raw?.version === 1) return { ...raw, version: 2, appVersion: 'unknown', rulesVersion: 1 };
  return raw as StoredMatch;
}

/** A record written by a newer server (store format or rules) that this one must not replay. */
export function isFromNewerVersion(raw: any): boolean {
  return typeof raw?.version !== 'number' || raw.version > STORE_VERSION || (typeof raw.rulesVersion === 'number' && raw.rulesVersion > RULES_VERSION);
}

/** Store that keeps nothing (tests, ephemeral servers). */
export class MemoryStore implements MatchStore {
  matches = new Map<string, StoredMatch>();
  guests: StoredGuest[] = [];
  saveMatch(m: StoredMatch) {
    this.matches.set(m.id, structuredClone(m));
  }
  saveGuests(g: StoredGuest[]) {
    this.guests = structuredClone(g);
  }
  load() {
    return { matches: [...this.matches.values()].map((m) => migrateStoredMatch(structuredClone(m))), guests: structuredClone(this.guests) };
  }
}

const DAY = 86_400_000;

/**
 * JSON files on disk: <dir>/matches/<id>.json and <dir>/guests.json.
 * Writes are atomic (temp file + rename). Finished matches older than
 * `retentionDays` and guests not seen for that long are purged on load. Records from a newer server (after a
 * rollback) are moved to <dir>/matches/quarantine/, never deleted, so rolling forward again can restore them.
 */
export class FileStore implements MatchStore {
  constructor(
    private dir: string,
    private retentionDays = 30,
  ) {
    mkdirSync(join(dir, 'matches'), { recursive: true });
  }

  private write(file: string, data: unknown) {
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(data));
    renameSync(tmp, file);
  }

  saveMatch(m: StoredMatch) {
    if (!/^[a-zA-Z0-9-]+$/.test(m.id)) throw new Error('Invalid match id');
    this.write(join(this.dir, 'matches', `${m.id}.json`), m);
  }

  saveGuests(g: StoredGuest[]) {
    this.write(join(this.dir, 'guests.json'), g);
  }

  load() {
    const cutoff = Date.now() - this.retentionDays * DAY;
    const matches: StoredMatch[] = [];
    const quarantined: string[] = [];
    const mdir = join(this.dir, 'matches');
    for (const f of readdirSync(mdir)) {
      if (f === 'quarantine') continue;
      const file = join(mdir, f);
      if (f.endsWith('.tmp')) {
        rmSync(file, { force: true });
        continue;
      }
      if (!f.endsWith('.json')) continue;
      try {
        const raw = JSON.parse(readFileSync(file, 'utf8'));
        if (isFromNewerVersion(raw)) {
          const qdir = join(mdir, 'quarantine');
          mkdirSync(qdir, { recursive: true });
          renameSync(file, join(qdir, f));
          quarantined.push(String(raw?.id ?? f));
          log('WARN', 'Quarantined a match saved by a newer server version', { 'file.path': file, 'wizwar.store.version': raw?.version, 'wizwar.rules.version': raw?.rulesVersion });
          continue;
        }
        const m = migrateStoredMatch(raw);
        if (m.status === 'finished' && m.updatedAt < cutoff) {
          rmSync(file, { force: true });
          continue;
        }
        matches.push(m);
      } catch {
        // keep unreadable files for inspection but skip them
        log('WARN', `Skipping unreadable match file (modified ${statSync(file).mtime.toISOString()})`, { 'file.path': file });
      }
    }
    const gfile = join(this.dir, 'guests.json');
    let guests: StoredGuest[] = [];
    if (existsSync(gfile)) {
      try {
        guests = JSON.parse(readFileSync(gfile, 'utf8'));
      } catch {
        guests = [];
      }
    }
    const live = new Set(matches.map((m) => m.id));
    guests = guests.map((g) => (g.matchId && !live.has(g.matchId) ? { ...g, matchId: null } : g)).filter((g) => g.lastSeen >= cutoff || (g.matchId && live.has(g.matchId)));
    return { matches, guests, quarantined };
  }
}
