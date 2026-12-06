import { log } from './telemetry.js';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Action } from '@wizwar/engine';
import type { MatchSettings, Seat } from './match.js';

/** Everything needed to rebuild a match: the engine is deterministic, so config + seed + actions suffice. */
export interface StoredMatch {
  version: 1;
  id: string;
  hostId: string;
  status: 'playing' | 'finished';
  settings: MatchSettings;
  seats: Seat[];
  createdAt: number;
  updatedAt: number;
  seed: string | number;
  actions: { playerId: string; action: Action }[];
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
  load(): { matches: StoredMatch[]; guests: StoredGuest[] };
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
    return { matches: [...this.matches.values()].map((m) => structuredClone(m)), guests: structuredClone(this.guests) };
  }
}

const DAY = 86_400_000;

/**
 * JSON files on disk: <dir>/matches/<id>.json and <dir>/guests.json.
 * Writes are atomic (temp file + rename). Finished matches older than
 * `retentionDays` and guests not seen for that long are purged on load.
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
    const mdir = join(this.dir, 'matches');
    for (const f of readdirSync(mdir)) {
      const file = join(mdir, f);
      if (f.endsWith('.tmp')) {
        rmSync(file, { force: true });
        continue;
      }
      if (!f.endsWith('.json')) continue;
      try {
        const m = JSON.parse(readFileSync(file, 'utf8')) as StoredMatch;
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
    return { matches, guests };
  }
}
